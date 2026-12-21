import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { criteresRendu, normaliserElements, pieceRendu } from "./elements";

/** Planches d'un lead, ou d'un client (les siennes + celles de ses leads, sans doublon). */
export function filtrePlanches(c: { leadId?: string; clientId?: string }): Prisma.PlancheMateriauxWhereInput {
  return c.leadId ? { leadId: c.leadId } : { OR: [{ clientId: c.clientId }, { lead: { clientId: c.clientId } }] };
}

export async function planchesDuDossier(c: { leadId?: string; clientId?: string }) {
  return (await prismaOrg()).db.plancheMateriaux.findMany({
    where: filtrePlanches(c),
    orderBy: { updatedAt: "desc" },
    select: { id: true, nom: true, piece: true, style: true, gamme: true, elements: true, avisStatut: true, renduIds: true, updatedAt: true, leadId: true, clientId: true, projectId: true },
  });
}

export async function nombrePlanches(c: { leadId?: string; clientId?: string }) {
  return (await prismaOrg()).db.plancheMateriaux.count({ where: filtrePlanches(c) });
}

/** Planches proposées sur la page de rendu IA (style et critères déjà prêts). */
export async function planchesPourRendu(c: { leadId?: string; clientId?: string }) {
  const rows = await (await prismaOrg()).db.plancheMateriaux.findMany({ where: filtrePlanches(c), orderBy: { updatedAt: "desc" }, select: { id: true, nom: true, piece: true, style: true, elements: true } });
  return rows.map((p) => ({ id: p.id, nom: p.nom, piece: pieceRendu(p.piece), style: p.style ?? "", criteres: criteresRendu(p.piece, normaliserElements(p.piece, p.elements)) }));
}
