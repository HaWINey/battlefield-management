import { prisma, prismaPlateforme } from "@/lib/prisma";

/**
 * Données de la console (module 13 §3.1-3.2, T13.10) : VOLONTAIREMENT toutes les organisations (prismaPlateforme pour
 * le SQL brut sur des tables d'organisation : AppSetting, AuditLog, ScheduledJob ; tables de la plateforme sinon).
 */

const moisCourant = (maintenant: Date) => maintenant.toISOString().slice(0, 7);

/** Coût IA du mois par organisation (AppSetting « ia:cout:AAAA-MM »), en USD. */
export async function coutsIaParOrganisation(maintenant = new Date()): Promise<Map<string, number>> {
  const lignes = await prismaPlateforme.$queryRaw<{ organizationId: string; value: string }[]>`
    SELECT "organizationId", value FROM "AppSetting" WHERE key = ${`ia:cout:${moisCourant(maintenant)}`}`;
  return new Map(lignes.map((l) => [l.organizationId, Math.round((Number(l.value) || 0) * 100) / 100]));
}

/** Dernière activité (journal de l'entreprise) par organisation. */
export async function derniereActiviteParOrganisation(): Promise<Map<string, Date>> {
  const lignes = await prismaPlateforme.$queryRaw<{ organizationId: string; derniere: Date }[]>`
    SELECT "organizationId", max("createdAt") AS derniere FROM "AuditLog" GROUP BY 1`;
  return new Map(lignes.map((l) => [l.organizationId, new Date(l.derniere)]));
}

