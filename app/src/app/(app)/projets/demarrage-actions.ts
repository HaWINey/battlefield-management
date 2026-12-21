"use server";

/**
 * Module 16 — démarrage de projet : actions de l'interface (onglets Démarrage, Liste d'achat, Équipement) et du
 * connecteur MCP (lib/mcp/pont/modules/demarrage_projet.ts). Toute modification manuelle d'un article ou d'un
 * équipement pose `modifieManuellement` et s'inscrit au journal d'audit (R14). Les envois au client passent par une
 * demande d'approbation (R16) : `demanderEnvoiClient` ne fait partir aucun message.
 */
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { action } from "@/server/action";
import { AccesRefuse, rolesPour } from "@/lib/securite/permissions";
import { exigerProjetVisible, roleRestreintAuxProjets } from "@/lib/securite/acces-projet";
import { changerDatesProjet } from "@/lib/projects/changer-dates";
import { prismaOrg } from "@/lib/organisation/db";
import { existeDansOrg } from "@/lib/organisation/exiger";
import { recordAudit } from "@/lib/audit";
import type { SessionUser } from "@/lib/session";
import { startProject } from "@/lib/projects/start";
import { regenerateProjectPlan } from "@/lib/projects/regenerer";
import { marquerDepotRecu } from "@/lib/projects/depot";
import { apercuDepuisDemarrage, demanderEnvoi, envoyerConfirmation, envoyerCourrielSimple, type TypeEnvoi } from "@/lib/projects/envoi-confirmation";
import { itemsValides } from "@/lib/projects/gabarits";
import { lireGabaritConfirmation } from "@/lib/projects/courriel-confirmation";
import { lireFermetures, versDate } from "@/lib/projects/calendrier";
import { MODES_ACHAT, MODES_EQUIPEMENT, STATUTS_ACHAT, STATUTS_EQUIPEMENT } from "@/lib/projects/lecture";
import { reserverNumerosBc } from "@/lib/achats/bons";

const ROLES = rolesPour("projets");
const D = (n: number) => new Prisma.Decimal(n);
const estJour = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const texte = (v: unknown, max = 500) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const nombre = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v.replace(",", "."))) ? Number(v.replace(",", ".")) : null);

/** Liste d'achat modifiée : le budget interne suit si ses matériaux y sont liés (au mieux). */
async function suivreBudget(projectId: string) {
  await (await import("@/lib/projects/budget")).synchroniserBudget(projectId);
}

function rafraichir(projectId: string) {
  revalidatePath(`/projets/${projectId}`);
  revalidatePath(`/m/achats/${projectId}`);
  revalidatePath("/planification");
  revalidatePath("/dashboard");
}

async function auditer(user: SessionUser, projectId: string, summary: string) {
  await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary });
}

// ── Plan ──────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Démarre le projet d'une soumission acceptée (aperçu par défaut). `dryRun: false` crée le plan (R1–R11) ; aucun
 * courriel ne part d'ici (le courriel automatique est celui de la signature ; sinon « Renvoyer », par approbation).
 */
export const demarrerProjet = action({ nom: "demarrage-projet.demarrer", roles: ROLES }, () => async (user, a: { quoteId?: string; projectId?: string; dateDebut?: string | null; options?: number[] | null; dryRun?: boolean }) => {
  const { db } = await prismaOrg();
  let quoteId = texte(a.quoteId, 60);
  if (!quoteId && a.projectId) {
    await exigerProjetVisible(user, a.projectId);
    const q = await db.quote.findFirst({ where: { projectId: a.projectId, status: "ACCEPTE" }, orderBy: { signedAt: "desc" }, select: { id: true } });
    if (!q) return { ok: false as const, error: "Aucune soumission acceptée n'est rattachée à ce projet." };
    quoteId = q.id;
  }
  if (!quoteId) return { ok: false as const, error: "quoteId ou projectId requis." };
  const dryRun = a.dryRun !== false;
  const r = await startProject(quoteId, { mode: "manuel", dateDebut: a.dateDebut ?? null, options: a.options ?? null, dryRun, userId: user.id });
  if (!r.ok) return r;
  if (r.etat === "APERCU") return { ...r, courriel: await apercuDepuisDemarrage(r) };
  if (r.etat === "GENERE") {
    await suivreBudget(r.projectId!);
    await auditer(user, r.projectId!, `Plan du projet généré depuis ${r.numero}`);
    rafraichir(r.projectId!);
  }
  return r;
});

