/**
 * Demande de prix aux sous-traitants (L'admin, 2026-11-07) — même patron que le suivi des partenaires
 * (lib/actions/partenaire-followup.ts) : un ScheduledJob DEMANDE_PRIX_ST par étape (j0 / j4 / j10),
 * jours ouvrables 9 h – 17 h (heure de Québec), courriel SEULEMENT, signé Alex Admin.
 * Arrêt net : réponse reçue, formulaire « Vos tarifs » rempli, désabonnement, fiche Inactive.
 * Étalement : 12 min entre deux premiers courriels d'un lot (≈ 40 par jour : quota Gmail partagé).
 */
import { Prisma } from "@prisma/client";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { prismaDuSousTraitant } from "./organisation";
import { sendEmail } from "@/lib/gmail";
import { journal } from "@/lib/journal";
import { alerterBug } from "@/lib/notify-admin";
import { estEnvoiRefuse } from "@/lib/envoi/erreurs";
import { nouvelleCle, stockage } from "@/lib/storage";
import { nomExpediteur } from "@/lib/partenaires/gabarits";
import { identiteExpediteur, adressePostaleManquante, dansPlageEnvoi, prochainePlage } from "@/lib/actions/partenaire-followup";
import { ETAPES_PRIX, DECALAGES_JOURS_PRIX, courrielPrix, type EtapePrix } from "./gabarits-prix";
import { lienTarifs, lienDesabonnementSt } from "./liens-prix";
import { demandePrixPossible } from "./articles-prix";

export const TYPE_JOB_DEMANDE_PRIX = "DEMANDE_PRIX_ST";
const ECART_LOT_MS = 12 * 60_000;
const TENTATIVES_MAX = 3;

export interface PayloadDemandePrix { sousTraitantId: string; etape: EtapePrix; tentatives?: number }

export interface PieceJointeGardee { nom: string; fichier: string; mime: string; taille: number }

// ── Planification ────────────────────────────────────────────────────────────

/** Démarre la demande pour une liste de fiches (étalées). Ignore : sans courriel, désabonnées, déjà en cours/contactées, designers. */
export async function demarrerDemandePrix(ids: string[], maintenant = new Date()): Promise<{ demarres: number; ignores: number; enPause?: true }> {
  // L2A-41 : nouveaux contacts sous-traitants en pause (décision de l'admin du 2026-11-16) ; les relances déjà planifiées continuent.
  const { prospectionEnPause } = await import("@/lib/prospection/pause");
  if (await prospectionEnPause("sous_traitants")) {
    journal.info(`[demande-prix] prospection des sous-traitants en pause : ${ids.length} fiche(s) non lancée(s)`);
    return { demarres: 0, ignores: ids.length, enPause: true };
  }
  const { db } = await prismaOrg();
  let demarres = 0, ignores = 0;
  for (const id of ids) {
    const st = await db.sousTraitant.findUnique({ where: { id } });
    if (!st || !st.email || st.emailOptOut || st.demandePrixAt || st.statut === "INACTIF" || !demandePrixPossible(st.specialite)) { ignores++; continue; }
    const enCours = await (await prismaOrg()).db.scheduledJob.count({ where: { type: TYPE_JOB_DEMANDE_PRIX, status: "PENDING", payload: { path: ["sousTraitantId"], equals: id } } });
    if (enCours) { ignores++; continue; }
    const depart = maintenant.getTime() + demarres * ECART_LOT_MS;
    const organizationId = await getOrgId();
    await db.scheduledJob.createMany({
      data: ETAPES_PRIX.map((etape) => ({
        organizationId,
        type: TYPE_JOB_DEMANDE_PRIX,
        runAt: new Date(depart + DECALAGES_JOURS_PRIX[etape] * 86_400_000),
        status: "PENDING",
        payload: { sousTraitantId: id, etape } satisfies PayloadDemandePrix as unknown as Prisma.InputJsonValue,
      })),
    });
    demarres++;
  }
  return { demarres, ignores };
}

// Audit 2e organisation (C2) : les aides ci-dessous travaillent dans l'organisation de la FICHE du sous-traitant
// (prismaDuSousTraitant), jamais dans l'organisation implicite : appelées sans session (formulaire « Vos tarifs »,
// désabonnement, réponses par courriel), elles écrivaient chez l'opératrice.

export async function annulerDemandePrix(sousTraitantId: string): Promise<number> {
  const { db } = await prismaDuSousTraitant(sousTraitantId);
  const { count } = await db.scheduledJob.updateMany({
    where: { type: TYPE_JOB_DEMANDE_PRIX, status: "PENDING", payload: { path: ["sousTraitantId"], equals: sousTraitantId } },
    data: { status: "CANCELLED" },
  });
  return count;
}

