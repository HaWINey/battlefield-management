"use server";

import { revalidatePath } from "next/cache";
import { action, type ResultatAction } from "@/server/action";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { chargerFiche } from "@/lib/fiches/donnees";
import { LIBELLE_TYPE_PIECE, TYPES_PIECE, type TypePiece } from "@/lib/fiches/types";
import type { PlacementPiece } from "@/lib/fiches/maison/assemblage";
import { dupliquerSaisie, gabaritVersSaisie, lireContenuGabarit, miroirSaisie, saisieVersGabarit, type AxeMiroir } from "@/lib/fiches/maison/transformations";
import {
  ajouterEtage as ajouterEtagePur, deplacerEtage as deplacerEtagePur, ETAGE_PAR_DEFAUT, lireEtages, lireNord, lirePlacement, nomValide,
  renommerEtage as renommerEtagePur, retirerEtage as retirerEtagePur, type EtageMaison,
} from "@/lib/fiches/maison/plan-maison";
import { ficheDuDossier, listerGabaritsPiece, type GabaritResume } from "@/lib/fiches/maison/donnees";
import { creerFicheDepuisSaisie, enregistrerEtages, idValide, lirePlan, poserFiche, resoudreRattachement } from "@/lib/fiches/maison/serveur";

/**
 * Plan de maison (plan mesures-reekon, § 8) : plusieurs fiches de mesures posées sur des plans d'étage,
 * murs communs, portes entre pièces, avant / après ; duplication et miroir de fiches ; gabarits de pièces.
 * Rôles de Exemple seulement (SUPERADMIN toujours admis). Un plan ne contient AUCUNE mesure : il pose des
 * fiches (x, y, rotation, miroir). Retirer une pièce d'un plan ne supprime jamais sa fiche.
 */
const ROLES = ["ADMIN", "OFFICE"] as const;
const AXES: readonly AxeMiroir[] = ["gauche-droite", "haut-bas"];

function revaliderPlan(p: { id: string; clientId: string | null; leadId: string | null; projectId: string | null }) {
  revalidatePath(`/fiches/maison/${p.id}`);
  if (p.clientId) revalidatePath(`/clients/${p.clientId}`);
  if (p.leadId) revalidatePath(`/leads/${p.leadId}`);
  if (p.projectId) revalidatePath(`/projets/${p.projectId}`);
}

// ── Plans ────────────────────────────────────────────────────────────────────

/** Nouveau plan de maison (un étage « Rez-de-chaussée »), rattaché à un projet, un lead ou un client. */
export const creerPlanMaison = action({ nom: "fiches.maison.creer", roles: [...ROLES] }, () => async (
  user,
  input: { nom?: string | null; clientId?: string | null; leadId?: string | null; projectId?: string | null },
): Promise<ResultatAction & { id?: string }> => {
  await exigerFonctionActive("fiches");
  if (!input || typeof input !== "object") return { ok: false, error: "Demande invalide." };
  const lien = await resoudreRattachement(input);
  if ("erreur" in lien) return { ok: false, error: lien.erreur };
  const nom = nomValide(input.nom, 120) ?? "Plan de la maison";
  const { db } = await prismaOrg();
  const plan = await db.planMaison.create({
    data: { organizationId: await getOrgId(), nom, ...lien, etages: [{ ...ETAGE_PAR_DEFAUT }] },
    select: { id: true },
  });
  await recordAudit({ entityType: "FICHE_PIECE", entityId: plan.id, action: "CREATE", user, summary: `Plan de maison « ${nom} » créé` });
  revaliderPlan({ id: plan.id, ...lien });
  return { ok: true, id: plan.id };
});

export const renommerPlanMaison = action({ nom: "fiches.maison.renommer", roles: [...ROLES] }, () => async (_user, id: string, nom: string): Promise<ResultatAction> => {
  await exigerFonctionActive("fiches");
  const plan = await lirePlan(id);
  if (!plan) return { ok: false, error: "Plan introuvable." };
  const n = nomValide(nom, 120);
  if (!n) return { ok: false, error: "Nom invalide." };
  const { db } = await prismaOrg();
  await db.planMaison.update({ where: { id: plan.id }, data: { nom: n } });
  revaliderPlan(plan);
  return { ok: true };
});