/**
 * Ajoute au plan d'un projet DÉJÀ démarré les éléments d'une autre soumission acceptée de ce projet (avenant) : tâches,
 * liste d'achat, équipement, à-faire, repérables par leur origine. Fait tout seul à la signature ; ici pour un rejeu
 * ou une soumission acceptée à la main. Aperçu par défaut ; idempotent (un 2e appel ne rajoute rien).
 */
export const ajouterSoumissionAuPlanProjet = action({ nom: "demarrage-projet.ajouterSoumission", roles: ROLES }, () => async (user, a: { quoteId: string; dateDebut?: string | null; options?: number[] | null; dryRun?: boolean }) => {
  const quoteId = texte(a.quoteId, 60);
  if (!quoteId) return { ok: false as const, error: "quoteId requis." };
  if (a.dateDebut != null && !estJour(a.dateDebut)) return { ok: false as const, error: "Date de début invalide (AAAA-MM-JJ attendu)." };
  const q = await (await prismaOrg()).db.quote.findUnique({ where: { id: quoteId }, select: { projectId: true } });
  if (q?.projectId) await exigerProjetVisible(user, q.projectId);
  const { ajouterSoumissionAuPlan } = await import("@/lib/projects/ajout-soumission");
  const r = await ajouterSoumissionAuPlan(quoteId, { dryRun: a.dryRun !== false, dateDebut: a.dateDebut ?? null, options: a.options ?? null, userId: user.id });
  if (r.ok && r.etat === "AJOUTE") {
    await auditer(user, r.projectId, `Soumission ${r.numero} ajoutée au plan du projet`);
    rafraichir(r.projectId);
  }
  return r;
});

/** Régénère le plan (R12) : aperçu du diff, puis application avec `confirmer: true`. */
export const regenererPlan = action({ nom: "demarrage-projet.regenerer", roles: ROLES }, () => async (user, projectId: string, o?: { confirmer?: boolean; options?: number[] | null }) => {
  await exigerProjetVisible(user, projectId);
  const r = await regenerateProjectPlan(projectId, { confirmer: o?.confirmer === true, options: o?.options ?? null, userId: user.id });
  if (r.ok && r.applique) {
    await suivreBudget(projectId);
    await auditer(user, projectId, `Plan régénéré : ${r.ajouts} ajout(s), ${r.modifications} modification(s), ${r.annulations} retrait(s)`);
    rafraichir(projectId);
  }
  return r;
});

/**
 * Change la date de début (R13), par la logique commune (lib/projects/changer-dates.ts) : la même que le formulaire du
 * projet et la liste. `notifierClient` crée une demande d'approbation (rien ne part).
 */
export const changerDateDebutProjet = action({ nom: "demarrage-projet.changerDate", roles: ROLES }, () => async (user, projectId: string, date: string, notifierClient: boolean = false) => {
  await exigerProjetVisible(user, projectId);
  if (!estJour(date)) return { ok: false as const, error: "Date invalide (AAAA-MM-JJ attendu)." };
  const r = await changerDatesProjet(projectId, { debut: date, aviserClient: notifierClient }, user);
  if (!r.ok) return r;
  rafraichir(projectId);
  return r;
});

/**
 * Date de début convenue avec le client AVANT la signature (R3) : reprise telle quelle à la génération. La soumission
 * doit être visible : celle d'un projet assigné pour un chargé de projet ; sans projet, rôles du bureau seulement (L2B-12).
 */
export const fixerDateProposee = action({ nom: "demarrage-projet.dateProposee", roles: ROLES }, () => async (user, quoteId: string, date: string | null) => {
  if (date && !estJour(date)) return { ok: false, error: "Date invalide (AAAA-MM-JJ attendu)." };
  const { db } = await prismaOrg();
  const soumission = await db.quote.findUnique({ where: { id: String(quoteId) }, select: { projectId: true } });
  if (!soumission) return { ok: false, error: "Soumission introuvable." };
  if (soumission.projectId) await exigerProjetVisible(user, soumission.projectId);
  else if (roleRestreintAuxProjets(user)) throw new AccesRefuse();
  const q = await db.quote.update({ where: { id: quoteId }, data: { dateDebutProposee: date ? versDate(date) : null }, select: { numero: true } });
  await recordAudit({ entityType: "QUOTE", entityId: quoteId, action: "UPDATE", user, summary: `${q.numero} : date de début proposée ${date ?? "retirée"}` });
  revalidatePath(`/devis/${quoteId}`);
  return { ok: true };
});

