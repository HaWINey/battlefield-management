/**
 * Vue terrain de la conception signée (I2) — code PUR : sections du devis par spécialité dans l'ordre du chantier.
 */
import type { SectionDevis } from "./devis-specialites";

/** Titres des sections du devis par spécialité (vue terrain). */
export const TITRES_SECTIONS: Record<SectionDevis, string> = {
  armoires: "Armoires (ébéniste)",
  comptoirs: "Comptoirs",
  ceramique: "Céramique",
  plancher: "Plancher",
  plomberie: "Plomberie",
  electricite: "Électricité",
  peinture: "Peinture",
  moulures: "Moulures (menuisier de finition)",
};
const ORDRE: SectionDevis[] = ["armoires", "comptoirs", "ceramique", "plancher", "plomberie", "electricite", "peinture", "moulures"];

export interface SectionTerrain { cle: SectionDevis; titre: string; lignes: string[] }

/** Sections non vides du devis par spécialité, dans l'ordre du chantier. PUR. */
export function sectionsTerrain(s: Partial<Record<SectionDevis, string[]>>): SectionTerrain[] {
  return ORDRE.filter((k) => s[k]?.length).map((k) => ({ cle: k, titre: TITRES_SECTIONS[k], lignes: s[k]! }));
}

