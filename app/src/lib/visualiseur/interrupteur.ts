/**
 * Interrupteur du visualiseur, lu EN BASE à chaque requête (sans redéploiement ni recréation du conteneur) :
 *   AppSetting « visualiseur:actif » = "true" | "false"  → décide ;
 *   absent (ou autre valeur)                            → repli sur VISUALISEUR_ENABLED.
 * Couper tout de suite :
 *   docker exec crm-postgres psql -U crm crm -c "INSERT INTO \"AppSetting\"(key,value) VALUES ('visualiseur:actif','false') ON CONFLICT (key) DO UPDATE SET value='false'"
 * Rouvrir : même commande avec 'true' ; revenir à la variable d'environnement :
 *   docker exec crm-postgres psql -U crm crm -c "DELETE FROM \"AppSetting\" WHERE key='visualiseur:actif'"
 *
 * Clé OpenRouter dédiée obligatoire : sans VISUALISEUR_OPENROUTER_API_KEY, le visualiseur est refusé (il ne puise
 * plus dans la clé partagée du CRM), sauf VISUALISEUR_CLE_PARTAGEE_PERMISE=true (dépannage, à éviter).
 * Garde-fou en panne = blocage : base illisible → visualiseur coupé.
 */
import { reglagesOrg } from "@/lib/reglages";
import { journal } from "@/lib/journal";

export const CLE_INTERRUPTEUR = "visualiseur:actif";

/** Clé OpenRouter du visualiseur : la dédiée, ou la partagée seulement si permise explicitement ; sinon null. */
export function cleApiVisualiseur(): string | null {
  const dediee = process.env.VISUALISEUR_OPENROUTER_API_KEY;
  if (dediee) return dediee;
  if (process.env.VISUALISEUR_CLE_PARTAGEE_PERMISE === "true" && process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY;
  return null;
}

export async function visualiseurActif(): Promise<boolean> {
  if (!cleApiVisualiseur()) return false;
  try {
    const r = await (await reglagesOrg()).lire(CLE_INTERRUPTEUR);
    if (r === "true") return true;
    if (r === "false") return false;
  } catch (e) {
    journal.error("[visualiseur] interrupteur illisible : visualiseur coupé", (e as Error).message);
    return false;
  }
  return process.env.VISUALISEUR_ENABLED === "true";
}