// ── Dépôt et envois au client ─────────────────────────────────────────────────────────────────────────────────

export const marquerDepot = action({ nom: "demarrage-projet.depotRecu", roles: ROLES }, () => async (user, projectId: string) => {
  await exigerProjetVisible(user, projectId);
  const r = await marquerDepotRecu(projectId);
  if (r.ok) { await auditer(user, projectId, "Dépôt marqué reçu"); rafraichir(projectId); }
  return r;
});

/** Demande d'approbation d'un envoi au client : confirmation (renvoi), date (changement de date), depot (rappel). */
export const demanderEnvoiClient = action({ nom: "demarrage-projet.demanderEnvoi", roles: ROLES }, () => async (user, projectId: string, type: TypeEnvoi) => {
  await exigerProjetVisible(user, projectId);
  if (!["confirmation", "date", "depot"].includes(type)) return { ok: false, error: "Type d'envoi inconnu." };
  const d = await demanderEnvoi(projectId, type, { userId: user.id, nom: user.name ?? user.email ?? "CRM" });
  rafraichir(projectId);
  return { ok: true, id: d.action_id, message: "Demande créée : l'envoi partira après l'approbation (Réglages → Approbations)." };
});

/** ENVOI RÉEL du courriel de confirmation (copie signée jointe). Exécutée à l'approbation. */
export const envoyerConfirmationClient = action({ nom: "demarrage-projet.envoyerConfirmation", roles: ["ADMIN"] }, () => async (user, projectId: string) => {
  const r = await envoyerConfirmation(projectId, { texto: false });
  if (r.ok) { await auditer(user, projectId, `Courriel de confirmation envoyé à ${r.a}`); rafraichir(projectId); }
  return r;
});

/** ENVOI RÉEL du courriel « date de début » au client. Exécutée à l'approbation. */
export const aviserDateDebutClient = action({ nom: "demarrage-projet.aviserDateDebut", roles: ["ADMIN"] }, () => async (user, projectId: string) => {
  const r = await envoyerCourrielSimple(projectId, "date");
  if (r.ok) await auditer(user, projectId, `Courriel de date de début envoyé à ${r.a}`);
  return r;
});

/** ENVOI RÉEL du rappel de dépôt au client (sans montant). Exécutée à l'approbation. */
export const rappelerDepotClient = action({ nom: "demarrage-projet.rappelerDepot", roles: ["ADMIN"] }, () => async (user, projectId: string) => {
  const r = await envoyerCourrielSimple(projectId, "depot");
  if (r.ok) await auditer(user, projectId, `Rappel de dépôt envoyé à ${r.a}`);
  return r;
});

// ── Liste d'achat ─────────────────────────────────────────────────────────────────────────────────────────────

export interface ChampsAchat {
  description?: string; quantite?: number | string; unite?: string; materialId?: string | null; vendorId?: string | null; prixUnitaireEstime?: number | string | null;
  dateRequise?: string | null; dateCommandeAuPlusTard?: string | null; mode?: string; note?: string | null;
  /** Clé stable d'une ligne générée (origine CONFIGURATEUR_3D seulement, ex. « 3d:dosseret »). */
  sourceRef?: string | null;
}

async function achatDuProjet(user: SessionUser, id: string) {
  const { db } = await prismaOrg();
  const l = await db.shoppingItem.findUnique({ where: { id } });
  if (!l) return null;
  await exigerProjetVisible(user, l.projectId);
  return l;
}

