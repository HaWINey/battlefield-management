"use server";

/**
 * Rendus IA pilotables (lot 2 multi-soumissions) : lancer un rendu depuis une photo DÉJÀ au dossier (par son id), le
 * retoucher, l'enregistrer, le rattacher à une planche, le renommer, réordonner ceux d'une planche, le retirer, et
 * choisir le « rendu final » d'une estimation ou d'un projet. Logique dans lib/rendus/ (partagée avec les routes
 * /api/ai/rendu* de l'écran) : mêmes quotas, même budget, même suivi du coût IA.
 * Fonction du forfait : « rendus.* » = ia_visualiseur (lib/acces/fonctions.ts).
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { enregistrerRendu, imageDuDocument, lancerRendu, retoucherDocument, retoucherRendu } from "@/lib/rendus/ia";
import { choisirRenduFinal, oublierRendu, type CibleFinal } from "@/lib/rendus/final";
import { filtreRendu, rendusDuDossier } from "@/lib/rendus/lister";
import { nomRenomme, reordonner } from "@/lib/rendus/regles";
import { nomDepuisUrl } from "@/lib/rendu-fichiers";
import { deleteDocument } from "@/lib/actions/documents";
import type { ReponseRendu } from "@/lib/rendu-execution";

const ROLES = ["ADMIN", "OFFICE"] as const;

type ResultatRendu = { ok: true; rendu: string; profondeur: number; modele: string; coutUsd: number; depenseMois: number; budgetMensuelUsd: number } | { ok: false; error: string };

const resume = (r: ReponseRendu): ResultatRendu => ({
  ok: true,
  rendu: nomDepuisUrl(r.output) ?? r.output,
  profondeur: r.profondeur,
  modele: r.modele.cle,
  coutUsd: r.coutUsd,
  depenseMois: r.depenseMois,
  budgetMensuelUsd: r.budgetMensuelUsd,
});

/** Rendu IA depuis une photo (Document) déjà au dossier ; le rendu reste TEMPORAIRE (7 jours) tant qu'il n'est pas enregistré. */
export const lancerRenduPhoto = action({ nom: "rendus.lancer", roles: [...ROLES] }, () => async (user, e: { photoId: string; prompt?: string; tache?: string; qualite?: string }): Promise<ResultatRendu> => {
  const img = await imageDuDocument(String(e?.photoId ?? ""));
  if (!img) return { ok: false, error: "Photo introuvable (ou ce document n'est pas une image)." };
  const r = await lancerRendu(user, { photo: img.octets, prompt: String(e.prompt ?? ""), tache: e.tache, qualite: e.qualite });
  if (!r.ok) return { ok: false, error: r.error };
  if (!("output" in r.reponse)) return { ok: false, error: "Rendu lancé chez un fournisseur asynchrone : suivre l'avancement dans l'écran Rendus." };
  return resume(r.reponse);
});

/**
 * Retouche (consigne en texte) d'un rendu temporaire (`rendu` = nom ou URL /api/ai/rendu/fichier/…) ou d'un rendu
 * déjà enregistré (`documentId`). Crée une NOUVELLE version temporaire ; rien n'est écrasé.
 */
export const retoucherRenduIa = action({ nom: "rendus.retoucher", roles: [...ROLES] }, () => async (user, e: { rendu?: string; documentId?: string; consigne: string }): Promise<ResultatRendu> => {
  const consigne = String(e?.consigne ?? "");
  const r = e?.documentId ? await retoucherDocument(user, { documentId: String(e.documentId), changement: consigne }) : await retoucherRendu(user, { base: String(e?.rendu ?? ""), changement: consigne });
  return r.ok ? resume(r.reponse) : { ok: false, error: r.error };
});

/** Enregistre un rendu temporaire dans le dossier d'UN lead, client ou projet (« Rendus IA › … »), planche facultative. */
export const enregistrerRenduIa = action({ nom: "rendus.enregistrer", roles: [...ROLES] }, () => async (user, e: { rendu: string; leadId?: string; clientId?: string; projectId?: string; piece?: string; plancheId?: string }): Promise<{ ok: boolean; error?: string; id?: string; folder?: string }> => {
  const r = await enregistrerRendu(user, { url: String(e?.rendu ?? ""), leadId: e?.leadId, clientId: e?.clientId, projectId: e?.projectId, piece: e?.piece, plancheId: e?.plancheId });
  if (!r.ok) return { ok: false, error: r.error };
  if (e.leadId) revalidatePath(`/leads/${e.leadId}`);
  if (e.clientId) revalidatePath(`/clients/${e.clientId}`);
  if (e.projectId) revalidatePath(`/projets/${e.projectId}`);
  return r;
});

/** Rendu IA (Document du dossier « Rendus IA ») de l'organisation, sinon null. */
async function renduDuDossier(documentId: string) {
  return (await prismaOrg()).db.document.findFirst({ where: { ...filtreRendu, id: documentId }, select: { id: true, nom: true, leadId: true, clientId: true, projectId: true } });
}

