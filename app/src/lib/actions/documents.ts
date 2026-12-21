"use server";

import { action } from "@/server/action";
import { revalidatePath } from "next/cache";
import { prismaOrg } from "@/lib/organisation/db";
import { effacerFichiersOrphelins } from "@/lib/fichiers/effacement";

export const deleteDocument = action({ nom: "documents.deleteDocument", roles: "connecte" }, () => async (user, id: string): Promise<{ ok: boolean; error?: string }> => {
  const { db } = await prismaOrg();
  const doc = await db.document.findUnique({ where: { id } });
  if (!doc) return { ok: false, error: "Introuvable" };
  // Bureau, ou la personne qui l'a ajouté (un compte terrain ne supprime pas les fichiers des autres).
  const bureau = user.role === "SUPERADMIN" || user.role === "ADMIN" || user.role === "OFFICE";
  if (!bureau && doc.uploadedById !== user.id) return { ok: false, error: "Non autorisé" };
  await db.document.delete({ where: { id } });
  // Fichier, miniatures et version affichable — sauf si le fichier sert encore (ex. PDF d'un devis).
  await effacerFichiersOrphelins([{ docId: doc.id, nomInterne: doc.cheminFichier }]);
  if (doc.clientId) revalidatePath(`/clients/${doc.clientId}`);
  if (doc.projectId) revalidatePath(`/projets/${doc.projectId}`);
  revalidatePath("/documents");
  return { ok: true };
});

/**
 * Note de l'équipe sur une photo ou un fichier (« fissure à surveiller », « tuyau derrière ce mur »). Vide = retirée.
 * Bureau, chargé de projet, ou la personne qui a ajouté le fichier. Interne : jamais montrée au client.
 */
export const noterDocument = action({ nom: "documents.noter", roles: "connecte" }, () => async (user, id: string, note: string): Promise<{ ok: boolean; error?: string }> => {
  const { db } = await prismaOrg();
  const doc = await db.document.findUnique({ where: { id }, select: { id: true, uploadedById: true, clientId: true, projectId: true, leadId: true } });
  if (!doc) return { ok: false, error: "Introuvable" };
  const bureau = user.role === "SUPERADMIN" || user.role === "ADMIN" || user.role === "OFFICE";
  if (!bureau && doc.uploadedById !== user.id) {
    // Terrain / chargé de projet : seulement sur un projet qu'il voit.
    const { projetVisible } = await import("@/lib/securite/acces-projet");
    if (!doc.projectId || !(await projetVisible(user, doc.projectId))) return { ok: false, error: "Non autorisé" };
  }
  const texte = typeof note === "string" ? note.trim().slice(0, 1000) : "";
  await db.document.update({ where: { id }, data: { note: texte || null } });
  if (doc.clientId) revalidatePath(`/clients/${doc.clientId}`);
  if (doc.projectId) revalidatePath(`/projets/${doc.projectId}`);
  if (doc.leadId) revalidatePath(`/leads/${doc.leadId}`);
  return { ok: true };
});