export const ajouterAchat = action({ nom: "demarrage-projet.achatAjouter", roles: ROLES }, () => async (user, projectId: string, c: ChampsAchat, origine: "MANUEL" | "MCP" | "CONFIGURATEUR_3D" = "MANUEL") => {
  await exigerProjetVisible(user, projectId);
  const { db, orgId } = await prismaOrg();
  // Ligne tirée de la 3D signée (lib/configurateur-3d/serveur/chantier.ts) : origine et clé gardées pour la relance.
  const de3d = origine === "CONFIGURATEUR_3D";
  let description = texte(c.description, 300);
  let unite = texte(c.unite, 30);
  const materialId = texte(c.materialId, 60);
  // Audit 2e organisation (E1) : fournisseur reçu vérifié dans l'organisation avant l'écriture.
  if (!(await existeDansOrg(db, "vendor", texte(c.vendorId, 60)))) return { ok: false, error: "Fournisseur introuvable." };
  if (materialId) {
    const m = await db.material.findUnique({ where: { id: materialId }, select: { nom: true, unite: true } });
    if (!m) return { ok: false, error: "Matériau du catalogue introuvable." };
    description ??= m.nom;
    unite ??= m.unite;
  }
  const quantite = nombre(c.quantite);
  if (!description) return { ok: false, error: "Description (ou matériau du catalogue) requise." };
  if (quantite == null || quantite <= 0) return { ok: false, error: "Quantité requise (plus grande que 0)." };
  const mode = MODES_ACHAT.includes(c.mode as (typeof MODES_ACHAT)[number]) ? (c.mode as string) : "RAMASSAGE";
  if (c.dateRequise && !estJour(c.dateRequise)) return { ok: false, error: "Date requise invalide (AAAA-MM-JJ)." };
  const prix = nombre(c.prixUnitaireEstime);
  const l = await db.shoppingItem.create({
    data: {
      organizationId: orgId, projectId, origine: de3d ? "CONFIGURATEUR_3D" : origine === "MCP" ? "MCP" : "MANUEL", sourceRef: de3d ? texte(c.sourceRef, 120) : null, materialId, description, quantite: D(quantite), unite: unite ?? "unité", vendorId: texte(c.vendorId, 60),
      prixUnitaireEstime: prix != null ? D(prix) : null, prixDate: prix != null ? new Date() : null, montantEstime: prix != null ? D(Math.round(prix * quantite * 100) / 100) : null,
      dateRequise: c.dateRequise ? versDate(c.dateRequise) : null, dateCommandeAuPlusTard: estJour(c.dateCommandeAuPlusTard) ? versDate(c.dateCommandeAuPlusTard) : c.dateRequise ? versDate(c.dateRequise) : null,
      modeApprovisionnement: mode, statut: "A_ACHETER", note: texte(c.note, 1000), ordre: await db.shoppingItem.count({ where: { projectId } }),
    },
    select: { id: true },
  });
  await suivreBudget(projectId);
  await auditer(user, projectId, `Liste d'achat : « ${description} » ajouté (${quantite} ${unite ?? "unité"})`);
  rafraichir(projectId);
  return { ok: true, id: l.id };
});

/** `miseAJour3d` : mise à jour d'une ligne de la 3D signée par la relance (pas « modifiée à la main »). */
export const modifierAchat = action({ nom: "demarrage-projet.achatModifier", roles: ROLES }, () => async (user, id: string, c: ChampsAchat, miseAJour3d: boolean = false) => {
  const l = await achatDuProjet(user, id);
  if (!l) return { ok: false, error: "Article introuvable." };
  const auto = miseAJour3d === true && l.origine === "CONFIGURATEUR_3D";
  const data: Prisma.ShoppingItemUpdateInput = auto ? {} : { modifieManuellement: true };
  const changements: string[] = [];
  if (c.description !== undefined && texte(c.description, 300)) { data.description = texte(c.description, 300)!; changements.push("description"); }
  if (c.unite !== undefined && texte(c.unite, 30)) { data.unite = texte(c.unite, 30)!; changements.push("unité"); }
  let quantite = Number(l.quantite);
  if (c.quantite !== undefined) {
    const q = nombre(c.quantite);
    if (q == null || q <= 0) return { ok: false, error: "Quantité invalide." };
    quantite = q; data.quantite = D(q); changements.push(`quantité ${Number(l.quantite)} → ${q}`);
  }
  let prix = l.prixUnitaireEstime != null ? Number(l.prixUnitaireEstime) : null;
  if (c.prixUnitaireEstime !== undefined) { prix = nombre(c.prixUnitaireEstime); data.prixUnitaireEstime = prix != null ? D(prix) : null; data.prixDate = prix != null ? new Date() : null; changements.push("prix"); }
  if (c.quantite !== undefined || c.prixUnitaireEstime !== undefined) data.montantEstime = prix != null ? D(Math.round(prix * quantite * 100) / 100) : null;
  if (c.vendorId !== undefined) {
    // Audit 2e organisation (E1) : fournisseur reçu vérifié dans l'organisation avant l'écriture.
    if (!(await existeDansOrg((await prismaOrg()).db, "vendor", texte(c.vendorId, 60)))) return { ok: false, error: "Fournisseur introuvable." };
    data.vendorId = texte(c.vendorId, 60); changements.push("fournisseur");
  }
  for (const k of ["dateRequise", "dateCommandeAuPlusTard"] as const) {
    if (c[k] === undefined) continue;
    if (c[k] && !estJour(c[k])) return { ok: false, error: "Date invalide (AAAA-MM-JJ)." };
    data[k] = c[k] ? versDate(c[k] as string) : null; changements.push(k === "dateRequise" ? "date requise" : "date de commande");
  }
  if (c.mode !== undefined) {
    if (!MODES_ACHAT.includes(c.mode as (typeof MODES_ACHAT)[number])) return { ok: false, error: `Mode inconnu (${MODES_ACHAT.join(", ")}).` };
    data.modeApprovisionnement = c.mode; changements.push("mode");
  }
  if (c.note !== undefined) { data.note = texte(c.note, 1000); changements.push("note"); }
  const { db } = await prismaOrg();
  await db.shoppingItem.update({ where: { id }, data });
  await suivreBudget(l.projectId);
  await auditer(user, l.projectId, `Liste d'achat : « ${l.description} » modifié (${changements.join(", ") || "aucun changement"})`);
  rafraichir(l.projectId);
  return { ok: true, id };
});

