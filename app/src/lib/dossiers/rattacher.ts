/**
 * Rattachement des éléments d'un dossier (fiches de mesures, planches de matériaux) à un projet (lot 5b, voir barre.ts).
 * - automatique : à la création / au démarrage du plan d'un projet depuis une soumission, l'estimation de cette
 *   soumission liste ses fiches et planches (lien évident) → elles prennent le projet si elles n'en ont pas encore ;
 * - à la main : sélecteur des cartes Mesures / Matériaux de la fiche client / lead et connecteur
 *   (fiches.croquis.rattacherProjet pour une fiche, fiches.rattacherPlancheProjet pour une planche).
 * Les rendus suivent leur planche ou l'estimation (aucune clé : voir barre.ts).
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";

type Db = PrismaClient | Prisma.TransactionClient;

/** Fiches et planches de l'estimation de la soumission → projet (seulement celles sans projet). Rien n'est déplacé. */
export async function rattacherDossierDeLaSoumission(db: Db, quoteId: string, projectId: string): Promise<{ fiches: number; planches: number }> {
  const est = await db.estimate.findUnique({ where: { quoteId }, select: { ficheIds: true, plancheIds: true } });
  if (!est) return { fiches: 0, planches: 0 };
  const fiches = est.ficheIds.length ? (await db.fichePiece.updateMany({ where: { id: { in: est.ficheIds }, projectId: null }, data: { projectId } })).count : 0;
  const ou: Prisma.PlancheMateriauxWhereInput[] = [];
  if (est.plancheIds.length) ou.push({ id: { in: est.plancheIds } });
  if (est.ficheIds.length) ou.push({ ficheId: { in: est.ficheIds } });
  const planches = ou.length ? (await db.plancheMateriaux.updateMany({ where: { OR: ou, projectId: null }, data: { projectId } })).count : 0;
  return { fiches, planches };
}

/**
 * Rattache à la main une planche de matériaux à un projet du MÊME client (ou du même lead), ou la détache
 * (`projectId` null). Les fiches de mesures ont déjà le leur (fiches.croquis.rattacherProjet).
 */
export async function rattacherPlancheAuProjet(id: string, projectId: string | null): Promise<{ ok: true; planche: { id: string; nom: string; leadId: string | null; clientId: string | null; ancienProjet: string | null } } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const el = await db.plancheMateriaux.findUnique({ where: { id }, select: { id: true, nom: true, projectId: true, clientId: true, leadId: true, lead: { select: { clientId: true } } } });
  if (!el) return { ok: false, error: "Planche introuvable." };
  if (projectId) {
    const p = await db.project.findUnique({ where: { id: projectId }, select: { clientId: true, leadId: true } });
    if (!p) return { ok: false, error: "Projet introuvable." };
    const clientEl = el.clientId ?? el.lead?.clientId ?? null;
    if (!((clientEl != null && clientEl === p.clientId) || (el.leadId != null && el.leadId === p.leadId))) return { ok: false, error: "Ce projet n'est pas celui du client de cette planche." };
  }
  await db.plancheMateriaux.update({ where: { id }, data: { projectId } });
  return { ok: true, planche: { id: el.id, nom: el.nom, leadId: el.leadId, clientId: el.clientId, ancienProjet: el.projectId } };
}
