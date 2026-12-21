/**
 * Lignes PROPOSÉES par les vérifications d'un relevé (lib/fiches/verifications) → lignes d'estimation. Module PUR.
 * Chaque recette regroupe plusieurs codes de lignes proposées ; ce qui n'a pas de recette reste « à reprendre à la main ».
 * Les FILEURS d'armoires ne deviennent jamais une ligne de prix : ils se commandent chez le fabricant (Milmonde) avec
 * les armoires (décision de l'admin, 2026-12-15).
 */
import type { LigneProposee } from "@/lib/fiches/verifications/commun";

export interface LigneDepuisVerifications {
  assemblyCode: "AUTONIVELANT" | "AJUSTEMENT_ARMOIRES" | "REDRESSEMENT_MUR";
  mesures: Record<string, number>;
  /** D'où viennent les quantités (raisons des constats), pour l'audit. */
  raisons: string[];
}
export interface LignesDepuisVerifications {
  lignes: LigneDepuisVerifications[];
  /** Fileurs proposés : rappel « à commander chez le fabricant », jamais une ligne. */
  fileurs: number;
  /** Lignes proposées sans recette (déplacement d'évier ou de drain, forme de pente…) : libellés à reprendre à la main. */
  sansRecette: string[];
}

const FILEURS = new Set(["FILEUR", "FILEUR_AJUSTEMENT"]);
const r1 = (x: number) => Math.round(x * 10) / 10;

/** `surfacePlancherPi2` : surface du plancher de la pièce (pour l'autonivelant) ; absente = pas de ligne d'autonivelant. */
export function lignesDepuisVerifications(proposees: LigneProposee[], surfacePlancherPi2: number | null): LignesDepuisVerifications {
  const somme = (...codes: string[]) => proposees.filter((l) => codes.includes(l.code)).reduce((t, l) => t + l.quantite, 0);
  const raisons = (...codes: string[]) => [...new Set(proposees.filter((l) => codes.includes(l.code)).map((l) => l.raison))].slice(0, 6);
  const lignes: LigneDepuisVerifications[] = [];
  const pris = new Set<string>();
  const prendre = (...codes: string[]) => codes.forEach((c) => pris.add(c));

  const sacs = somme("AUTONIVELANT_SAC");
  if (sacs > 0 && surfacePlancherPi2 && surfacePlancherPi2 > 0) {
    lignes.push({ assemblyCode: "AUTONIVELANT", mesures: { surface: r1(surfacePlancherPi2), sacs: Math.ceil(sacs) }, raisons: raisons("AUTONIVELANT_SAC") });
    prendre("AUTONIVELANT_SAC", "APPRET_AUTONIVELANT", "MO_AUTONIVELANT");
  }
  const cales = somme("CALES"), heuresArmoires = somme("MO_AJUSTEMENT_ARMOIRES", "MO_CHANTOURNAGE");
  if (cales > 0 || heuresArmoires > 0) {
    lignes.push({ assemblyCode: "AJUSTEMENT_ARMOIRES", mesures: { heures: Math.max(1, r1(heuresArmoires)), cales: Math.ceil(cales) }, raisons: raisons("CALES", "MO_AJUSTEMENT_ARMOIRES", "MO_CHANTOURNAGE") });
    prendre("CALES", "MO_AJUSTEMENT_ARMOIRES", "MO_CHANTOURNAGE", "CHANTOURNAGE_COMPTOIR");
  }
  const fourrures = somme("FOURRURES_MUR"), ragreage = somme("RAGREAGE_MUR");
  if (fourrures > 0 || ragreage > 0) {
    // Temps : celui que les vérifications donnent pour le ragréage, plus 1 h par 8 pi lin. de fourrures (à ajuster).
    const heures = somme("MO_RAGREAGE") + Math.ceil(fourrures / 8);
    lignes.push({ assemblyCode: "REDRESSEMENT_MUR", mesures: { heures: Math.max(1, r1(heures)), longueur: r1(fourrures), ragreage: r1(ragreage) }, raisons: raisons("FOURRURES_MUR", "RAGREAGE_MUR") });
    prendre("FOURRURES_MUR", "RAGREAGE_MUR", "MO_RAGREAGE");
  }
  const fileurs = Math.ceil(proposees.filter((l) => FILEURS.has(l.code)).reduce((t, l) => t + l.quantite, 0));
  const sansRecette = [...new Set(proposees.filter((l) => !pris.has(l.code) && !FILEURS.has(l.code)).map((l) => l.libelle))];
  return { lignes, fileurs, sansRecette };
}
