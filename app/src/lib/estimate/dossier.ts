import { prismaOrg } from "@/lib/organisation/db";
import type { ResultatEstimation } from "@/lib/estimate/types";

export const STATUT_ESTIMATION: Record<string, string> = { BROUILLON: "Brouillon", CALCULE: "Calculée", VERROUILLE: "Envoyée (verrouillée)" };
export const TYPE_ESTIMATION: Record<string, string> = { EXTERIEUR: "Extérieur", RENOVATION_INTERIEURE: "Rénovation intérieure" };

/** Prix avant taxes affiché d'une estimation calculée (forfait sinon somme des options), null si pas calculée. */
export function prixEstimation(resultat: unknown): number | null {
  const r = resultat as ResultatEstimation | null;
  if (!r) return null;
  return r.forfait?.prixForfait ?? r.options.reduce((s, o) => s + o.prix.avantTaxes, 0);
}

export interface EstimationDossier {
  id: string;
  titre: string;
  statut: string;
  typeSoumission: string;
  version: number;
  prix: number | null;
  updatedAt: Date;
  quoteId: string | null;
  leadId: string | null;
}

/**
 * Estimations d'un dossier (plus récente d'abord) : celles du lead, ou pour un client les siennes + celles de ses leads.
 * `Estimate` n'a pas de relation Prisma vers Lead/Client : on passe par les identifiants.
 */
export async function estimationsDuDossier(p: { leadId?: string; clientId?: string }): Promise<EstimationDossier[]> {
  const db = (await prismaOrg()).db;
  const leadIds = p.leadId ? [p.leadId] : p.clientId ? (await db.lead.findMany({ where: { clientId: p.clientId }, select: { id: true } })).map((l) => l.id) : [];
  const ou = [...(p.clientId ? [{ clientId: p.clientId }] : []), ...(leadIds.length ? [{ leadId: { in: leadIds } }] : [])];
  if (!ou.length) return [];
  const lignes = await db.estimate.findMany({
    where: { OR: ou },
    orderBy: { updatedAt: "desc" },
    take: 50,
    select: { id: true, titre: true, statut: true, typeSoumission: true, version: true, resultat: true, updatedAt: true, quoteId: true, leadId: true },
  });
  return lignes.map(({ resultat, ...e }) => ({ ...e, prix: prixEstimation(resultat) }));
}
