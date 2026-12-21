"use server";
import { exigerFonctionActive } from "@/lib/acces/droits";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { action } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { siMessageNouveau } from "@/lib/leads/message-unique";
import { getOrgId } from "@/lib/organisation/contexte";
import { requireFinance, requireRole } from "@/lib/session";
import { comptesDePaiement } from "@/lib/banque/rapprochement";
import { accesBanqueCourant } from "@/lib/finances-privees/verrou";
import { EXPENSE_CATEGORIES } from "@/lib/receipt-ai";
import { enregistrerRecu, joindreRecuDepense, menageRecus, validationDepuisVue, type MenageScanner } from "@/lib/scan/enregistrer";
import { listerFile, rejeterRecu as rejeterRecuFile, relireRecu as relireRecuFile, vueRecuScan } from "@/lib/scan/file";
import type { RecuScanVue, ResultatValidation, ValidationRecu } from "@/lib/scan/types";
import { LEAD_SCAN_SOURCES, type LeadScanSource } from "@/lib/lead-scan-ai";
import { introAssistant } from "@/lib/premier-message";
import { getIdentite } from "@/lib/organisation/parametres";
import type { Identite } from "@/lib/organisation/identite";
import { composerDescriptionLead, qualificationDepuisScan, type LeadScanDetails } from "@/lib/lead-scan-format";

interface Res {
  ok: boolean;
  error?: string;
  id?: string;
  numero?: string;
}

export interface ScanExpensePayload {
  date: string; // YYYY-MM-DD
  fournisseur: string;
  categorie: string; // label EXPENSE_CATEGORIES
  description?: string | null;
  sousTotal: number;
  tps: number;
  tvq: number;
  pourboire: number;
  compteBanqueId: string;
  projectId?: string | null; // rattacher au chantier (coûts du projet)
  vehicleId?: string | null; // rattacher au véhicule (carburant/entretien)
  odometre?: number | null; // relevé d'odomètre au plein
  documentId?: string | null; // reçu archivé par le scan
  /** Ajouts du 2026-12-17 (facultatifs, l'ancien appel reste valide). */
  heure?: string | null; // HH:MM imprimée sur le reçu
  numeroPiece?: string | null;
  litres?: number | null;
  /** Matériaux / Sous-traitance sans projet : volontairement aux frais généraux. */
  fraisGeneraux?: boolean;
  /** Enregistrer malgré un doublon certain. */
  confirmerDoublon?: boolean;
}

/** Pages à rafraîchir après un enregistrement depuis le scanner. */
function rafraichir() {
  revalidatePath("/scanner");
  revalidatePath("/comptabilite/depenses");
  revalidatePath("/comptabilite/fournisseurs");
  revalidatePath("/comptabilite/vehicules");
}

/**
 * Enregistre + comptabilise une dépense scannée (ancien formulaire et MCP scanner.depense), avec les taxes EXACTES du
 * reçu (pourboire ajouté à la charge, non taxable). Passe par lib/scan/enregistrer.ts (doublons, projet exigé pour
 * Matériaux / Sous-traitance, mémoire du fournisseur), sans élément de file ni lien au relevé.
 */
export const createExpenseFromScan = action({ nom: "scanner.createExpenseFromScan", roles: "finance" }, () => async (user, p: ScanExpensePayload): Promise<Res> => {
  await exigerFonctionActive("ia_ocr_documents"); // module 13 R6 (fonction incluse, côté serveur)
  const v: ValidationRecu = {
    recuScanId: null,
    mode: "PAYEE",
    date: p.date,
    heure: p.heure ?? null,
    fournisseur: p.fournisseur ?? "",
    categorie: p.categorie,
    description: p.description ?? null,
    sousTotal: p.sousTotal,
    tps: p.tps,
    tvq: p.tvq,
    pourboire: p.pourboire || 0,
    compteBanqueId: p.compteBanqueId || null,
    projectId: p.projectId || null,
    fraisGeneraux: p.fraisGeneraux === true,
    vehicleId: p.vehicleId || null,
    odometre: p.odometre ?? null,
    litres: p.litres ?? null,
    numeroPiece: p.numeroPiece ?? null,
    echeance: null,
    repartition: [],
    transactionId: null,
    confirmerDoublon: p.confirmerDoublon === true,
    documentId: p.documentId || null,
  };
  const r = await enregistrerRecu(await getOrgId(), user.id, v, { accesBanque: false });
  if (!r.ok) return { ok: false, error: r.error };
  rafraichir();
  return { ok: true, id: r.expenseId, numero: r.numero };
});