/** Supprime le plan et ses poses ; les fiches de mesures restent intactes. */
export const supprimerPlanMaison = action({ nom: "fiches.maison.supprimer", roles: [...ROLES] }, () => async (user, id: string): Promise<ResultatAction> => {
  await exigerFonctionActive("fiches");
  const plan = await lirePlan(id);
  if (!plan) return { ok: false, error: "Plan introuvable." };
  const { db } = await prismaOrg();
  await db.planMaison.delete({ where: { id: plan.id } }); // poses : Cascade ; fiches : intactes
  await recordAudit({ entityType: "FICHE_PIECE", entityId: plan.id, action: "DELETE", user, summary: `Plan de maison « ${plan.nom} » supprimé (fiches gardées)` });
  revaliderPlan(plan);
  return { ok: true };
});

/** Nord du plan : angle de la flèche en degrés (0 = haut de la page), null = pas de nord. */
export const reglerNordPlanMaison = action({ nom: "fiches.maison.nord", roles: [...ROLES] }, () => async (_user, id: string, nordDeg: number | null): Promise<ResultatAction> => {
  await exigerFonctionActive("fiches");
  const plan = await lirePlan(id);
  if (!plan) return { ok: false, error: "Plan introuvable." };
  const n = lireNord(nordDeg);
  if (n === undefined) return { ok: false, error: "Angle invalide." };
  const { db } = await prismaOrg();
  await db.planMaison.update({ where: { id: plan.id }, data: { nordDeg: n } });
  revalidatePath(`/fiches/maison/${plan.id}`);
  return { ok: true };
});

// ── Pièces sur le plan ───────────────────────────────────────────────────────

/** Pose une fiche existante du même dossier sur un étage (placement facultatif : sinon à droite des autres). */
export const ajouterPieceAuPlan = action({ nom: "fiches.maison.ajouterPiece", roles: [...ROLES] }, () => async (
  _user,
  planId: string,
  ficheId: string,
  etageId: string,
  placement: PlacementPiece | null = null,
): Promise<ResultatAction & { poseId?: string }> => {
  await exigerFonctionActive("fiches");
  const plan = await lirePlan(planId);
  if (!plan) return { ok: false, error: "Plan introuvable." };
  if (!idValide(ficheId)) return { ok: false, error: "Fiche invalide." };
  if (!lireEtages(plan.etages).some((e) => e.id === etageId)) return { ok: false, error: "Étage introuvable." };
  const pose = placement === null || placement === undefined ? null : lirePlacement(placement);
  if (placement != null && !pose) return { ok: false, error: "Position invalide." };
  const { db } = await prismaOrg();
  const fiche = await db.fichePiece.findUnique({ where: { id: ficheId }, select: { id: true, clientId: true, leadId: true, projectId: true } });
  if (!fiche) return { ok: false, error: "Fiche introuvable." };
  if (!ficheDuDossier(plan, fiche)) return { ok: false, error: "Cette pièce n'appartient pas au même client, lead ou projet que le plan." };
  if (await db.piecePlanMaison.findFirst({ where: { planId: plan.id, ficheId }, select: { id: true } })) return { ok: false, error: "Cette pièce est déjà sur le plan." };
  const r = await poserFiche(plan, ficheId, etageId, pose);
  revalidatePath(`/fiches/maison/${plan.id}`);
  return { ok: true, poseId: r.id };
});

