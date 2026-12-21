/**
 * Finis proposés dans la vue 3D (couleur + matière). Module PUR : il servira
 * aussi aux variantes, qui enregistreront le choix (clés stables ci-dessous).
 */

export type Motif = "uni" | "bois" | "lattes" | "carreaux";

export interface Fini {
  cle: string;
  libelle: string;
  couleur: string;
  /** 0 = miroir, 1 = mat. */
  rugosite: number;
  metal?: number;
  motif?: Motif;
}

export const FINIS = {
  armoires: [
    { cle: "blanc", libelle: "Blanc mat", couleur: "#f2f1ec", rugosite: 0.7 },
    { cle: "chene", libelle: "Chêne naturel", couleur: "#b98a5a", rugosite: 0.6, motif: "bois" },
    { cle: "charbon", libelle: "Gris charbon", couleur: "#3f4448", rugosite: 0.5 },
    { cle: "marine", libelle: "Bleu marine", couleur: "#2c3e5a", rugosite: 0.5 },
    { cle: "sauge", libelle: "Vert sauge", couleur: "#9caf88", rugosite: 0.6 },
  ],
  comptoir: [
    { cle: "quartz-blanc", libelle: "Quartz blanc", couleur: "#ece9e2", rugosite: 0.15 },
    { cle: "granit-noir", libelle: "Granit noir", couleur: "#222325", rugosite: 0.25 },
    { cle: "boucher", libelle: "Bois de boucher", couleur: "#a0703f", rugosite: 0.55, motif: "bois" },
    { cle: "beton", libelle: "Béton", couleur: "#9a9a96", rugosite: 0.85 },
  ],
  plancher: [
    { cle: "chene-clair", libelle: "Chêne clair", couleur: "#d8b98c", rugosite: 0.6, motif: "lattes" },
    { cle: "noyer", libelle: "Noyer", couleur: "#6b4a32", rugosite: 0.55, motif: "lattes" },
    { cle: "ceramique-grise", libelle: "Céramique grise", couleur: "#b8b8b4", rugosite: 0.35, motif: "carreaux" },
    { cle: "vinyle-gris", libelle: "Vinyle gris", couleur: "#8f8d88", rugosite: 0.7, motif: "lattes" },
  ],
} as const satisfies Record<string, readonly Fini[]>;

export type CategorieFini = keyof typeof FINIS;
export type ChoixFinis = { [K in CategorieFini]: string };

export const FINIS_DEFAUT: ChoixFinis = { armoires: "blanc", comptoir: "quartz-blanc", plancher: "chene-clair" };

export const LIBELLE_CATEGORIE_FINI: Record<CategorieFini, string> = {
  armoires: "Armoires",
  comptoir: "Comptoir",
  plancher: "Plancher",
};

export function trouverFini(categorie: CategorieFini, cle: string): Fini {
  const liste = FINIS[categorie] as readonly Fini[];
  return liste.find((f) => f.cle === cle) ?? liste[0];
}