/** Valide un reçu lu (dépense payée ou facture à payer, répartie ou non). Doublon certain → `doublons` sans rien créer. */
export const validerRecu = action({ nom: "scanner.validerRecu", roles: "finance" }, () => async (user, v: ValidationRecu): Promise<ResultatValidation> => {
  await exigerFonctionActive("ia_ocr_documents");
  const r = await enregistrerRecu(await getOrgId(), user.id, v, { accesBanque: await accesBanqueCourant() });
  if (r.ok) rafraichir();
  return r;
});

/**
 * « Valider les sûrs » : chaque élément est relu (il a pu changer), ce qui n'est plus « sûr » est laissé avec sa raison ;
 * les autres sont enregistrés avec la lecture et les suggestions (projet : la première suggestion).
 */
export const validerSurs = action({ nom: "scanner.validerSurs", roles: "finance" }, () => async (user, ids: string[]): Promise<{ ok: boolean; error?: string; valides: { id: string; numero: string }[]; laisses: { id: string; raison: string }[] }> => {
  await exigerFonctionActive("ia_ocr_documents");
  const valides: { id: string; numero: string }[] = [];
  const laisses: { id: string; raison: string }[] = [];
  if (!Array.isArray(ids)) return { ok: false, error: "Liste de reçus attendue.", valides, laisses };
  const { db, orgId } = await prismaOrg();
  const accesBanque = await accesBanqueCourant();
  for (const id of [...new Set(ids.filter((x): x is string => typeof x === "string" && !!x.trim()))].slice(0, 100)) {
    const vue = await vueRecuScan(db, id, { accesBanque });
    if (!vue) {
      laisses.push({ id, raison: "Introuvable." });
      continue;
    }
    const prete = validationDepuisVue(vue, { accesBanque });
    if (!prete.ok) {
      laisses.push({ id, raison: prete.raison });
      continue;
    }
    const r = await enregistrerRecu(orgId, user.id, prete.v, { accesBanque });
    if (r.ok && r.numero) valides.push({ id, numero: r.numero });
    else laisses.push({ id, raison: r.error ?? "Non enregistré." });
  }
  if (valides.length) rafraichir();
  return { ok: true, valides, laisses };
});

