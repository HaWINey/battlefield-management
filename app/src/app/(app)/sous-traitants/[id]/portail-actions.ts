"use server";

import { revalidatePath } from "next/cache";
import { action, type ResultatAction } from "@/server/action";
import * as portailOperatrice from "@/lib/portail/operatrice";

/** Compte du portail et conformité d'un sous-traitant — réservé ADMIN (+ SUPERADMIN). */
const ROLES = ["ADMIN"] as const;

const date = (v: string): Date | null => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00Z`) : null);
const TYPES = new Set(["RBQ", "CNESST", "ASSURANCE"]);

export const creerComptePortail = action({ nom: "portail.compte.creer", roles: [...ROLES] }, () => async (
  user,
  sousTraitantId: string,
  nom: string,
  courriel: string,
): Promise<ResultatAction & { lien?: string }> => {
  const r = await portailOperatrice.creerCompte(user, { sousTraitantId, nom: String(nom ?? ""), courriel: String(courriel ?? "") });
  revalidatePath(`/sous-traitants/${sousTraitantId}`);
  return r.ok ? { ok: true, lien: r.lien } : { ok: false, error: r.error };
});

export const nouveauLienPortail = action({ nom: "portail.compte.lien", roles: [...ROLES] }, () => async (
  user,
  sousTraitantId: string,
  userId: string,
  envoyer: boolean = false,
): Promise<ResultatAction & { lien?: string; envoye?: boolean }> => {
  const r = await portailOperatrice.nouveauLien(user, userId, envoyer === true);
  revalidatePath(`/sous-traitants/${sousTraitantId}`);
  return r.ok ? { ok: true, lien: r.lien, envoye: r.envoye } : { ok: false, error: r.error };
});

export const activerComptePortail = action({ nom: "portail.compte.activer", roles: [...ROLES] }, () => async (
  user,
  sousTraitantId: string,
  userId: string,
  actif: boolean = true,
): Promise<ResultatAction> => {
  const r = await portailOperatrice.activerOuDesactiver(user, userId, actif === true);
  revalidatePath(`/sous-traitants/${sousTraitantId}`);
  return r;
});

export const ajouterPieceConformite = action({ nom: "portail.conformite.ajouter", roles: [...ROLES] }, () => async (
  user,
  sousTraitantId: string,
  type: string,
  numero: string,
  assureur: string,
  expireLe: string,
): Promise<ResultatAction> => {
  const d = date(expireLe);
  if (!TYPES.has(type)) return { ok: false, error: "Type de pièce invalide." };
  if (!d) return { ok: false, error: "La date d'échéance est requise." };
  await portailOperatrice.ajouterPiece(user, { sousTraitantId, type: type as "RBQ" | "CNESST" | "ASSURANCE", numero, assureur, expireLe: d });
  revalidatePath(`/sous-traitants/${sousTraitantId}`);
  return { ok: true };
});

export const validerPieceConformite = action({ nom: "portail.conformite.valider", roles: [...ROLES] }, () => async (
  user,
  id: string,
  expireLe: string,
  numero: string,
): Promise<ResultatAction> => {
  const d = date(expireLe);
  if (!d) return { ok: false, error: "Saisissez vous-même la date d'échéance lue sur la pièce." };
  const r = await portailOperatrice.validerPiece(user, id, d, numero);
  if (r.sousTraitantId) revalidatePath(`/sous-traitants/${r.sousTraitantId}`);
  return { ok: r.ok, error: r.error };
});

export const refuserPieceConformite = action({ nom: "portail.conformite.refuser", roles: [...ROLES] }, () => async (user, id: string, motif: string): Promise<ResultatAction> => {
  const r = await portailOperatrice.refuserPiece(user, id, typeof motif === "string" ? motif : "");
  if (r.sousTraitantId) revalidatePath(`/sous-traitants/${r.sousTraitantId}`);
  return { ok: r.ok, error: r.error };
});