/** Marque une ou plusieurs lignes A_ACHETER / COMMANDE / RECU / ANNULE. */
export const statutAchats = action({ nom: "demarrage-projet.achatStatut", roles: ROLES }, () => async (user, ids: string[], statut: string) => {
  if (!STATUTS_ACHAT.includes(statut as (typeof STATUTS_ACHAT)[number])) return { ok: false, error: `Statut inconnu (${STATUTS_ACHAT.join(", ")}).` };
  const { db } = await prismaOrg();
  const lignes = await db.shoppingItem.findMany({ where: { id: { in: (ids ?? []).slice(0, 200) } }, select: { id: true, projectId: true, description: true, commandeLe: true } });
  if (!lignes.length) return { ok: false, error: "Aucun article trouvé." };
  const projets = [...new Set(lignes.map((l) => l.projectId))];
  for (const p of projets) await exigerProjetVisible(user, p);
  const now = new Date();
  for (const l of lignes) {
    await db.shoppingItem.update({
      where: { id: l.id },
      data: {
        statut, modifieManuellement: true,
        ...(statut === "COMMANDE" ? { commandeLe: l.commandeLe ?? now, achetePar: user.id, recuLe: null } : {}),
        ...(statut === "RECU" ? { recuLe: now, commandeLe: l.commandeLe ?? now, achetePar: user.id } : {}),
        ...(statut === "A_ACHETER" ? { commandeLe: null, recuLe: null, achetePar: null } : {}),
      },
    });
  }
  for (const p of projets) {
    await suivreBudget(p);
    await auditer(user, p, `Liste d'achat : ${lignes.filter((l) => l.projectId === p).length} article(s) → ${statut}`);
    rafraichir(p);
  }
  return { ok: true, nombre: lignes.length };
});

/** Bon de commande (brouillon) pour une sélection d'articles d'un même projet ; un bon par fournisseur. */
export const creerBonCommande = action({ nom: "demarrage-projet.bonCommande", roles: ROLES }, () => async (user, ids: string[]) => {
  const { db, orgId } = await prismaOrg();
  const lignes = await db.shoppingItem.findMany({ where: { id: { in: (ids ?? []).slice(0, 200) }, statut: { not: "ANNULE" }, purchaseOrderId: null } });
  if (!lignes.length) return { ok: false, error: "Aucun article à mettre sur un bon de commande (déjà sur un bon, ou annulé)." };
  const projectId = lignes[0].projectId;
  if (lignes.some((l) => l.projectId !== projectId)) return { ok: false, error: "Les articles doivent être du même projet." };
  await exigerProjetVisible(user, projectId);
  const noms = new Map((await db.vendor.findMany({ where: { id: { in: lignes.map((l) => l.vendorId).filter((v): v is string => !!v) } }, select: { id: true, nom: true } })).map((v) => [v.id, v.nom]));
  const groupes = new Map<string, typeof lignes>();
  for (const l of lignes) groupes.set(l.vendorId ?? "", [...(groupes.get(l.vendorId ?? "") ?? []), l]);
  // L2B-07 : numéro = plus grand BC- de l'organisation + 1, sous verrou transactionnel ; unicité (organizationId, numero)
  // en base (L2B-49). L6-03 : numérotation partagée avec les bons saisis à la main (lib/achats/bons.ts) ; chaque ligne
  // garde son article (réception par ligne) et le fournisseur du catalogue.
  const crees = await db.$transaction(async (tx) => {
    const numeros = await reserverNumerosBc(tx, orgId, groupes.size);
    const faits: { id: string; numero: string; fournisseur: string }[] = [];
    for (const [vendorId, g] of groupes) {
      const fournisseur = (vendorId && noms.get(vendorId)) || "Fournisseur à préciser";
      const numero = numeros[faits.length];
      const po = await tx.purchaseOrder.create({
        data: {
          organizationId: orgId, projectId, fournisseur, vendorId: vendorId || null, numero, status: "BROUILLON", montant: D(Math.round(g.reduce((s, l) => s + Number(l.montantEstime ?? 0), 0) * 100) / 100),
          lignes: { create: g.map((l) => ({ organizationId: orgId, shoppingItemId: l.id, description: `${l.description} (${l.unite})`.slice(0, 300), quantite: D(Math.round(Number(l.quantite) * 100) / 100), prixUnitaire: D(Math.round(Number(l.prixUnitaireEstime ?? 0) * 100) / 100), montant: D(Number(l.montantEstime ?? 0)) })) },
        },
        select: { id: true },
      });
      await tx.shoppingItem.updateMany({ where: { id: { in: g.map((l) => l.id) } }, data: { purchaseOrderId: po.id } });
      faits.push({ id: po.id, numero, fournisseur });
    }
    return faits;
  }, { maxWait: 10_000, timeout: 20_000 });
  await auditer(user, projectId, `Bon(s) de commande créé(s) : ${crees.map((c) => `${c.numero} (${c.fournisseur})`).join(", ")}`);
  rafraichir(projectId);
  return { ok: true, bons: crees };
});