/** Crée une pièce NEUVE (4 murs à mesurer, ou un gabarit) dans le dossier du plan et la pose sur l'étage. */
export const ajouterPieceNeuve = action({ nom: "fiches.maison.ajouterPieceNeuve", roles: [...ROLES] }, () => async (
  user,
  planId: string,
  etageId: string,
  input: { type: TypePiece; nom?: string | null; gabaritId?: string | null },
): Promise<ResultatAction & { ficheId?: string; poseId?: string }> => {
  await exigerFonctionActive("fiches");
  const plan = await lirePlan(planId);
  if (!plan) return { ok: false, error: "Plan introuvable." };
  if (!lireEtages(plan.etages).some((e) => e.id === etageId)) return { ok: false, error: "Étage introuvable." };
  if (!input || typeof input !== "object") return { ok: false, error: "Demande invalide." };
  const lien = { clientId: plan.clientId, leadId: plan.leadId, projectId: plan.projectId };
  const { db } = await prismaOrg();
  let ficheId: string;
  if (input.gabaritId) {
    if (!idValide(input.gabaritId)) return { ok: false, error: "Gabarit invalide." };
    const g = await db.gabaritPiece.findUnique({ where: { id: input.gabaritId }, select: { nom: true, contenu: true } });
    const contenu = g ? lireContenuGabarit(g.contenu) : null;
    if (!g || !contenu) return { ok: false, error: "Gabarit introuvable ou illisible." };
    const r = await creerFicheDepuisSaisie(user.id, gabaritVersSaisie(contenu, { nom: nomValide(input.nom, 120) ?? g.nom }), lien);
    if ("erreur" in r) return { ok: false, error: r.erreur };
    ficheId = r.id;
  } else {
    if (!TYPES_PIECE.includes(input.type)) return { ok: false, error: "Type de pièce invalide." };
    const nom = nomValide(input.nom, 120) ?? LIBELLE_TYPE_PIECE[input.type];
    const organizationId = await getOrgId();
    const f = await db.fichePiece.create({
      data: {
        organizationId, type: input.type, nom, ...lien,
        murs: { create: (["E", "S", "O", "N"] as const).map((direction, i) => ({ organizationId, ordre: i + 1, direction })) },
      },
      select: { id: true },
    });
    ficheId = f.id;
  }
  await recordAudit({ entityType: "FICHE_PIECE", entityId: ficheId, action: "CREATE", user, summary: `Fiche créée depuis le plan de maison « ${plan.nom} »` });
  const pose = await poserFiche(plan, ficheId, etageId, null);
  revaliderPlan(plan);
  return { ok: true, ficheId, poseId: pose.id };
});

/** Retire une pièce du plan (sa fiche de mesures reste). */
export const retirerPieceDuPlan = action({ nom: "fiches.maison.retirerPiece", roles: [...ROLES] }, () => async (_user, planId: string, ficheId: string): Promise<ResultatAction> => {
  await exigerFonctionActive("fiches");
  const plan = await lirePlan(planId);
  if (!plan) return { ok: false, error: "Plan introuvable." };
  if (!idValide(ficheId)) return { ok: false, error: "Fiche invalide." };
  const { db } = await prismaOrg();
  const r = await db.piecePlanMaison.deleteMany({ where: { planId: plan.id, ficheId } });
  if (!r.count) return { ok: false, error: "Cette pièce n'est pas sur le plan." };
  revalidatePath(`/fiches/maison/${plan.id}`);
  return { ok: true };
});

/** Déplace / tourne / retourne une pièce sur le plan, ou la change d'étage. */
export const deplacerPieceDuPlan = action({ nom: "fiches.maison.deplacerPiece", roles: [...ROLES] }, () => async (
  _user,
  planId: string,
  ficheId: string,
  placement: PlacementPiece & { etageId?: string },
): Promise<ResultatAction> => {
  await exigerFonctionActive("fiches");
  const plan = await lirePlan(planId);
  if (!plan) return { ok: false, error: "Plan introuvable." };
  if (!idValide(ficheId)) return { ok: false, error: "Fiche invalide." };
  const pose = lirePlacement(placement);
  if (!pose) return { ok: false, error: "Position invalide." };
  const etageId = placement && typeof placement === "object" ? placement.etageId : undefined;
  if (etageId !== undefined && !lireEtages(plan.etages).some((e) => e.id === etageId)) return { ok: false, error: "Étage introuvable." };
  const { db } = await prismaOrg();
  const r = await db.piecePlanMaison.updateMany({
    where: { planId: plan.id, ficheId },
    data: { xMm: pose.xMm, yMm: pose.yMm, rotationDeg: pose.rotationDeg, miroir: pose.miroir, ...(etageId ? { etageId } : {}) },
  });
  if (!r.count) return { ok: false, error: "Cette pièce n'est pas sur le plan." };
  await db.planMaison.update({ where: { id: plan.id }, data: { updatedAt: new Date() } });
  return { ok: true };
});

