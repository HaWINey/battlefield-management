/**
 * Prix demandés aux sous-traitants, PAR SPÉCIALITÉ (L'admin, 2026-11-07 : « pouvoir construire nos
 * soumissions avec leurs prix enregistrés »). Code PUR.
 *
 * `cle` = la clé de la grille intérieure (src/config/grille-prix-interieur.json, branche
 * soumission-ia-interieur) quand l'article y existe : le prix validé d'un sous-traitant remplacera
 * alors le prix de la grille. Les autres clés commencent par « st- » (propres aux sous-traitants).
 */
import type { Specialite } from "./specialites";

export interface ArticlePrix {
  cle: string;
  libelle: string;
  unite: "pi²" | "pi lin." | "forfait" | "un" | "heure" | "jour";
  /** Aide affichée sous le champ (ce que le prix doit inclure). */
  aide?: string;
}

const TAUX: ArticlePrix = { cle: "st-taux-horaire", libelle: "Taux horaire", unite: "heure" };
const DEPLACEMENT: ArticlePrix = { cle: "st-minimum-deplacement", libelle: "Minimum facturé / déplacement", unite: "forfait" };

export const ARTICLES_PAR_SPECIALITE: Partial<Record<Specialite, ArticlePrix[]>> = {
  "Céramique / carrelage": [
    { cle: "ceramique-plancher", libelle: "Pose de céramique de plancher", unite: "pi²", aide: "main-d'œuvre seulement, céramique fournie" },
    { cle: "ceramique-murale", libelle: "Pose de céramique murale (bain-douche)", unite: "pi²" },
    { cle: "membrane-etancheite", libelle: "Membrane d'étanchéité (douche)", unite: "pi²" },
    { cle: "dosseret", libelle: "Dosseret de cuisine", unite: "forfait" },
    TAUX, DEPLACEMENT,
  ],
  Plombier: [
    { cle: "plomberie-sdb", libelle: "Plomberie d'une salle de bain complète", unite: "forfait", aide: "bain ou douche, toilette, vanité — sans les appareils" },
    { cle: "plomberie-cuisine", libelle: "Plomberie d'une cuisine", unite: "forfait", aide: "évier, lave-vaisselle" },
    { cle: "st-plomberie-deplacer-drain", libelle: "Déplacer un drain ou une entrée d'eau", unite: "forfait" },
    TAUX, DEPLACEMENT,
  ],
  Électricien: [
    { cle: "electricite-cuisine", libelle: "Électricité d'une cuisine", unite: "forfait", aide: "circuits des électros, prises du comptoir, éclairage" },
    { cle: "st-electricite-sdb", libelle: "Électricité d'une salle de bain", unite: "forfait", aide: "prise DDFT, éclairage, ventilateur" },
    { cle: "st-ajout-prise-circuit", libelle: "Ajout d'une prise ou d'un circuit", unite: "un" },
    { cle: "st-luminaire-encastre", libelle: "Luminaire encastré posé", unite: "un" },
    TAUX, DEPLACEMENT,
  ],
  "Gypse / tirage de joints": [
    { cle: "gypse-piece", libelle: "Pose de gypse d'une pièce", unite: "forfait", aide: "pièce de 10 × 12 pi environ" },
    { cle: "joints-piece", libelle: "Tirage de joints d'une pièce", unite: "forfait" },
    { cle: "st-gypse-pi2", libelle: "Gypse posé et tiré", unite: "pi²" },
    TAUX, DEPLACEMENT,
  ],
  Plâtrier: [
    { cle: "st-platre-pi2", libelle: "Plâtre / enduit", unite: "pi²" },
    { cle: "finition-ouverture-mur", libelle: "Finition d'une ouverture de mur (plafond, plancher)", unite: "forfait" },
    TAUX, DEPLACEMENT,
  ],
  Peintre: [
    { cle: "peinture", libelle: "Peinture d'une pièce (murs et plafond)", unite: "forfait", aide: "pièce de 10 × 12 pi environ, 2 couches" },
    { cle: "st-peinture-pi2", libelle: "Peinture", unite: "pi²" },
    { cle: "st-peinture-armoires", libelle: "Peinture d'armoires de cuisine", unite: "forfait" },
    TAUX, DEPLACEMENT,
  ],
  Plancher: [
    { cle: "st-plancher-flottant-pose", libelle: "Pose de plancher flottant", unite: "pi²" },
    { cle: "st-plancher-bois-franc-pose", libelle: "Pose de bois franc", unite: "pi²" },
    { cle: "st-plancher-sablage", libelle: "Sablage et vernis", unite: "pi²" },
    { cle: "sous-couche-seuils", libelle: "Sous-couche et seuils", unite: "forfait" },
    DEPLACEMENT,
  ],
  "Ébéniste / fabricant d'armoires": [
    { cle: "armoires-melamine", libelle: "Armoires de cuisine en mélamine (installées)", unite: "pi lin." },
    { cle: "st-armoires-laque", libelle: "Armoires en polyester / laque (installées)", unite: "pi lin." },
    { cle: "vanite-36", libelle: "Vanité de 36 po", unite: "un" },
    { cle: "comptoir-stratifie", libelle: "Comptoir stratifié", unite: "pi lin." },
    DEPLACEMENT,
  ],
  "Fournisseur d'armoires": [
    { cle: "armoires-melamine", libelle: "Armoires de cuisine en mélamine", unite: "pi lin." },
    { cle: "st-armoires-laque", libelle: "Armoires en polyester / laque", unite: "pi lin." },
    { cle: "vanite-36", libelle: "Vanité de 36 po", unite: "un" },
  ],
  Comptoirs: [
    { cle: "comptoir-quartz-silestone-20mm", libelle: "Comptoir de quartz 20 mm installé", unite: "pi²" },
    { cle: "st-comptoir-granit", libelle: "Comptoir de granit installé", unite: "pi²" },
    { cle: "comptoir-stratifie", libelle: "Comptoir stratifié", unite: "pi lin." },
    { cle: "st-decoupe-evier", libelle: "Découpe d'évier / plaque", unite: "un" },
  ],
  "Fournisseur de céramique / plancher": [
    { cle: "st-ceramique-materiau", libelle: "Céramique de base (matériau)", unite: "pi²" },
    { cle: "st-plancher-flottant-materiau", libelle: "Plancher flottant (matériau)", unite: "pi²" },
  ],
  "Vitres de douche / verre": [
    { cle: "st-porte-douche-verre", libelle: "Porte de douche en verre trempé posée", unite: "un" },
    { cle: "st-panneau-fixe-verre", libelle: "Panneau fixe en verre posé", unite: "un" },
    { cle: "st-miroir-sur-mesure", libelle: "Miroir sur mesure", unite: "pi²" },
  ],
  "Homme à tout faire": [
    TAUX,
    { cle: "st-installation-vanite", libelle: "Installation d'une vanité", unite: "forfait" },
    { cle: "st-installation-accessoires-sdb", libelle: "Installation d'accessoires de salle de bain", unite: "forfait" },
    DEPLACEMENT,
  ],
  "Installateur d'armoires / meubles": [
    { cle: "st-installation-armoires", libelle: "Installation d'armoires de cuisine", unite: "pi lin." },
    { cle: "st-installation-vanite", libelle: "Installation d'une vanité", unite: "forfait" },
    { cle: "st-installation-accessoires-sdb", libelle: "Installation d'accessoires de salle de bain", unite: "forfait" },
    TAUX, DEPLACEMENT,
  ],
  "Menuisier de finition": [
    { cle: "plinthes-cadrages", libelle: "Plinthes et cadrages d'une pièce", unite: "forfait" },
    { cle: "st-porte-interieure-posee", libelle: "Porte intérieure posée", unite: "un" },
    TAUX, DEPLACEMENT,
  ],
  "Ventilation / chauffage": [
    { cle: "ventilateur-sdb", libelle: "Ventilateur de salle de bain avec sortie extérieure", unite: "forfait" },
    TAUX, DEPLACEMENT,
  ],
  "Portes et fenêtres": [
    { cle: "st-fenetre-posee", libelle: "Fenêtre standard posée", unite: "un" },
    { cle: "st-porte-exterieure-posee", libelle: "Porte extérieure posée", unite: "un" },
    TAUX,
  ],
};

/** Articles demandés à un sous-traitant (taux horaire + minimum par défaut si le métier n'a pas de liste). */
export function articlesPour(specialite: string): ArticlePrix[] {
  return ARTICLES_PAR_SPECIALITE[specialite as Specialite] ?? [TAUX, DEPLACEMENT];
}

/** Toutes les clés connues → article (pour l'extraction IA et la validation). */
export function articleParCle(cle: string): ArticlePrix | null {
  for (const liste of Object.values(ARTICLES_PAR_SPECIALITE)) {
    const a = liste?.find((x) => x.cle === cle);
    if (a) return a;
  }
  return null;
}

/** Spécialités qui reçoivent une demande de prix (les designers sont des partenaires de référencement). */
export function demandePrixPossible(specialite: string): boolean {
  return specialite !== "Designer intérieur" && specialite !== "Excavation / terrassement";
}
