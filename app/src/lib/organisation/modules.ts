import { exigerFonction, hasFeature } from "@/lib/acces/droits";
import { MODULE_VERS_FONCTION } from "@/lib/acces/fonctions";

/**
 * Modules de l'étape 0 (R11). DEPUIS LE MODULE 13 (T13.3) : la source de vérité est hasFeature() (plan +
 * surcharges, lib/acces) — ces clés sont des ALIAS de fonctions (MODULE_VERS_FONCTION). La table FeatureFlag est
 * conservée (aucune donnée supprimée) mais n'est plus lue ni écrite. Décision : DECISIONS.md, T13.3.
 */
export const MODULES = {
  fleet: { nom: "Flotte et équipement", etape: "2" },
  procurement: { nom: "Matériaux et sélections", etape: "3" },
  terrain: { nom: "Terrain et sécurité", etape: "4" },
  compliance: { nom: "Conformité Québec", etape: "4b" },
  paiements_clients: { nom: "Clients et paiements en ligne", etape: "5" },
  paie: { nom: "Paie", etape: "6" },
} as const;
export type CleModule = keyof typeof MODULES;

export async function isEnabled(orgId: string, cle: CleModule): Promise<boolean> {
  return hasFeature(orgId, MODULE_VERS_FONCTION[cle]);
}

/** Lève FonctionNonIncluse (« Fonction non incluse dans votre accès ») — pour routes, actions, jobs. */
export async function exigerModule(orgId: string, cle: CleModule): Promise<void> {
  await exigerFonction(orgId, MODULE_VERS_FONCTION[cle]);
}