// ── Étages ───────────────────────────────────────────────────────────────────

export const ajouterEtagePlan = action({ nom: "fiches.maison.etageAjouter", roles: [...ROLES] }, () => async (_user, planId: string, nom: string | null = null): Promise<ResultatAction & { etageId?: string; etages?: EtageMaison[] }> => {
  await exigerFonctionActive("fiches");
  const plan = await lirePlan(planId);
  if (!plan) return { ok: false, error: "Plan introuvable." };
  const r = ajouterEtagePur(lireEtages(plan.etages), nom);
  if ("erreur" in r) return { ok: false, error: r.erreur };
  await enregistrerEtages(plan.id, r.etages);
  revalidatePath(`/fiches/maison/${plan.id}`);
  return { ok: true, etageId: r.id, etages: r.etages };
});

export const renommerEtagePlan = action({ nom: "fiches.maison.etageRenommer", roles: [...ROLES] }, () => async (_user, planId: string, etageId: string, nom: string): Promise<ResultatAction & { etages?: EtageMaison[] }> => {
  await exigerFonctionActive("fiches");
  const plan = await lirePlan(planId);
  if (!plan) return { ok: false, error: "Plan introuvable." };
  const r = renommerEtagePur(lireEtages(plan.etages), etageId, nom);
  if ("erreur" in r) return { ok: false, error: r.erreur };
  await enregistrerEtages(plan.id, r);
  revalidatePath(`/fiches/maison/${plan.id}`);
  return { ok: true, etages: r };
});

/** Retire un étage VIDE (les pièces s'enlèvent ou se déplacent d'abord). */
export const retirerEtagePlan = action({ nom: "fiches.maison.etageRetirer", roles: [...ROLES] }, () => async (_user, planId: string, etageId: string): Promise<ResultatAction & { etages?: EtageMaison[] }> => {
  await exigerFonctionActive("fiches");
  const plan = await lirePlan(planId);
  if (!plan) return { ok: false, error: "Plan introuvable." };
  if (typeof etageId !== "string") return { ok: false, error: "Étage invalide." };
  const { db } = await prismaOrg();
  const n = await db.piecePlanMaison.count({ where: { planId: plan.id, etageId } });
  const r = retirerEtagePur(lireEtages(plan.etages), etageId, n);
  if ("erreur" in r) return { ok: false, error: r.erreur };
  await enregistrerEtages(plan.id, r);
  revalidatePath(`/fiches/maison/${plan.id}`);
  return { ok: true, etages: r };
});

export const deplacerEtagePlan = action({ nom: "fiches.maison.etageDeplacer", roles: [...ROLES] }, () => async (_user, planId: string, etageId: string, sens: number): Promise<ResultatAction & { etages?: EtageMaison[] }> => {
  await exigerFonctionActive("fiches");
  const plan = await lirePlan(planId);
  if (!plan) return { ok: false, error: "Plan introuvable." };
  if (sens !== -1 && sens !== 1) return { ok: false, error: "Sens invalide." };
  const r = deplacerEtagePur(lireEtages(plan.etages), etageId, sens as -1 | 1);
  if ("erreur" in r) return { ok: false, error: r.erreur };
  await enregistrerEtages(plan.id, r);
  revalidatePath(`/fiches/maison/${plan.id}`);
  return { ok: true, etages: r };
});