export async function tableauDeBord(maintenant = new Date()) {
  const il7j = new Date(maintenant.getTime() - 7 * 86_400_000);
  const il30j = new Date(maintenant.getTime() - 30 * 86_400_000);
  const il24h = new Date(maintenant.getTime() - 86_400_000);
  const [parStatut, actifs, couts, jobs, connexionsRefusees, inscriptions, orgs] = await Promise.all([
    prisma.organization.groupBy({ by: ["statut"], _count: { _all: true } }),
    prisma.$queryRaw<{ j7: number; j30: number }[]>`
      SELECT count(DISTINCT "userId") FILTER (WHERE "createdAt" > ${il7j})::int AS j7,
             count(DISTINCT "userId") FILTER (WHERE "createdAt" > ${il30j})::int AS j30
        FROM "LoginEvent" WHERE succes AND "userId" IS NOT NULL`,
    coutsIaParOrganisation(maintenant),
    prismaPlateforme.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "ScheduledJob" WHERE status = 'FAILED' AND "runAt" > ${il24h}`,
    prisma.loginEvent.count({ where: { succes: false, createdAt: { gt: il24h } } }),
    prisma.waitlistEntry.count({ where: { approuveeLe: null, refuseeLe: null } }),
    prisma.organization.findMany({ select: { id: true, nom: true } }),
  ]);
  const statuts = { ESSAI: 0, ACTIVE: 0, SUSPENDUE: 0, FERMEE: 0 } as Record<string, number>;
  for (const s of parStatut) statuts[s.statut] = s._count._all;
  const nomDe = new Map(orgs.map((o) => [o.id, o.nom]));
  const coutsIa = [...couts.entries()].map(([id, usd]) => ({ id, nom: nomDe.get(id) ?? id, usd })).sort((a, b) => b.usd - a.usd);
  return {
    statuts,
    totalEntreprises: orgs.length,
    actifs7j: actifs[0]?.j7 ?? 0,
    actifs30j: actifs[0]?.j30 ?? 0,
    coutsIa,
    coutIaTotal: Math.round(coutsIa.reduce((s, c) => s + c.usd, 0) * 100) / 100,
    jobsEchoues24h: jobs[0]?.n ?? 0,
    connexionsRefusees24h: connexionsRefusees,
    inscriptionsEnAttente: inscriptions,
  };
}

export type TriEntreprises = "nom" | "creation" | "cout" | "activite" | "utilisateurs";

export async function listeEntreprises(opts: { q?: string; tri?: string; statut?: string } = {}, maintenant = new Date()) {
  const q = opts.q?.trim();
  const statut = ["ESSAI", "ACTIVE", "SUSPENDUE", "FERMEE"].includes(opts.statut ?? "") ? (opts.statut as "ESSAI") : undefined;
  const [orgs, couts, activite] = await Promise.all([
    prisma.organization.findMany({
      where: { ...(q ? { nom: { contains: q, mode: "insensitive" as const } } : {}), ...(statut ? { statut } : {}) },
      select: { id: true, nom: true, statut: true, estOperateur: true, finEssaiLe: true, createdAt: true, _count: { select: { memberships: { where: { actif: true } } } } },
    }),
    coutsIaParOrganisation(maintenant),
    derniereActiviteParOrganisation(),
  ]);
  const lignes = orgs.map((o) => ({
    id: o.id,
    nom: o.nom,
    statut: o.statut,
    estOperateur: o.estOperateur,
    finEssaiLe: o.finEssaiLe,
    createdAt: o.createdAt,
    utilisateurs: o._count.memberships,
    coutIaMois: couts.get(o.id) ?? 0,
    derniereActivite: activite.get(o.id) ?? null,
  }));
  const tri = (opts.tri ?? "nom") as TriEntreprises;
  const t = (d: Date | null) => d?.getTime() ?? 0;
  lignes.sort((a, b) => {
    if (tri === "creation") return t(b.createdAt) - t(a.createdAt);
    if (tri === "cout") return b.coutIaMois - a.coutIaMois;
    if (tri === "activite") return t(b.derniereActivite) - t(a.derniereActivite);
    if (tri === "utilisateurs") return b.utilisateurs - a.utilisateurs;
    return a.nom.localeCompare(b.nom, "fr");
  });
  return lignes;
}

/** Utilisateurs d'une entreprise (onglet Utilisateurs) : rôle, Membership, dernière connexion, 2FA. */
export async function utilisateursEntreprise(organizationId: string) {
  const membres = await prisma.membership.findMany({
    where: { organizationId },
    orderBy: { createdAt: "asc" },
    select: {
      role: true, actif: true, createdAt: true,
      user: { select: { id: true, name: true, email: true, active: true, platformRole: true, deuxFacteurs: { select: { actifDepuis: true } } } },
    },
  });
  const ids = membres.map((m) => m.user.id);
  const dernieres = ids.length
    ? await prisma.loginEvent.groupBy({ by: ["userId"], where: { userId: { in: ids }, succes: true }, _max: { createdAt: true } })
    : [];
  const derniere = new Map(dernieres.map((d) => [d.userId, d._max.createdAt]));
  return membres.map((m) => ({
    id: m.user.id,
    nom: m.user.name,
    courriel: m.user.email,
    role: m.role,
    membreActif: m.actif,
    compteActif: m.user.active,
    plateforme: m.user.platformRole,
    deuxFacteurs: m.user.deuxFacteurs?.actifDepuis ?? null,
    derniereConnexion: derniere.get(m.user.id) ?? null,
  }));
}

/** Santé : dernières sauvegardes de démarrage (volume /sauvegardes de l'entrypoint) et espace disque. */
export async function etatSauvegardes(dossier = "/sauvegardes"): Promise<{ disponible: boolean; fichiers: { nom: string; taille: number; date: Date }[]; libreGo: number | null }> {
  try {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const noms = (await fs.readdir(dossier)).filter((n) => !n.startsWith("."));
    const fichiers = await Promise.all(noms.map(async (nom) => {
      const s = await fs.stat(path.join(dossier, nom));
      return { nom, taille: s.size, date: s.mtime };
    }));
    let libreGo: number | null = null;
    try {
      const st = await fs.statfs(dossier);
      libreGo = Math.round((st.bavail * st.bsize) / 1e9 * 10) / 10;
    } catch {
      libreGo = null;
    }
    return { disponible: true, fichiers: fichiers.sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, 5), libreGo };
  } catch {
    return { disponible: false, fichiers: [], libreGo: null };
  }
}

/** Jobs en échec récents (toutes les organisations). */
export async function jobsEnEchec(limite = 20) {
  return prismaPlateforme.$queryRaw<{ id: string; type: string; organizationId: string; runAt: Date; erreur: string | null }[]>`
    SELECT id, type, "organizationId", "runAt", payload->>'_erreur' AS erreur FROM "ScheduledJob" WHERE status = 'FAILED' ORDER BY "runAt" DESC LIMIT ${limite}`;
}