export async function journaliserSt(sousTraitantId: string, summary: string, changes?: Record<string, unknown>, userName = "Demande de prix") {
  const { db, orgId } = await prismaDuSousTraitant(sousTraitantId);
  await db.auditLog
    .create({ data: { organizationId: orgId, entityType: "SOUS_TRAITANT", entityId: sousTraitantId, action: "UPDATE", userId: null, userName, summary: summary.slice(0, 1000), changes: (changes ?? undefined) as never } })
    .catch((e) => journal.error("[demande-prix] journal:", (e as Error).message));
}

/** Texte lisible d'un courriel HTML (historique de la fiche). */
export function texteVisible(html: string): string {
  return html
    .replace(/<head>[\s\S]*?<\/head>/i, "")
    .replace(/<div style="display:none[^"]*">[\s\S]*?<\/div>/, "")
    .replace(/<(br|\/p|\/tr)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();
}

// ── Envoi d'une étape ────────────────────────────────────────────────────────

export async function traiterDemandePrix(job: { id: string; payload: unknown }, maintenant = new Date()): Promise<"envoye" | "saute" | "reporte" | "abandonne"> {
  const payload = job.payload as PayloadDemandePrix;
  // Organisation du job = celle de la fiche du sous-traitant (étape 7, lot 4).
  const { db, orgId } = await prismaDuSousTraitant(payload.sousTraitantId);
  const st = await db.sousTraitant.findUnique({ where: { id: payload.sousTraitantId } });
  // Seule une fiche NOUVEAU reçoit les courriels : Rencontré, Actif ou Inactif = on la connaît déjà, on arrête.
  if (!st || !st.email || st.emailOptOut || st.statut !== "NOUVEAU" || st.derniereReponseAt || st.formulairePrixAt) {
    if (st) await annulerDemandePrix(st.id);
    return "saute";
  }
  if (adressePostaleManquante()) {
    await (await prismaOrg()).db.scheduledJob.update({ where: { id: job.id }, data: { status: "PENDING", runAt: new Date(maintenant.getTime() + 3_600_000) } });
    return "reporte";
  }
  if (!dansPlageEnvoi(maintenant)) {
    const runAt = new Date(prochainePlage(maintenant).getTime() + Math.floor(Math.random() * 60) * 60_000);
    await (await prismaOrg()).db.scheduledJob.update({ where: { id: job.id }, data: { status: "PENDING", runAt } });
    return "reporte";
  }
  const identite = await identiteExpediteur();
  const { sujet, html } = courrielPrix({
    etape: payload.etape,
    specialite: st.specialite,
    contactNom: st.contactNom,
    entreprise: st.nom,
    lienTarifs: lienTarifs(st.id),
    lienDesabonnement: lienDesabonnementSt(st.id),
    identite,
  });
  try {
    await sendEmail({ to: st.email, subject: sujet, html, fromName: nomExpediteur(identite), envoi: { categorie: "PARTENAIRE", automatique: true, source: "demande de prix sous-traitant" } });
  } catch (e) {
    if (estEnvoiRefuse(e)) {
      // Refus de la garde d'envoi (L1-01) : définitif. Pas de réessai ni d'alerterBug ; demande arrêtée pour ce contact.
      journal.warn(`[demande-prix] courriel ${payload.etape} refusé par la garde d'envoi (${st.id}) : ${e.message}`);
      const annules = await annulerDemandePrix(st.id);
      await journaliserSt(st.id, `Demande de prix — courriel ${payload.etape} refusé, relances arrêtées`, { raison: e.message, relancesAnnulees: annules });
      return "saute";
    }
    const tentatives = (payload.tentatives ?? 0) + 1;
    const message = (e as Error).message.slice(0, 300);
    journal.error(`[demande-prix] échec courriel (${st.id}, ${payload.etape}, essai ${tentatives}):`, message);
    if (tentatives >= TENTATIVES_MAX) {
      await (await prismaOrg()).db.scheduledJob.update({ where: { id: job.id }, data: { status: "CANCELLED" } });
      await journaliserSt(st.id, `Demande de prix — courriel ${payload.etape} abandonné après ${tentatives} échecs`, { erreur: message });
      await alerterBug("courriel-demande-prix", `Un courriel de demande de prix n'a pas pu partir (${st.nom}). Erreur : ${message.slice(0, 120)}`);
      return "abandonne";
    }
    await (await prismaOrg()).db.scheduledJob.update({
      where: { id: job.id },
      data: { status: "PENDING", runAt: new Date(maintenant.getTime() + 30 * 60_000), payload: { ...payload, tentatives } as unknown as Prisma.InputJsonValue },
    });
    return "reporte";
  }
  await db.sousTraitantMessage.create({ data: { organizationId: orgId, sousTraitantId: st.id, sens: "SORTANT", sujet, corps: texteVisible(html).slice(0, 8000) } });
  await db.sousTraitant.update({
    where: { id: st.id },
    data: { dernierContactAt: maintenant, ...(st.demandePrixAt ? {} : { demandePrixAt: maintenant }) },
  });
  const rang = ETAPES_PRIX.indexOf(payload.etape) + 1;
  await journaliserSt(st.id, `Demande de prix — message ${rang}/${ETAPES_PRIX.length} envoyé à ${st.email}`, { etape: payload.etape, sujet });
  return "envoye";
}

// ── Pièces jointes (listes de prix) gardées dans le CRM ─────────────────────

const MIME_ACCEPTES = /^(application\/pdf|image\/(jpeg|png|webp|heic|heif|gif)|application\/vnd\.(openxmlformats-officedocument\.(spreadsheetml\.sheet|wordprocessingml\.document)|ms-excel)|application\/msword|text\/csv)$/i;
export const TAILLE_MAX_PIECE = 15 * 1024 * 1024;

export function pieceAcceptee(nom: string, mime: string, taille: number): boolean {
  return taille > 0 && taille <= TAILLE_MAX_PIECE && (MIME_ACCEPTES.test(mime) || /\.(pdf|jpe?g|png|webp|heic|xlsx?|csv|docx?)$/i.test(nom));
}

/** Range la pièce au stockage des téléversements ; retourne sa description (gardée dans le message). */
export async function garderPiece(sousTraitantId: string, nom: string, mime: string, data: Buffer): Promise<PieceJointeGardee> {
  const ext = (path.extname(nom).toLowerCase().match(/^\.[a-z0-9]{1,5}$/) ?? [""])[0];
  const { orgId } = await prismaDuSousTraitant(sousTraitantId);
  const fichier = await nouvelleCle(`st-${sousTraitantId}-${Date.now()}-${randomBytes(4).toString("hex")}${ext}`, orgId);
  await stockage(orgId).put(fichier, data, mime);
  return { nom: nom.slice(0, 160), fichier, mime, taille: data.length };
}

// ── Programme de référencement (offert aux sous-traitants) ──────────────────

/** Ajoute le sous-traitant au Référencement (fiche Referrer « Sous-traitant », statut Intéressé) + tâche pour l'admin. */
export async function ajouterAuReferencement(sousTraitantId: string, origine: string): Promise<{ referrerId: string; deja: boolean }> {
  const { db, orgId } = await prismaDuSousTraitant(sousTraitantId);
  const st = await db.sousTraitant.findUniqueOrThrow({ where: { id: sousTraitantId } });
  if (st.referrerId) {
    await db.referrer.update({ where: { id: st.referrerId }, data: { statut: "INTERESSE", interesseAt: new Date() } }).catch(() => null);
    return { referrerId: st.referrerId, deja: true };
  }
  const r = await db.referrer.create({
    data: {
      organizationId: orgId,
      nom: st.contactNom || st.nom,
      agence: st.contactNom ? st.nom : null,
      type: "Sous-traitant",
      phone: st.phone,
      email: st.email,
      ville: st.ville,
      website: st.website,
      statut: "INTERESSE",
      interesseAt: new Date(),
      notes: `Sous-traitant (${st.specialite}) intéressé par le programme de référencement — ${origine}.`,
    },
  });
  await db.sousTraitant.update({ where: { id: st.id }, data: { referrerId: r.id } });
  await db.todo
    .create({
      data: {
        organizationId: orgId,
        titre: `🤝 ${st.nom} (sous-traitant) veut rejoindre le programme de référencement`,
        description: `${st.specialite} — ${[st.contactNom, st.phone, st.email].filter(Boolean).join(" · ")}\nOrigine : ${origine}.\nFiche créée en Référencement (type « Sous-traitant ») : lui envoyer l'entente.`,
        priorite: "HAUTE",
        statut: "A_FAIRE",
        echeance: new Date(Date.now() + 24 * 3600_000),
      },
    })
    .catch((e) => journal.error("[demande-prix] tâche référencement:", (e as Error).message));
  await journaliserSt(st.id, `Ajouté au programme de référencement (${origine})`);
  return { referrerId: r.id, deja: false };
}