// ── Duplication et miroir de fiches ──────────────────────────────────────────

/**
 * Duplique une fiche de mesures (normale ou en miroir) en une NOUVELLE fiche du même client / lead / projet.
 * Copiés : murs, éléments, diagonales, notes. Pas copiés : photos, variantes, journal des mesures.
 * Avec `planId`, la copie est aussi posée sur le plan (à côté des autres pièces de l'étage).
 */
export const dupliquerFiche = action({ nom: "fiches.maison.dupliquerFiche", roles: [...ROLES] }, () => async (
  user,
  ficheId: string,
  options: { miroir?: AxeMiroir | null; nom?: string | null; planId?: string | null; etageId?: string | null } = {},
): Promise<ResultatAction & { id?: string; avertissements?: string[]; poseId?: string }> => {
  await exigerFonctionActive("fiches");
  if (!idValide(ficheId)) return { ok: false, error: "Fiche invalide." };
  const o = options && typeof options === "object" ? options : {};
  if (o.miroir != null && !AXES.includes(o.miroir)) return { ok: false, error: "Miroir invalide (gauche-droite ou haut-bas)." };
  const { db } = await prismaOrg();
  const lien = await db.fichePiece.findUnique({ where: { id: ficheId }, select: { clientId: true, leadId: true, projectId: true } });
  const f = lien ? await chargerFiche(ficheId) : null;
  if (!f || !lien) return { ok: false, error: "Fiche introuvable." };
  let saisie = f.saisie;
  let avertissements: string[] = [];
  if (o.miroir) ({ saisie, avertissements } = miroirSaisie(saisie, o.miroir));
  const nom = nomValide(o.nom, 120) ?? `${f.saisie.nom} (${o.miroir ? "miroir" : "copie"})`.slice(0, 120);
  const r = await creerFicheDepuisSaisie(user.id, dupliquerSaisie(saisie, { nom }), lien);
  if ("erreur" in r) return { ok: false, error: r.erreur };
  await recordAudit({ entityType: "FICHE_PIECE", entityId: r.id, action: "CREATE", user, summary: `Fiche « ${nom} » créée par ${o.miroir ? `miroir (${o.miroir})` : "copie"} de « ${f.saisie.nom} »` });
  let poseId: string | undefined;
  if (o.planId) {
    const plan = await lirePlan(o.planId);
    if (plan && ficheDuDossier(plan, lien)) {
      const etages = lireEtages(plan.etages);
      const etageId = etages.some((e) => e.id === o.etageId) ? o.etageId! : etages[0].id;
      poseId = (await poserFiche(plan, r.id, etageId, null)).id;
      revalidatePath(`/fiches/maison/${plan.id}`);
    }
  }
  if (lien.clientId) revalidatePath(`/clients/${lien.clientId}`);
  if (lien.leadId) revalidatePath(`/leads/${lien.leadId}`);
  if (lien.projectId) revalidatePath(`/projets/${lien.projectId}`);
  return { ok: true, id: r.id, avertissements, ...(poseId ? { poseId } : {}) };
});

// ── Gabarits de pièces ───────────────────────────────────────────────────────

/** Enregistre la forme et les mesures d'une fiche comme gabarit réutilisable (sans client, sans photo, sans notes). */
export const enregistrerGabarit = action({ nom: "fiches.maison.gabaritEnregistrer", roles: [...ROLES] }, () => async (user, ficheId: string, nom: string): Promise<ResultatAction & { id?: string }> => {
  await exigerFonctionActive("fiches");
  if (!idValide(ficheId)) return { ok: false, error: "Fiche invalide." };
  const n = nomValide(nom, 120);
  if (!n) return { ok: false, error: "Nom du gabarit invalide." };
  const f = await chargerFiche(ficheId);
  if (!f) return { ok: false, error: "Fiche introuvable." };
  if (f.saisie.murs.length < 3) return { ok: false, error: "Il faut au moins 3 murs pour faire un gabarit." };
  const { db } = await prismaOrg();
  const g = await db.gabaritPiece.create({
    data: { organizationId: await getOrgId(), nom: n, type: f.saisie.type, contenu: JSON.parse(JSON.stringify(saisieVersGabarit(f.saisie, n))), creeParId: user.id },
    select: { id: true },
  });
  return { ok: true, id: g.id };
});