/** Lie un article à une facture fournisseur ou à une dépense (total réel de la liste). null = délier. */
export const lierAchat = action({ nom: "demarrage-projet.achatLier", roles: ROLES }, () => async (user, id: string, lien: { billId?: string | null; expenseId?: string | null }) => {
  const l = await achatDuProjet(user, id);
  if (!l) return { ok: false, error: "Article introuvable." };
  const { db } = await prismaOrg();
  if (lien.billId && !(await db.bill.findUnique({ where: { id: lien.billId }, select: { id: true } }))) return { ok: false, error: "Facture fournisseur introuvable." };
  if (lien.expenseId && !(await db.expense.findUnique({ where: { id: lien.expenseId }, select: { id: true } }))) return { ok: false, error: "Dépense introuvable." };
  await db.shoppingItem.update({ where: { id }, data: { ...(lien.billId !== undefined ? { billId: lien.billId } : {}), ...(lien.expenseId !== undefined ? { expenseId: lien.expenseId } : {}) } });
  await auditer(user, l.projectId, `Liste d'achat : « ${l.description} » ${lien.billId || lien.expenseId ? "lié à une pièce comptable" : "délié"}`);
  rafraichir(l.projectId);
  return { ok: true, id };
});

// ── Équipement ────────────────────────────────────────────────────────────────────────────────────────────────

export interface ChampsEquipement { description?: string; debut?: string; fin?: string; mode?: string; statut?: string; loueurVendorId?: string | null; coutEstime?: number | string | null; note?: string | null; equipmentTypeId?: string | null }

export const ajouterEquipement = action({ nom: "demarrage-projet.equipementAjouter", roles: ROLES }, () => async (user, projectId: string, c: ChampsEquipement, origine: "MANUEL" | "MCP" = "MANUEL") => {
  await exigerProjetVisible(user, projectId);
  const { db, orgId } = await prismaOrg();
  let description = texte(c.description, 300);
  const equipmentTypeId = texte(c.equipmentTypeId, 60);
  let loueur = texte(c.loueurVendorId, 60);
  if (!(await existeDansOrg(db, "vendor", loueur))) return { ok: false, error: "Loueur introuvable." };
  if (equipmentTypeId) {
    const t = await db.equipmentType.findUnique({ where: { id: equipmentTypeId }, select: { nom: true, loueurVendorId: true } });
    if (!t) return { ok: false, error: "Type d'équipement introuvable." };
    description ??= t.nom;
    loueur ??= t.loueurVendorId;
  }
  if (!description) return { ok: false, error: "Description (ou type d'équipement) requise." };
  if (!estJour(c.debut) || !estJour(c.fin ?? c.debut)) return { ok: false, error: "Dates de début et de fin requises (AAAA-MM-JJ)." };
  const fin = c.fin ?? c.debut;
  if (fin < c.debut) return { ok: false, error: "La fin est avant le début." };
  const mode = MODES_EQUIPEMENT.includes(c.mode as (typeof MODES_EQUIPEMENT)[number]) ? (c.mode as string) : "LOCATION";
  const statut = STATUTS_EQUIPEMENT.includes(c.statut as (typeof STATUTS_EQUIPEMENT)[number]) ? (c.statut as string) : mode === "LOCATION" ? "A_RESERVER" : "RESERVE";
  const cout = nombre(c.coutEstime);
  const e = await db.projectEquipmentNeed.create({
    data: { organizationId: orgId, projectId, origine: origine === "MCP" ? "MCP" : "MANUEL", equipmentTypeId, description, debut: versDate(c.debut), fin: versDate(fin), mode, statut, loueurVendorId: mode === "LOCATION" ? loueur : null, coutEstime: cout != null ? D(cout) : null, note: texte(c.note, 1000) },
    select: { id: true },
  });
  await auditer(user, projectId, `Équipement : « ${description} » ajouté (${c.debut} → ${fin})`);
  rafraichir(projectId);
  return { ok: true, id: e.id };
});