export const rejeterRecu = action({ nom: "scanner.rejeterRecu", roles: "finance" }, () => async (user, id: string): Promise<{ ok: boolean; error?: string; id?: string }> => {
  await exigerFonctionActive("ia_ocr_documents");
  if (typeof id !== "string" || !id.trim()) return { ok: false, error: "Reçu manquant." };
  const { db } = await prismaOrg();
  try {
    await rejeterRecuFile(db, id.trim(), user.id);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  revalidatePath("/scanner");
  return { ok: true, id: id.trim() };
});

/** Relance la lecture par l'IA d'un reçu lu ou en erreur. */
export const relireRecu = action({ nom: "scanner.relireRecu", roles: "finance" }, () => async (_user, id: string): Promise<{ ok: boolean; error?: string; id?: string }> => {
  await exigerFonctionActive("ia_ocr_documents");
  if (typeof id !== "string" || !id.trim()) return { ok: false, error: "Reçu manquant." };
  const { db } = await prismaOrg();
  try {
    await relireRecuFile(db, id.trim());
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  revalidatePath("/scanner");
  return { ok: true, id: id.trim() };
});

/** Joint un reçu archivé à une dépense déjà saisie (onglet Ménage). */
export const joindreRecu = action({ nom: "scanner.joindreRecu", roles: "finance" }, () => async (user, expenseId: string, documentId: string): Promise<{ ok: boolean; error?: string; id?: string }> => {
  await exigerFonctionActive("ia_ocr_documents");
  const r = await joindreRecuDepense(await getOrgId(), user.id, expenseId, documentId);
  if (r.ok) {
    revalidatePath("/scanner");
    revalidatePath("/comptabilite/depenses");
    revalidatePath(`/comptabilite/depenses/${r.id}`);
  }
  return r;
});

/** File « À valider » : reçus à lire, lus ou en erreur (suggestions recalculées ; relevé seulement avec l'accès à la banque). */
export const fileScanner = action({ nom: "scanner.file", roles: "finance" }, () => async (): Promise<{ ok: boolean; error?: string; recus: RecuScanVue[] }> => {
  await exigerFonctionActive("ia_ocr_documents");
  const { db } = await prismaOrg();
  const recus = await listerFile(db, { statuts: ["A_LIRE", "LU", "ERREUR"], accesBanque: await accesBanqueCourant(), limite: 100 });
  return { ok: true, recus };
});

/** Ménage : reçus archivés sans dépense, dépenses des 90 derniers jours sans reçu. */
export const menageScanner = action({ nom: "scanner.menage", roles: "finance" }, () => async (): Promise<{ ok: boolean; error?: string } & MenageScanner> => {
  await exigerFonctionActive("ia_ocr_documents");
  return { ok: true, ...(await menageRecus(await getOrgId())) };
});

// ── Scan de LEADS ────────────────────────────────────────────────────────────

export interface LeadScanPayload {
  nom: string;
  telephone?: string | null;
  courriel?: string | null;
  adresse?: string | null;
  ville?: string | null;
  codePostal?: string | null;
  projet?: string | null;
  /** Détails complets (description, budget, provenance…) — voir lib/lead-scan-format. */
  details?: LeadScanDetails;
  source?: LeadScanSource | null;
  /** Jean envoie le premier texto immédiatement (différé si heures de silence). */
  texterMaintenant: boolean;
}

/** Premier message d'Jean (même ton que l'intake du site web). */
function premierMessageAssistant(identite: Identite, nomComplet: string, projet?: string | null): string {
  const prenom = nomComplet.split(" ")[0] || "";
  const intro = introAssistant(identite, prenom);
  if (projet?.trim()) {
    return `${intro} J'espère que vous allez bien! Merci pour votre demande concernant « ${projet.trim().slice(0, 80)} », c'est un beau projet ça! Comment je peux vous aider?`;
  }
  return `${intro} J'espère que vous allez bien! On m'a dit que vous aviez un projet en tête, j'aimerais bien en savoir plus! C'est quoi votre idée?`;
}

/**
 * Crée un lead depuis un scan IA (photo/PDF/texte) et, si demandé, Jean
 * le texte immédiatement (ou au matin si heures de silence) — même flux que
 * l'intake du site : CONTACTE_AUTO, chatGuid, LeadMessage, réponses gérées
 * par le worker.
 */
export async function createLeadFromScan(p: LeadScanPayload): Promise<Res & { leadId?: string; sms?: string }> {
  await exigerFonctionActive("ia_ocr_documents"); // module 13 R6 (fonction incluse, côté serveur)
  const user = await requireRole("SUPERADMIN", "ADMIN", "OFFICE");
  if (!p.nom.trim()) return { ok: false, error: "Le nom est requis." };

  const { toE164 } = await import("@/lib/sms");
  const phone = p.telephone && p.telephone.replace(/\D/g, "").length >= 10 ? toE164(p.telephone) : null;

  // Doublon? (par téléphone, puis courriel) — seulement un lead encore OUVERT. Lot 5a : si tous les leads trouvés sont
  // fermés (gagné, en chantier, fini, perdu, archivé), c'est un client déjà servi qui revient → nouveau lead, relié à sa
  // fiche client.
  const { deciderNouvelleDemande } = await import("@/lib/clients/correspondance");
  const champsDoublon = { id: true, title: true, stage: true, archivedAt: true, createdAt: true } as const;
  let ancienFerme: { title: string; stage: string } | null = null;
  if (phone) {
    const memes = await (await prismaOrg()).db.lead.findMany({ where: { phone }, orderBy: { createdAt: "desc" }, take: 20, select: champsDoublon });
    const d = deciderNouvelleDemande(memes);
    if (d.action === "existant") return { ok: false, error: `Un lead existe déjà avec ce numéro : ${memes.find((l) => l.id === d.leadId)?.title ?? ""}.` };
    ancienFerme = memes[0] ?? null;
  }
  const courrielBrut = p.courriel?.trim() || null;
  if (courrielBrut) {
    const memes = await (await prismaOrg()).db.lead.findMany({
      where: { contacts: { some: { email: { equals: courrielBrut, mode: "insensitive" } } } },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: champsDoublon,
    });
    const d = deciderNouvelleDemande(memes);
    if (d.action === "existant") return { ok: false, error: `Un lead existe déjà avec ce courriel : ${memes.find((l) => l.id === d.leadId)?.title ?? ""}.` };
    ancienFerme = ancienFerme ?? memes[0] ?? null;
  }

  const details: LeadScanDetails = { ...(p.details ?? {}), projet: p.projet ?? p.details?.projet ?? null };
  const source = p.source && (LEAD_SCAN_SOURCES as readonly string[]).includes(p.source) ? p.source : "AUTRE";

  const lead = await (await prismaOrg()).db.lead.create({
    data: {
      organizationId: await getOrgId(),
      title: p.nom.trim(),
      stage: "NOUVEAU",
      source,
      phone,
      address: p.adresse?.trim() || null,
      city: p.ville?.trim() || null,
      postalCode: p.codePostal?.trim() || null,
      description: composerDescriptionLead(details),
      qualificationData: qualificationDepuisScan(details) as Prisma.InputJsonValue,
      engagementStatus: "NOUVEAU",
      consentSource: `Ajout par scan IA (${user.name ?? user.email})`,
      consentAt: new Date(),
      contacts: {
        create: {
          organizationId: await getOrgId(),
          nom: p.nom.trim(),
          telephone: p.telephone?.trim() || null,
          email: p.courriel?.trim() || null,
          lien: "PRINCIPAL",
          isPrimary: true,
          ordre: 0,
        },
      },
    },
  });

  // Client déjà servi qui revient : relié à sa fiche client (même téléphone ou courriel), au mieux.
  const { rattacherClientExistant } = await import("@/lib/clients/retrouver");
  await rattacherClientExistant(lead.id);
  if (ancienFerme) {
    await (await prismaOrg()).db.activity
      .create({ data: { organizationId: await getOrgId(), type: "NOTE", leadId: lead.id, contenu: `Client déjà servi : son lead précédent « ${ancienFerme.title} » est fermé (étape ${ancienFerme.stage}). Nouvelle demande = nouveau lead.` } })
      .catch(() => undefined);
  }
  const { structurerLead } = await import("@/lib/leads/structurer");
  await structurerLead(lead.id);

  let sms: string | undefined;
  if (p.texterMaintenant && phone) {
    const { isQuietHours } = await import("@/lib/orchestrator");
    const { startChat } = await import("@/lib/sms");
    const { envoyerPremierCourriel } = await import("@/lib/lead-first-email");
    const body = premierMessageAssistant(await getIdentite(), p.nom, p.projet);
    const courriel = p.courriel?.trim() || null;
    // Sans Twilio (autre organisation) : aucun texto, ni planifié ni journalisé comme envoyé ; le courriel part seul.
    const { integrationDe } = await import("@/lib/organisation/integrations");
    const twilio = await integrationDe(await getOrgId(), "twilio");

    if (!twilio) {
      sms = "non envoyé (textos non configurés pour cette entreprise)";
      if (courriel && (await envoyerPremierCourriel(lead.id, courriel, body))) {
        sms += " · courriel envoyé";
        await (await prismaOrg()).db.lead.update({ where: { id: lead.id }, data: { engagementStatus: "CONTACTE_AUTO", lastContactedAt: new Date() } });
      }
    } else if (isQuietHours(new Date(), process.env.QUIET_HOURS)) {
      // Heures de silence → planifié pour l'ouverture (worker SEND_SMS)
      const { heureQuebec } = await import("@/lib/heures-silence");
      const { planifierTextoApresSilence } = await import("@/lib/leads/texto-differe");
      const runAt = await planifierTextoApresSilence(lead.id, body, { aiGenerated: true });
      sms = `planifié pour ${heureQuebec(runAt)} h (heures de silence)`;
      if (courriel && (await envoyerPremierCourriel(lead.id, courriel, body))) {
        sms += " · courriel envoyé";
      }
    } else {
      try {
        const r = await startChat(phone, body, { categorie: "CLIENT_RELATION", leadId: lead.id, source: "premier texto (lead scanné)" });
        await (await prismaOrg()).db.lead.update({
          where: { id: lead.id },
          data: {
            chatGuid: r.chatGuid ?? undefined,
            engagementStatus: "CONTACTE_AUTO",
            lastContactedAt: new Date(),
          },
        });
        await siMessageNouveau(
          (await prismaOrg()).db.leadMessage.create({
            data: { organizationId: await getOrgId(), leadId: lead.id, channel: "SMS", direction: "OUTBOUND", body, aiGenerated: true, providerId: r.providerId ?? null },
          }),
          `premier texto (scanner) ${r.providerId}`,
        );
        sms = "envoyé";
      } catch (e) {
        sms = `échec d'envoi (${(e as Error).message.slice(0, 80)}) — lead créé quand même`;
      }
      if (courriel && (await envoyerPremierCourriel(lead.id, courriel, body))) {
        sms += " · courriel envoyé";
      }
    }
  }

  revalidatePath("/clients");
  return { ok: true, leadId: lead.id, sms };
}

/** Options du formulaire de scan (comptes banque + projets actifs). */
export async function getScanOptions() {
  await exigerFonctionActive("ia_ocr_documents"); // module 13 R6 (fonction incluse, côté serveur)
  const { db } = await prismaOrg();
  await requireFinance(); // L2B-27 : rôles des finances (ADMIN, OFFICE, COMPTABLE), comme les autres dépenses
  const [banques, projets, vehicules] = await Promise.all([
    // L2B-27 : comptes de paiement réels (reliés à un compte bancaire, trésorerie, cartes), plus de numéros en dur.
    comptesDePaiement(db).then((l) => l.map(({ id, numero, nom }) => ({ id, numero, nom }))),
    (await prismaOrg()).db.project.findMany({
      where: { status: { in: ["PLANIFIE", "EN_COURS", "EN_PAUSE"] } },
      select: { id: true, name: true },
      orderBy: { updatedAt: "desc" },
    }),
    db.vehicle.findMany({
      where: { actif: true, statut: { not: "VENDU" } },
      select: { id: true, nom: true, odometre: true },
      orderBy: { nom: "asc" },
    }),
  ]);
  return {
    banques,
    projets,
    vehicules,
    categories: EXPENSE_CATEGORIES.map((c) => c.label),
    // Numéro de compte de chaque catégorie (projet exigé pour 5000 / 5100, sauf « frais généraux »).
    categoriesDetail: EXPENSE_CATEGORIES.map((c) => ({ label: c.label, numero: c.numero })),
  };
}
