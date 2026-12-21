"use server";

/**
 * Feuille de temps d'équipe (L9-07, vague 21) — actions serveur. Logique : feuille-equipe-serveur.ts ; pont MCP :
 * lib/mcp/pont/modules/feuille_equipe.ts. Enregistrer / soumettre : bureau, chargé de projet (ses projets), terrain (chantier
 * où il est affecté ce jour-là, feuille dont il est le chef). Approuver : bureau seulement. Rien n'est envoyé à personne ;
 * aucun pointage n'est créé ni modifié.
 */
import { revalidatePath } from "next/cache";
import { action, type ResultatAction } from "@/server/action";
import { approuverFeuille, enregistrerFeuille, soumettreFeuille, type EntreeFeuille } from "./feuille-equipe-serveur";

const RAFRAICHIR = () => {
  revalidatePath("/m/feuille");
  revalidatePath("/planification/jour");
};

export const enregistrerFeuilleEquipe = action({ nom: "feuille-equipe.enregistrer", roles: ["ADMIN", "OFFICE", "CHARGE_PROJET", "FIELD"] }, () => async (user, entree: EntreeFeuille): Promise<ResultatAction> => {
  const r = await enregistrerFeuille(user, entree);
  if (r.ok) RAFRAICHIR();
  return r;
});

export const soumettreFeuilleEquipe = action({ nom: "feuille-equipe.soumettre", roles: ["ADMIN", "OFFICE", "CHARGE_PROJET", "FIELD"] }, () => async (user, feuilleId: string): Promise<ResultatAction> => {
  const r = await soumettreFeuille(user, feuilleId);
  if (r.ok) RAFRAICHIR();
  return r;
});

export const approuverFeuilleEquipe = action({ nom: "feuille-equipe.approuver", roles: ["ADMIN", "OFFICE"] }, () => async (user, feuilleId: string): Promise<ResultatAction & { observations?: number }> => {
  const r = await approuverFeuille(user, feuilleId);
  if (r.ok) RAFRAICHIR();
  return r;
});