export const modifierEquipement = action({ nom: "demarrage-projet.equipementModifier", roles: ROLES }, () => async (user, id: string, c: ChampsEquipement) => {
  const { db } = await prismaOrg();
  const e = await db.projectEquipmentNeed.findUnique({ where: { id } });
  if (!e) return { ok: false, error: "Équipement introuvable." };
  await exigerProjetVisible(user, e.projectId);
  const data: Prisma.ProjectEquipmentNeedUpdateInput = { modifieManuellement: true };
  const changements: string[] = [];
  if (c.description !== undefined && texte(c.description, 300)) { data.description = texte(c.description, 300)!; changements.push("description"); }
  for (const k of ["debut", "fin"] as const) {
    if (c[k] === undefined) continue;
    if (!estJour(c[k])) return { ok: false, error: "Date invalide (AAAA-MM-JJ)." };
    data[k] = versDate(c[k] as string); changements.push(k === "debut" ? "début" : "fin");
  }
  if (c.mode !== undefined) {
    if (!MODES_EQUIPEMENT.includes(c.mode as (typeof MODES_EQUIPEMENT)[number])) return { ok: false, error: `Mode inconnu (${MODES_EQUIPEMENT.join(", ")}).` };
    data.mode = c.mode; changements.push("mode");
  }
  if (c.statut !== undefined) {
    if (!STATUTS_EQUIPEMENT.includes(c.statut as (typeof STATUTS_EQUIPEMENT)[number])) return { ok: false, error: `Statut inconnu (${STATUTS_EQUIPEMENT.join(", ")}).` };
    data.statut = c.statut; changements.push(`statut → ${c.statut}`);
  }
  if (c.loueurVendorId !== undefined && !(await existeDansOrg(db, "vendor", texte(c.loueurVendorId, 60)))) return { ok: false, error: "Loueur introuvable." };
  if (c.loueurVendorId !== undefined) { data.loueurVendorId = texte(c.loueurVendorId, 60); changements.push("loueur"); }
  if (c.coutEstime !== undefined) { const x = nombre(c.coutEstime); data.coutEstime = x != null ? D(x) : null; changements.push("coût"); }
  if (c.note !== undefined) { data.note = texte(c.note, 1000); changements.push("note"); }
  await db.projectEquipmentNeed.update({ where: { id }, data });
  await auditer(user, e.projectId, `Équipement : « ${e.description} » modifié (${changements.join(", ") || "aucun changement"})`);
  rafraichir(e.projectId);
  return { ok: true, id };
});

// ── Gabarits et réglages ──────────────────────────────────────────────────────────────────────────────────────

