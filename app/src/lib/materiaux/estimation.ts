/**
 * Planches de matériaux ↔ estimation (lot 3) — lecture SERVEUR partagée par l'éditeur (aperçu) et les actions
 * (application). Module sans "use server" : l'appelant a vérifié l'utilisateur.
 */
import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import type { Parametre } from "@/lib/estimate/types";
import { appliquerMateriaux, type ResultatApplication } from "./soumission";

/** Planches du dossier de l'estimation (son lead, son client, les leads de ce client), plus récentes d'abord. */
export async function planchesDuDossierEstimation(estimateId: string) {
  const db = (await prismaOrg()).db;
  const e = await db.estimate.findUniqueOrThrow({ where: { id: estimateId }, select: { leadId: true, clientId: true } });
  const clientId = e.clientId ?? (e.leadId ? (await db.lead.findUnique({ where: { id: e.leadId }, select: { clientId: true } }))?.clientId ?? null : null);
  const ou: Prisma.PlancheMateriauxWhereInput[] = [];
  if (e.leadId) ou.push({ leadId: e.leadId });
  if (clientId) ou.push({ clientId }, { lead: { clientId } });
  return ou.length ? db.plancheMateriaux.findMany({ where: { OR: ou }, orderBy: { updatedAt: "desc" } }) : [];
}

/** Ce que l'application des planches de l'estimation changerait (rien n'est écrit). */
export async function calculerApplication(estimateId: string): Promise<ResultatApplication> {
  const db = (await prismaOrg()).db;
  const e = await db.estimate.findUniqueOrThrow({ where: { id: estimateId }, include: { options: { include: { lignes: true } } } });
  const planches = (await planchesDuDossierEstimation(estimateId)).filter((p) => e.plancheIds.includes(p.id));
  if (!planches.length) return { maj: [], appliques: [], aRelier: [] };
  const codes = [...new Set(e.options.flatMap((o) => o.lignes.map((l) => l.assemblyCode)))];
  const [assemblages, materiaux] = await Promise.all([
    db.assembly.findMany({ where: { code: { in: codes } }, orderBy: { version: "desc" }, select: { code: true, version: true, nom: true, parametres: true } }),
    db.material.findMany({ select: { code: true, nom: true, categorie: true } }),
  ]);
  const assemblage = (code: string, version: number) => assemblages.find((a) => a.code === code && a.version === version) ?? assemblages.find((a) => a.code === code);
  const lignes = e.options.flatMap((o) => o.lignes.map((l) => ({ l, o })));
  return appliquerMateriaux({
    planches: e.plancheIds.flatMap((pid) => planches.filter((p) => p.id === pid)).map((p) => ({ id: p.id, nom: p.nom, piece: p.piece, style: p.style, elements: p.elements })),
    lignes: lignes.map(({ l, o }) => ({ id: l.id, assemblyCode: l.assemblyCode, nomAssemblage: assemblage(l.assemblyCode, l.assemblyVersion)?.nom ?? l.assemblyCode, mesures: (l.mesures as Record<string, number | string | boolean>) ?? {}, gammeOption: o.gamme })),
    parametres: Object.fromEntries(lignes.map(({ l }) => [l.assemblyCode, ((assemblage(l.assemblyCode, l.assemblyVersion)?.parametres as unknown as Parametre[]) ?? [])])),
    materiaux: Object.fromEntries(materiaux.map((m) => [m.code, { nom: m.nom, categorie: m.categorie }])),
  });
}
