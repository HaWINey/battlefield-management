/**
 * Compteur d'appels d'IA d'analyse (scans de reçus, de leads, analyse de photos d'une fiche) — garde-fou
 * contre un BOGUE qui tournerait en boucle, pas contre l'usage normal : plafond généreux, par
 * utilisateur et par jour (jour du Québec, remis à zéro à minuit heure de l'Est).
 *
 * Rangé dans l'AuditLog (comme les rendus IA, lib/rendu-budget.ts) : une entrée « Appel IA — … »
 * par appel, entityType USER. Aucune table, aucune migration ; le décompte se lit dans
 * Administration › Journal. L'appel est compté AVANT d'être fait : un appel qui échoue compte
 * aussi (c'est précisément ce qui arrête une boucle d'échecs).
 * Deux appels simultanés peuvent dépasser le plafond d'une unité ou deux : accepté.
 *
 * Les rendus IA gardent leur propre budget (lib/rendu-budget.ts) et ne sont pas comptés ici.
 */

import { prismaOrg } from "@/lib/organisation/db";

export const PREFIXE_APPEL_IA = "Appel IA —";
export const PLAFOND_APPELS_IA_PAR_JOUR = 150;

export const OUTILS_IA = {
  scan_depense: "scan de facture ou reçu",
  scan_lead: "scan de lead",
  analyse_fiche: "analyse de photos pour une fiche",
} as const;
export type OutilIa = keyof typeof OUTILS_IA;

/** Minuit (heure du Québec) du jour de `maintenant`, en instant UTC. */
export function debutJourQuebec(maintenant = new Date()): Date {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(maintenant)
      .map((x) => [x.type, x.value]),
  );
  const minuitUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day));
  // Décalage du fuseau à cette date (4 h l'été, 5 h l'hiver).
  const vu = (tz: string) => new Date(new Date(minuitUtc).toLocaleString("en-US", { timeZone: tz })).getTime();
  return new Date(minuitUtc + (vu("UTC") - vu("America/Toronto")));
}

export const messagePlafondAtteint = () =>
  `Limite quotidienne atteinte : ${PLAFOND_APPELS_IA_PAR_JOUR} analyses IA par utilisateur et par jour. ` +
  "Le compteur repart à minuit. Si ce n'est pas normal, prévenez l'admin : un envoi tourne peut-être en boucle.";

const filtreJour = (userId: string, maintenant: Date) => ({
  entityType: "USER" as const,
  userId,
  summary: { startsWith: PREFIXE_APPEL_IA },
  createdAt: { gte: debutJourQuebec(maintenant) },
});

/**
 * À appeler JUSTE AVANT l'appel au modèle. Plafond atteint → { ok: false, message } (rien n'est
 * compté) ; sinon l'appel est journalisé et compté → { ok: true }.
 */
export async function reserverAppelIa(
  user: { id: string; name?: string | null; email?: string | null },
  outil: OutilIa,
  maintenant = new Date(),
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { db, orgId } = await prismaOrg();
  const deja = await db.auditLog.count({ where: filtreJour(user.id, maintenant) });
  if (deja >= PLAFOND_APPELS_IA_PAR_JOUR) return { ok: false, message: messagePlafondAtteint() };
  await db.auditLog.create({
    data: {
      organizationId: orgId,
      entityType: "USER",
      entityId: user.id,
      action: "CREATE",
      userId: user.id,
      userName: user.name ?? user.email ?? "—",
      summary: `${PREFIXE_APPEL_IA} ${OUTILS_IA[outil]}`,
      changes: { outil },
    },
  });
  return { ok: true };
}

/** Décompte du jour, par utilisateur (pour l'affichage dans Administration › Journal). */
export async function appelsIaDuJour(maintenant = new Date()): Promise<{ userName: string; appels: number }[]> {
  const lignes = await (await prismaOrg()).db.auditLog.groupBy({
    by: ["userId", "userName"],
    where: { entityType: "USER", summary: { startsWith: PREFIXE_APPEL_IA }, createdAt: { gte: debutJourQuebec(maintenant) } },
    _count: { _all: true },
  });
  return lignes
    .map((l) => ({ userName: l.userName, appels: l._count._all }))
    .sort((a, b) => b.appels - a.appels);
}
