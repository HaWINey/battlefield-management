/**
 * Plan 18 (porte-à-porte), chantier A, T1.3/T1.4 : territoire de prospection (décision M6 : Ville de Québec et
 * alentours, CMQ rive nord + Lévis) et filtres du RQA.
 *
 * Codes géographiques MAMH vérifiés le 2026-11-21 dans indexRole2026.csv (MAMH) et dans le RQA (code_municipalite).
 * « Saint-Augustin » de la demande = Saint-Augustin-de-Desmaures (les autres Saint-Augustin du Québec, 92005 et 98012,
 * sont au Saguenay–Lac-Saint-Jean et sur la Basse-Côte-Nord).
 * Wendake : réserve de la Nation huronne-wendat, présente dans le RQA mais SANS rôle d'évaluation au MAMH.
 */

export interface MunicipaliteTerritoire {
  /** Code géographique MAMH sur 5 chiffres (= code_municipalite du RQA, = RLM01A du rôle). */
  code: string;
  nom: string;
  /** Regroupement d'évaluation (sert au lien « Voir au rôle »). */
  evaluation: "agglomeration-quebec" | "mrc-jacques-cartier" | "mrc-cote-de-beaupre" | "levis" | "aucun";
  /** false = aucun rôle au MAMH (réserve). */
  role: boolean;
}

export const TERRITOIRE: readonly MunicipaliteTerritoire[] = [
  { code: "23027", nom: "Québec", evaluation: "agglomeration-quebec", role: true },
  { code: "23057", nom: "L'Ancienne-Lorette", evaluation: "agglomeration-quebec", role: true },
  { code: "23072", nom: "Saint-Augustin-de-Desmaures", evaluation: "agglomeration-quebec", role: true },
  { code: "23802", nom: "Wendake", evaluation: "aucun", role: false },
  { code: "22040", nom: "Lac-Beauport", evaluation: "mrc-jacques-cartier", role: true },
  { code: "22035", nom: "Stoneham-et-Tewkesbury", evaluation: "mrc-jacques-cartier", role: true },
  { code: "22045", nom: "Sainte-Brigitte-de-Laval", evaluation: "mrc-jacques-cartier", role: true },
  { code: "22030", nom: "Lac-Delage", evaluation: "mrc-jacques-cartier", role: true },
  { code: "22020", nom: "Shannon", evaluation: "mrc-jacques-cartier", role: true },
  { code: "22025", nom: "Saint-Gabriel-de-Valcartier", evaluation: "mrc-jacques-cartier", role: true },
  { code: "22010", nom: "Fossambault-sur-le-Lac", evaluation: "mrc-jacques-cartier", role: true },
  { code: "22015", nom: "Lac-Saint-Joseph", evaluation: "mrc-jacques-cartier", role: true },
  { code: "22005", nom: "Sainte-Catherine-de-la-Jacques-Cartier", evaluation: "mrc-jacques-cartier", role: true },
  { code: "21045", nom: "Boischatel", evaluation: "mrc-cote-de-beaupre", role: true },
  { code: "21040", nom: "L'Ange-Gardien", evaluation: "mrc-cote-de-beaupre", role: true },
  { code: "21035", nom: "Château-Richer", evaluation: "mrc-cote-de-beaupre", role: true },
  { code: "25213", nom: "Lévis", evaluation: "levis", role: true },
];

export const CODES_TERRITOIRE: ReadonlySet<string> = new Set(TERRITOIRE.map((m) => m.code));

export function municipalite(code: string): MunicipaliteTerritoire | undefined {
  return TERRITOIRE.find((m) => m.code === normaliserCode(code));
}

/** « 1023 » (index du MAMH, sans zéro) → « 01023 ». */
export function normaliserCode(code: string): string {
  const c = code.trim().replace(/^﻿/, "");
  return /^\d{1,5}$/.test(c) ? c.padStart(5, "0") : c;
}

/**
 * Catégories du RQA retenues (guide du RQA, attribut « categorie ») :
 * - RESI résidentiel, VILL villégiature (chalets : Lac-Beauport, Stoneham…), REIN résidentiel institutionnel exclu ;
 * - SACO « sans correspondance » au rôle : surtout des adresses neuves ou des logements pas encore au rôle (utile au
 *   terrassement : maisons neuves) ;
 * - « mixte » : le RQA n'a pas de catégorie MIXTE. Un immeuble commercial ou de service qui compte au moins 2 unités
 *   (commerce au rez-de-chaussée, logements au-dessus) est retenu par `estRetenue`.
 */
export const CATEGORIES_RESIDENTIELLES: ReadonlySet<string> = new Set(["RESI", "VILL", "SACO"]);
export const CATEGORIES_MIXTES: ReadonlySet<string> = new Set(["COMM", "SERV"]);

export function categorieRetenue(categorie: string, nombreUnites: number | null): boolean {
  if (CATEGORIES_RESIDENTIELLES.has(categorie)) return true;
  return CATEGORIES_MIXTES.has(categorie) && (nombreUnites ?? 0) >= 2;
}
