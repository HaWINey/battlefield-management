"use server";

import { revalidatePath } from "next/cache";
import { action, type ResultatAction } from "@/server/action";
import * as portailOperatrice from "@/lib/portail/operatrice";

/**
 * Partager un document du projet avec les sous-traitants attitrés (et retirer le partage).
 * Réservé aux comptes de Exemple (bureau : ADMIN, OFFICE ; SUPERADMIN toujours admis) — jamais un compte
 * SOUS_TRAITANT, jamais un visiteur sans session (action() vérifie le rôle AVANT tout).
 */
const ROLES = ["ADMIN", "OFFICE"] as const;

export interface ResultatPartage extends ResultatAction {
  /** Soumission ou facture : le partage attend une confirmation. */
  confirmer?: boolean;
}

export const partagerAvecSousTraitants = action({ nom: "portail.partager-document", roles: [...ROLES] }, () => async (
  user,
  projectId: string,
  documentId: string,
  confirme: boolean = false,
): Promise<ResultatPartage> => {
  if (typeof projectId !== "string" || typeof documentId !== "string") return { ok: false, error: "Demande invalide." };
  const r = await portailOperatrice.partagerDocument(user, projectId, documentId, confirme === true);
  revalidatePath(`/projets/${projectId}`);
  return r.ok ? { ok: true } : { ok: false, error: r.error, confirmer: r.confirmer };
});

export const retirerDuPartage = action({ nom: "portail.retirer-partage", roles: [...ROLES] }, () => async (
  user,
  projectId: string,
  documentId: string,
): Promise<ResultatPartage> => {
  if (typeof projectId !== "string" || typeof documentId !== "string") return { ok: false, error: "Demande invalide." };
  const r = await portailOperatrice.retirerPartage(user, projectId, documentId);
  revalidatePath(`/projets/${projectId}`);
  return r.ok ? { ok: true } : { ok: false, error: r.error };
});
