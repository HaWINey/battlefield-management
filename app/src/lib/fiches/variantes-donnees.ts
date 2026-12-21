/**
 * Variantes — lecture en base (SERVEUR seulement). Voir lib/fiches/variantes.ts
 * pour le principe (les mesures appartiennent à la pièce).
 */

import { prismaOrg } from "@/lib/organisation/db";
import { elementDepuisLigne } from "./donnees";
import type { VarianteSaisie } from "./variantes";

export async function chargerVariantes(ficheId: string): Promise<VarianteSaisie[]> {
  const vs = await (await prismaOrg()).db.variantePiece.findMany({
    where: { ficheId },
    orderBy: { ordre: "asc" },
    include: {
      mursRetires: { select: { murId: true } },
      elementsRetires: { select: { elementId: true } },
      elements: { orderBy: { id: "asc" } },
    },
  });
  const murs = new Set((await (await prismaOrg()).db.murPiece.findMany({ where: { ficheId }, select: { id: true } })).map((m) => m.id));
  return vs.map((v) => ({
    id: v.id,
    nom: v.nom,
    ordre: v.ordre,
    partirDeZero: v.partirDeZero,
    finiArmoires: v.finiArmoires,
    finiComptoir: v.finiComptoir,
    finiPlancher: v.finiPlancher,
    notes: v.notes,
    mursRetires: v.mursRetires.map((m) => m.murId),
    elementsRetires: v.elementsRetires.map((e) => e.elementId),
    elements: v.elements.map((e) => elementDepuisLigne(e, murs)),
  }));
}
