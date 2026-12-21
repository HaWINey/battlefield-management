/**
 * Liste filtrée des permis (page /admin/permis ET export CSV : mêmes filtres, même tri).
 */
import type { PermisStatut, Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { SIGNAUX_PERMIS } from "@/lib/scrapers/permis-quebec";

export interface FiltresPermis { signal?: string; statut?: string; arrondissement?: string; jours?: string }
export const STATUTS_PERMIS: { cle: PermisStatut; libelle: string }[] = [
  { cle: "NOUVEAU", libelle: "Nouveau" },
  { cle: "A_VISITER", libelle: "À visiter / à écrire" },
  { cle: "CONTACTE", libelle: "Contacté" },
  { cle: "LEAD", libelle: "Prospect créé" },
  { cle: "IGNORE", libelle: "Ignoré" },
];

export function wherePermis(f: FiltresPermis): Prisma.PermisSignalWhereInput {
  const jours = Math.min(400, Math.max(1, Number(f.jours) || 90));
  const w: Prisma.PermisSignalWhereInput = { dateDelivrance: { gte: new Date(Date.now() - jours * 86400000) } };
  if (f.signal && SIGNAUX_PERMIS.some((s) => s.cle === f.signal)) w.signal = f.signal;
  if (f.statut && STATUTS_PERMIS.some((s) => s.cle === f.statut)) w.statut = f.statut as PermisStatut;
  else w.statut = { not: "IGNORE" };
  if (f.arrondissement) w.arrondissement = f.arrondissement;
  return w;
}

const rang = new Map(SIGNAUX_PERMIS.map((s) => [s.cle, s.score]));
/** Tri : pertinence du signal, puis le plus récent. */
export async function listerPermis(f: FiltresPermis, max = 1000) {
  const rows = await (await prismaOrg()).db.permisSignal.findMany({ where: wherePermis(f), orderBy: { dateDelivrance: "desc" }, take: max });
  return rows.sort((a, b) => (rang.get(b.signal) ?? 0) - (rang.get(a.signal) ?? 0) || +b.dateDelivrance - +a.dateDelivrance);
}
