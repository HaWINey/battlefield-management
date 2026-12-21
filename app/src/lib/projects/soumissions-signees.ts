/**
 * Soumissions SIGNÉES (status ACCEPTE) d'un projet : depuis le 2026-12-01 un projet peut en compter plusieurs (2e
 * soumission ajoutée au plan, lib/projects/ajout-soumission.ts). Le revenu, les versements, ce que le client a payé et
 * les virements attendus les comptent TOUTES (somme) par cette lecture commune, au lieu de la seule plus récente.
 *
 * Ordre : la soumission du plan de démarrage (ProjectStart.quoteId) d'abord — son dépôt est celui du démarrage —, puis
 * les autres par date de signature croissante. Montants : Decimal → Number, sommes faites en cents (aucune dérive).
 */
import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

export interface SoumissionSignee {
  id: string;
  projectId: string;
  numero: string;
  /** HT (options retenues seulement, rabais de signature déduit). */
  sousTotal: number;
  tps: number;
  tvq: number;
  /** TTC. */
  total: number;
  aiDraft: unknown;
  signedAt: Date | null;
  createdAt: Date;
  signedName: string | null;
  typeSoumission: string | null;
}

const cents = (n: number) => Math.round(n * 100);

/** Somme exacte au cent (montants déjà au cent). PURE. */
export function sommeAuCent(montants: number[]): number {
  return montants.reduce((s, m) => s + cents(m), 0) / 100;
}

/** Ordre de référence : la soumission du plan d'abord, puis par signature (sinon création) croissante. PURE. */
export function ordonnerSignees<T extends { id: string; signedAt: Date | null; createdAt: Date | null }>(l: T[], quoteIdDuPlan?: string | null): T[] {
  const t = (q: T) => (q.signedAt ?? q.createdAt)?.getTime() ?? 0;
  return [...l].sort((a, b) => (a.id === quoteIdDuPlan ? -1 : b.id === quoteIdDuPlan ? 1 : t(a) - t(b) || a.id.localeCompare(b.id)));
}

export interface TotauxSignes {
  nombre: number;
  sousTotal: number;
  tps: number;
  tvq: number;
  total: number;
  /** « SOU-2026-0100 » ou « SOU-2026-0100 + SOU-2026-0120 » ; null si aucune. */
  numeros: string | null;
}

/** Totaux de plusieurs soumissions signées (somme). PURE. */
export function totauxSignes(l: { numero: string; sousTotal: number; tps?: number; tvq?: number; total?: number }[]): TotauxSignes {
  return {
    nombre: l.length,
    sousTotal: sommeAuCent(l.map((q) => q.sousTotal)),
    tps: sommeAuCent(l.map((q) => q.tps ?? 0)),
    tvq: sommeAuCent(l.map((q) => q.tvq ?? 0)),
    total: sommeAuCent(l.map((q) => q.total ?? 0)),
    numeros: l.length ? l.map((q) => q.numero).join(" + ") : null,
  };
}

const SELECT = { id: true, projectId: true, numero: true, sousTotal: true, tps: true, tvq: true, total: true, aiDraft: true, signedAt: true, createdAt: true, signedName: true, typeSoumission: true } as const;

/** Soumissions signées de plusieurs projets (deux lectures), dans l'ordre de référence. */
export async function soumissionsSigneesParProjet(db: Db, projectIds: string[]): Promise<Map<string, SoumissionSignee[]>> {
  const out = new Map<string, SoumissionSignee[]>();
  if (!projectIds.length) return out;
  const [starts, quotes] = await Promise.all([
    db.projectStart.findMany({ where: { projectId: { in: projectIds } }, select: { projectId: true, quoteId: true } }),
    db.quote.findMany({ where: { projectId: { in: projectIds }, status: "ACCEPTE" }, select: SELECT }),
  ]);
  const duPlan = new Map(starts.map((s) => [s.projectId, s.quoteId]));
  for (const pid of projectIds) {
    const l: SoumissionSignee[] = quotes
      .filter((q) => q.projectId === pid)
      .map((q) => ({ ...q, projectId: pid, sousTotal: Number(q.sousTotal), tps: Number(q.tps), tvq: Number(q.tvq), total: Number(q.total) }));
    out.set(pid, ordonnerSignees(l, duPlan.get(pid)));
  }
  return out;
}

export async function soumissionsSigneesProjet(db: Db, projectId: string): Promise<SoumissionSignee[]> {
  return (await soumissionsSigneesParProjet(db, [projectId])).get(projectId) ?? [];
}
