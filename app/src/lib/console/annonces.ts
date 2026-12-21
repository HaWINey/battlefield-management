import { prisma } from "@/lib/prisma";

/**
 * Annonces de la plateforme (module 13 §3.6) : bandeau dans l'app pour toutes les entreprises (orgCibleId null) ou une
 * seule. Table de la plateforme (pas de colonne organizationId) : lecture filtrée ici par l'organisation ACTIVE.
 */
export interface AnnonceAffichee {
  id: string;
  message: string;
  niveau: "INFO" | "ATTENTION";
}

/** Filtre Prisma des annonces visibles dans une organisation à un instant. Pur (testé). */
export function filtreAnnoncesActives(organizationId: string, maintenant: Date) {
  return {
    active: true,
    debutLe: { lte: maintenant },
    AND: [{ OR: [{ finLe: null }, { finLe: { gt: maintenant } }] }, { OR: [{ orgCibleId: null }, { orgCibleId: organizationId }] }],
  };
}

export async function annoncesActives(organizationId: string, maintenant = new Date()): Promise<AnnonceAffichee[]> {
  return prisma.annonce.findMany({
    where: filtreAnnoncesActives(organizationId, maintenant),
    orderBy: { debutLe: "desc" },
    take: 3,
    select: { id: true, message: true, niveau: true },
  });
}