/** Rattache un rendu enregistré à une planche de matériaux du même dossier (ajouté à la fin, une seule fois). */
export const rattacherRenduPlanche = action({ nom: "rendus.rattacherPlanche", roles: [...ROLES] }, () => async (_u, documentId: string, plancheId: string): Promise<{ ok: boolean; error?: string; renduIds?: string[] }> => {
  const db = (await prismaOrg()).db;
  const pl = await db.plancheMateriaux.findUnique({ where: { id: plancheId }, select: { id: true, leadId: true, clientId: true, renduIds: true, lead: { select: { clientId: true } } } });
  if (!pl) return { ok: false, error: "Planche introuvable." };
  const permis = await rendusDuDossier({ leadId: pl.leadId, clientId: pl.clientId ?? pl.lead?.clientId ?? null });
  if (!permis.some((r) => r.id === documentId)) return { ok: false, error: "Ce rendu n'est pas dans le dossier de la planche." };
  const renduIds = pl.renduIds.includes(documentId) ? pl.renduIds : [...pl.renduIds, documentId];
  await db.plancheMateriaux.update({ where: { id: pl.id }, data: { renduIds } });
  revalidatePath(`/fiches/planche/${pl.id}`);
  return { ok: true, renduIds };
});

/** Renomme un rendu (l'extension est gardée ; la légende du PDF vient de ce nom). */
export const renommerRendu = action({ nom: "rendus.renommer", roles: [...ROLES] }, () => async (_u, documentId: string, nom: string): Promise<{ ok: boolean; error?: string; nom?: string }> => {
  const d = await renduDuDossier(documentId);
  if (!d) return { ok: false, error: "Rendu introuvable." };
  const nouveau = nomRenomme(d.nom, String(nom ?? ""));
  if (!nouveau) return { ok: false, error: "Nom vide." };
  await (await prismaOrg()).db.document.update({ where: { id: d.id }, data: { nom: nouveau } });
  if (d.leadId) revalidatePath(`/leads/${d.leadId}`);
  if (d.clientId) revalidatePath(`/clients/${d.clientId}`);
  return { ok: true, nom: nouveau };
});

/** Réordonne les rendus d'une planche (ids déjà sur la planche ; les absents gardent leur ordre, à la fin). */
export const reordonnerRendusPlanche = action({ nom: "rendus.reordonnerPlanche", roles: [...ROLES] }, () => async (_u, plancheId: string, ids: string[]): Promise<{ ok: boolean; error?: string; renduIds?: string[] }> => {
  const db = (await prismaOrg()).db;
  const pl = await db.plancheMateriaux.findUnique({ where: { id: plancheId }, select: { id: true, renduIds: true } });
  if (!pl) return { ok: false, error: "Planche introuvable." };
  const renduIds = reordonner(pl.renduIds, Array.isArray(ids) ? ids.map(String) : []);
  if (!renduIds) return { ok: false, error: "Ordre refusé : seulement des rendus déjà sur la planche." };
  await db.plancheMateriaux.update({ where: { id: pl.id }, data: { renduIds } });
  revalidatePath(`/fiches/planche/${pl.id}`);
  return { ok: true, renduIds };
});

/** Supprime DÉFINITIVEMENT un rendu enregistré : retiré des planches, des soumissions à venir et des rendus finaux, puis le fichier. */
export const retirerRendu = action({ nom: "rendus.retirer", roles: [...ROLES] }, () => async (user, documentId: string): Promise<{ ok: boolean; error?: string }> => {
  const d = await renduDuDossier(documentId);
  if (!d) return { ok: false, error: "Rendu introuvable (seuls les rendus IA du dossier « Rendus IA » se retirent ici)." };
  await oublierRendu(d.id);
  const r = await deleteDocument(d.id);
  if (!r.ok) return r;
  // Jamais Rendu IA — en préfixe : ce préfixe compte les rendus PAYÉS (lib/rendu-budget.ts).
  await recordAudit({ entityType: d.leadId ? "LEAD" : "CLIENT", entityId: d.leadId ?? d.clientId ?? d.id, action: "DELETE", user, summary: `Suppression du rendu IA « ${d.nom} »` });
  if (d.leadId) revalidatePath(`/leads/${d.leadId}`);
  return { ok: true };
});

/** Choisit (documentId) ou enlève (null) le « rendu final » d'une estimation ou d'un projet. */
export const choisirRenduFinalAction = action({ nom: "rendus.choisirFinal", roles: [...ROLES] }, () => async (user, cible: CibleFinal, documentId: string | null): Promise<{ ok: boolean; error?: string; renduFinalId?: string | null; note?: string }> => {
  const r = await choisirRenduFinal(cible, documentId || null);
  if (!r.ok) return r;
  const id = "estimationId" in cible ? cible.estimationId : cible.projectId;
  await recordAudit({ entityType: "estimationId" in cible ? "QUOTE" : "PROJECT", entityId: id, action: "UPDATE", user, summary: documentId ? "Rendu final choisi" : "Rendu final retiré" });
  revalidatePath("estimationId" in cible ? `/estimations/${id}` : `/projets/${id}`);
  return r;
});
