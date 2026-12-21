"use server";

/**
 * Lot 8 (L8-02, côté bureau) — feuille de sélections d'un projet (lib/projects/selections-donnees.ts).
 * Écrire : rôles « projets » en écriture (bureau, chargé de projet sur SES projets) ; le terrain lit seulement.
 * Montants (allocation, coût réel) : rôles des finances seulement (refus sinon). Chaque identifiant reçu est relu dans
 * l'entreprise courante et dans le projet avant d'écrire. RIEN n'est envoyé au client.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { canEditFinance } from "@/lib/session";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { AccesRefuse, can } from "@/lib/securite/permissions";
import { changerStatutSelection, creerSelection, modifierSelection, projetDeSelection, supprimerSelection } from "@/lib/projects/selections-donnees";
import { estStatutSelection, toucheMontants, type ChampsSelection } from "@/lib/projects/selections";

const MESSAGE_MONTANTS = "Montants (allocation, coût réel) : rôles des finances seulement.";

async function exigerEcriture(user: { id: string; role: Parameters<typeof can>[0]["role"] }, projectId: string | null | undefined) {
  if (!can(user, "ecrire", "projets") || !projectId) throw new AccesRefuse();
  await exigerProjetVisible(user, projectId);
}

export const creerSelectionProjet = action({ nom: "selections.creer", roles: "connecte" }, () => async (user, projectId: string, champs: ChampsSelection) => {
  await exigerEcriture(user, String(projectId ?? ""));
  const c = champs ?? {};
  const finance = canEditFinance(user.role);
  if (toucheMontants(c) && !finance) return { ok: false as const, error: MESSAGE_MONTANTS };
  const r = await creerSelection(String(projectId), c, { finance });
  if (r.ok) revalidatePath(`/projets/${projectId}`);
  return r;
});

export const modifierSelectionProjet = action({ nom: "selections.modifier", roles: "connecte" }, () => async (user, id: string, champs: ChampsSelection) => {
  const projectId = await projetDeSelection(String(id ?? ""));
  if (!projectId) return { ok: false as const, error: "Sélection introuvable." };
  await exigerEcriture(user, projectId);
  const c = champs ?? {};
  const finance = canEditFinance(user.role);
  if (toucheMontants(c) && !finance) return { ok: false as const, error: MESSAGE_MONTANTS };
  const r = await modifierSelection(String(id), c, { finance });
  if (r.ok) revalidatePath(`/projets/${projectId}`);
  return r;
});

export const statutSelectionProjet = action({ nom: "selections.statut", roles: "connecte" }, () => async (user, id: string, statut: string, choix?: string | null) => {
  const projectId = await projetDeSelection(String(id ?? ""));
  if (!projectId) return { ok: false as const, error: "Sélection introuvable." };
  await exigerEcriture(user, projectId);
  if (!estStatutSelection(statut)) return { ok: false as const, error: "Statut invalide (A_CHOISIR, PROPOSE, CHOISI, COMMANDE)." };
  const r = await changerStatutSelection(String(id), statut, choix);
  if (r.ok) revalidatePath(`/projets/${projectId}`);
  return r;
});

export const supprimerSelectionProjet = action({ nom: "selections.supprimer", roles: "connecte" }, () => async (user, id: string) => {
  const projectId = await projetDeSelection(String(id ?? ""));
  if (!projectId) return { ok: false as const, error: "Sélection introuvable." };
  await exigerEcriture(user, projectId);
  const r = await supprimerSelection(String(id));
  if (r.ok) revalidatePath(`/projets/${projectId}`);
  return r;
});