export const listerGabarits = action({ nom: "fiches.maison.gabaritLister", roles: [...ROLES] }, () => async (_user, type: TypePiece | null = null): Promise<ResultatAction & { gabarits?: GabaritResume[] }> => {
  await exigerFonctionActive("fiches");
  if (type !== null && !TYPES_PIECE.includes(type)) return { ok: false, error: "Type de pièce invalide." };
  return { ok: true, gabarits: await listerGabaritsPiece(type ?? undefined) };
});

/** Crée une nouvelle fiche à partir d'un gabarit, rattachée à un projet, un lead ou un client (ou au dossier d'un plan, où elle est posée). */
export const appliquerGabarit = action({ nom: "fiches.maison.gabaritAppliquer", roles: [...ROLES] }, () => async (
  user,
  gabaritId: string,
  cible: { nom?: string | null; clientId?: string | null; leadId?: string | null; projectId?: string | null; planId?: string | null; etageId?: string | null },
): Promise<ResultatAction & { id?: string; poseId?: string }> => {
  await exigerFonctionActive("fiches");
  if (!idValide(gabaritId)) return { ok: false, error: "Gabarit invalide." };
  if (!cible || typeof cible !== "object") return { ok: false, error: "Demande invalide." };
  if (cible.planId) {
    const plan = await lirePlan(cible.planId);
    if (!plan) return { ok: false, error: "Plan introuvable." };
    const etages = lireEtages(plan.etages);
    const etageId = etages.some((e) => e.id === cible.etageId) ? cible.etageId! : etages[0].id;
    // Même chemin que « pièce neuve » depuis un gabarit (vérifications comprises).
    const r = await ajouterPieceNeuve(plan.id, etageId, { type: "AUTRE", nom: cible.nom ?? null, gabaritId });
    return r.ok ? { ok: true, id: r.ficheId, poseId: r.poseId } : { ok: false, error: r.error };
  }
  const lien = await resoudreRattachement(cible);
  if ("erreur" in lien) return { ok: false, error: lien.erreur };
  const { db } = await prismaOrg();
  const g = await db.gabaritPiece.findUnique({ where: { id: gabaritId }, select: { nom: true, contenu: true } });
  const contenu = g ? lireContenuGabarit(g.contenu) : null;
  if (!g || !contenu) return { ok: false, error: "Gabarit introuvable ou illisible." };
  const r = await creerFicheDepuisSaisie(user.id, gabaritVersSaisie(contenu, { nom: nomValide(cible.nom, 120) ?? g.nom }), lien);
  if ("erreur" in r) return { ok: false, error: r.erreur };
  await recordAudit({ entityType: "FICHE_PIECE", entityId: r.id, action: "CREATE", user, summary: `Fiche créée depuis le gabarit « ${g.nom} »` });
  if (lien.clientId) revalidatePath(`/clients/${lien.clientId}`);
  if (lien.leadId) revalidatePath(`/leads/${lien.leadId}`);
  if (lien.projectId) revalidatePath(`/projets/${lien.projectId}`);
  return { ok: true, id: r.id };
});

export const supprimerGabarit = action({ nom: "fiches.maison.gabaritSupprimer", roles: [...ROLES] }, () => async (_user, id: string): Promise<ResultatAction> => {
  await exigerFonctionActive("fiches");
  if (!idValide(id)) return { ok: false, error: "Gabarit invalide." };
  const { db } = await prismaOrg();
  const r = await db.gabaritPiece.deleteMany({ where: { id } });
  if (!r.count) return { ok: false, error: "Gabarit introuvable." };
  return { ok: true };
});
