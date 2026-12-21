import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";

/** Dossier racine où `api/ai/rendu/save` range les rendus (« Rendus IA › {lead ou client} »). */
export const DOSSIER_RENDUS = "Rendus IA";

/** Un document est un rendu IA s'il est rangé dans un sous-dossier de la racine « Rendus IA ». */
export const filtreRendu: Prisma.DocumentWhereInput = { folder: { parent: { nom: DOSSIER_RENDUS, parentId: null } } };

export interface RenduDossier {
  id: string;
  nom: string;
  createdAt: Date;
  leadId: string | null;
  clientId: string | null;
}

const CHAMPS = { id: true, nom: true, createdAt: true, leadId: true, clientId: true } as const;

/** Rendus d'un lead (plus récent d'abord). */
export async function rendusDuLead(leadId: string): Promise<RenduDossier[]> {
  return (await prismaOrg()).db.document.findMany({ where: { ...filtreRendu, leadId }, orderBy: { createdAt: "desc" }, select: CHAMPS });
}

/** Rendus d'un client : les siens + ceux de ses leads (une seule requête, donc sans doublon). */
export async function rendusDuClient(clientId: string): Promise<RenduDossier[]> {
  return (await prismaOrg()).db.document.findMany({
    where: { ...filtreRendu, OR: [{ clientId }, { lead: { clientId } }] },
    orderBy: { createdAt: "desc" },
    select: CHAMPS,
  });
}

/** Rendus du dossier d'une estimation (lead et/ou client). */
export async function rendusDuDossier(p: { leadId: string | null; clientId: string | null }): Promise<RenduDossier[]> {
  const ou: Prisma.DocumentWhereInput[] = [];
  if (p.leadId) ou.push({ leadId: p.leadId });
  if (p.clientId) ou.push({ clientId: p.clientId }, { lead: { clientId: p.clientId } });
  if (!ou.length) return [];
  return (await prismaOrg()).db.document.findMany({ where: { ...filtreRendu, OR: ou }, orderBy: { createdAt: "desc" }, select: CHAMPS });
}