/** Crée (sans id) ou modifie un gabarit de tâches administratives. Désactiver = `actif: false`. */
export const enregistrerGabarit = action({ nom: "demarrage-projet.gabaritEnregistrer", roles: ["ADMIN"] }, () => async (user, g: { id?: string; nom?: string; typeSoumission?: string | null; categorieTravauxId?: string | null; actif?: boolean; items?: unknown }) => {
  const { db, orgId } = await prismaOrg();
  let items: Prisma.InputJsonValue | undefined;
  if (g.items !== undefined) {
    try { items = itemsValides(g.items) as unknown as Prisma.InputJsonValue; } catch (e) { return { ok: false, error: (e as Error).message }; }
  }
  if (!(await existeDansOrg(db, "categorieTravaux", texte(g.categorieTravauxId, 60)))) return { ok: false, error: "Catégorie de travaux introuvable." };
  const type = g.typeSoumission === undefined ? undefined : g.typeSoumission === "EXTERIEUR" || g.typeSoumission === "RENOVATION_INTERIEURE" ? g.typeSoumission : null;
  if (g.id) {
    const ex = await db.projectStartTemplate.findUnique({ where: { id: g.id }, select: { id: true } });
    if (!ex) return { ok: false, error: "Gabarit introuvable." };
    await db.projectStartTemplate.update({ where: { id: g.id }, data: { ...(texte(g.nom, 120) ? { nom: texte(g.nom, 120)! } : {}), ...(type !== undefined ? { typeSoumission: type } : {}), ...(g.categorieTravauxId !== undefined ? { categorieTravauxId: texte(g.categorieTravauxId, 60) } : {}), ...(g.actif !== undefined ? { actif: g.actif === true } : {}), ...(items !== undefined ? { items } : {}) } });
    await recordAudit({ entityType: "ORGANISATION", entityId: orgId, action: "UPDATE", user, summary: `Gabarit de démarrage modifié (${g.id})` });
    return { ok: true, id: g.id };
  }
  const nom = texte(g.nom, 120);
  if (!nom || items === undefined) return { ok: false, error: "Nom et items requis pour un nouveau gabarit." };
  const c = await db.projectStartTemplate.create({ data: { organizationId: orgId, nom, typeSoumission: type ?? null, categorieTravauxId: texte(g.categorieTravauxId, 60), actif: g.actif !== false, items }, select: { id: true } });
  await recordAudit({ entityType: "ORGANISATION", entityId: orgId, action: "UPDATE", user, summary: `Gabarit de démarrage « ${nom} » créé` });
  return { ok: true, id: c.id };
});

/** Réglages du démarrage : délai par défaut, marge d'achat, mode et gabarit du courriel de confirmation, calendrier. */
export const reglerDemarrage = action({ nom: "demarrage-projet.reglages", roles: ["ADMIN"] }, () => async (user, r: { delaiDebutDefautJoursOuvrables?: number; margeAchatJoursOuvrables?: number; courrielConfirmationMode?: string; courrielConfirmationGabarit?: unknown; calendrierVacancesConstruction?: boolean; calendrierFermetures?: unknown; programmeEmployesAuto?: boolean }) => {
  const { db, orgId } = await prismaOrg();
  const data: Prisma.OrganizationSettingsUpdateInput = {};
  const entier = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.trunc(v))) : null);
  if (r.delaiDebutDefautJoursOuvrables !== undefined) { const x = entier(r.delaiDebutDefautJoursOuvrables, 0, 120); if (x == null) return { ok: false, error: "Délai invalide." }; data.delaiDebutDefautJoursOuvrables = x; }
  if (r.margeAchatJoursOuvrables !== undefined) { const x = entier(r.margeAchatJoursOuvrables, 0, 30); if (x == null) return { ok: false, error: "Marge invalide." }; data.margeAchatJoursOuvrables = x; }
  if (r.courrielConfirmationMode !== undefined) {
    if (!["AUTO", "APPROBATION", "DESACTIVE"].includes(r.courrielConfirmationMode)) return { ok: false, error: "Mode inconnu (AUTO, APPROBATION, DESACTIVE)." };
    data.courrielConfirmationMode = r.courrielConfirmationMode;
  }
  if (r.courrielConfirmationGabarit !== undefined) data.courrielConfirmationGabarit = r.courrielConfirmationGabarit === null ? Prisma.DbNull : (lireGabaritConfirmation(r.courrielConfirmationGabarit) as Prisma.InputJsonValue);
  // Programme du lendemain publié chaque soir dans le chat des chantiers (lib/projects/programme.ts).
  if (r.programmeEmployesAuto !== undefined) data.programmeEmployesAuto = r.programmeEmployesAuto === true;
  if (r.calendrierVacancesConstruction !== undefined) data.calendrierVacancesConstruction = r.calendrierVacancesConstruction === true;
  if (r.calendrierFermetures !== undefined) data.calendrierFermetures = r.calendrierFermetures === null ? Prisma.DbNull : (lireFermetures(r.calendrierFermetures) as unknown as Prisma.InputJsonValue);
  if (!Object.keys(data).length) return { ok: false, error: "Aucun réglage fourni." };
  await db.organizationSettings.update({ where: { organizationId: orgId }, data });
  await recordAudit({ entityType: "ORGANISATION", entityId: orgId, action: "UPDATE", user, summary: `Réglages du démarrage de projet modifiés (${Object.keys(data).join(", ")})` });
  revalidatePath("/reglages");
  return { ok: true };
});
