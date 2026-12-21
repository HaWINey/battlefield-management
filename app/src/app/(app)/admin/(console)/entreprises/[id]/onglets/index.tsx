import type { AdminConsole } from "@/lib/console/garde";
import { OngletGeneral } from "./general";
import { OngletUtilisateurs } from "./utilisateurs";
import { OngletJournal } from "./journal";
import { OngletModules } from "./modules";
import { OngletQuotas } from "./quotas";
import { OngletCycle } from "./cycle";
import { OngletHistorique } from "./historique";

export interface PropsOnglet {
  organizationId: string;
  admin: AdminConsole;
}

/**
 * Rendu de chaque onglet (clé de lib/console/onglets.ts). Un chantier qui remplit un onglet « à venir » ajoute son fichier
 * dans ce dossier et UNE ligne ici, puis retire `aVenir` de sa ligne dans le registre.
 */
export const RENDUS_ONGLETS: Record<string, (p: PropsOnglet) => Promise<JSX.Element>> = {
  general: OngletGeneral,
  utilisateurs: OngletUtilisateurs,
  journal: OngletJournal,
  modules: OngletModules,
  quotas: OngletQuotas,
  cycle: OngletCycle,
  historique: OngletHistorique,
};
