/**
 * Styles offerts en plus des finis : finition de la peinture (reflet des murs), forme des poignées, style des portes
 * d'armoires et pose du dosseret et du plancher. Module PUR.
 * Absents d'une scène : aspect d'origine (mat, barre, shaker, pose d'origine du fini), rien n'est montré au client.
 *
 * Poses (conception) : deux clés. `poseDosseret` = poses de céramique (dosseret en carreaux ou en zellige) ;
 * `posePlancher` = les trois poses communes au bois et à la céramique (droite, chevrons, point de Hongrie), donc toujours
 * valables quel que soit le plancher choisi. Valeur « origine » (défaut) = la pose d'origine du fini (métro en brique,
 * zellige vertical, chevrons du « Chevrons de chêne »…). Une pose que le fini choisi ne permet pas (fini sans motif :
 * quartz, béton…) retombe sur l'aspect d'origine, sans erreur (materials/poses-liste.ts : poseDuFini).
 *
 * Céramique (2026-12-03) : format du carreau, couleur et largeur du joint (dosseret et plancher de céramique), hauteur
 * du dosseret. Défauts = rendu d'origine. Format × pose : materials/ceramique.ts (combinaison impossible = pose droite
 * ou pose propre de la forme ; refusée pour les valeurs par défaut de la scène).
 */

import { FORMATS_CARREAU, FORMATS_PLANCHER_CLES, HAUTEURS_DOSSERET, JOINTS, LARGEURS_JOINT } from "../materials/ceramique";
import { POSES_CERAMIQUE } from "../materials/poses-liste";
import { ENCASTRES, FINIS_ASSISES, FINIS_METAL, NOMBRES_LUMINAIRES, NOMBRES_TABOURETS, STYLES_CHAISES, STYLES_LUMINAIRES, STYLES_TABOURETS } from "./mobilier-liste";
import { VALEURS_COIN_BAS, VALEURS_COIN_HAUT } from "./coins";
import {
  ACCESSOIRES_SDB, BANCS_DOUCHE, CARRELAGES_NICHE, DRAINS_DOUCHE, ENTREES_DOUCHE, FINIS_CARREAU_DOUCHE, FINIS_ROBINETTERIE, HAUTEURS_NICHE,
  LARGEURS_VANITE, LUMINAIRES_VANITE, MIROIRS_VANITE, NICHES_DOUCHE, PORTES_DOUCHE, STYLES_BAIN, TYPES_TOILETTE, TYPES_VANITE, VASQUES_VANITE,
} from "./salle-de-bain-liste";
import { INTERRUPTEURS_DEL, OUI_NON, SOUS_HAUTS, TEMPERATURES_DEL } from "./eclairage-armoires";
import { CACHES_LUMIERE, CADRAGES, CANTONNIERES, CORBEAUX, COULEURS_MOULURES, COULEURS_PLINTHES, COURONNES, PANNEAUX_FIN, PILASTRES, PLINTHES } from "./moulures-liste";
import { COULEURS_EVIER, FINIS_CARREAU, FINIS_ELECTROS, FINIS_ROBINET, FRIGO_INTEGRE, LAVE_VAISSELLE_INTEGRE, POSES_EVIER, STYLES_ROBINET, TYPES_EVIER } from "./equipements-liste";
import { CLES_GADGETS, ROLE_DES_GADGETS, STYLES_GADGETS, type CleGadget } from "./gadgets-liste";

export const FINITIONS_PEINTURE = [
  { cle: "mat", nom: "Mat", rugosite: 0.92 },
  { cle: "velours", nom: "Velours", rugosite: 0.72 },
  { cle: "semiLustre", nom: "Semi-lustré", rugosite: 0.42 },
] as const;
export type FinitionPeinture = (typeof FINITIONS_PEINTURE)[number]["cle"];

export const FORMES_POIGNEES = [
  { cle: "barre", nom: "Barre" },
  { cle: "bouton", nom: "Bouton" },
  { cle: "encastree", nom: "Encastrée (sans quincaillerie)" },
] as const;
export type FormePoignees = (typeof FORMES_POIGNEES)[number]["cle"];

/** Styles des portes d'armoires (rendu réaliste : rendu/geometrie.ts). Les portes vitrées gardent leur rendu. */
export const STYLES_ARMOIRES = [
  { cle: "shaker", nom: "Shaker" },
  { cle: "shakerMince", nom: "Shaker mince" },
  { cle: "plat", nom: "Plate (moderne)" },
  { cle: "rainure", nom: "Cannelée" },
  { cle: "traditionnel", nom: "Traditionnelle (panneau surélevé)" },
] as const;
export type StyleArmoires = (typeof STYLES_ARMOIRES)[number]["cle"];
export const STYLE_ARMOIRES_DEFAUT: StyleArmoires = "shaker";

/** Pose du dosseret : celle du carreau choisi (« origine ») ou une des poses de céramique. */
export const POSES_DOSSERET: readonly { cle: string; nom: string }[] = [
  { cle: "origine", nom: "Selon le carreau choisi" },
  ...POSES_CERAMIQUE,
];

/** Pose du plancher : celle du plancher choisi ou une pose commune au bois et à la céramique. */
/** Pose du plancher de douche : celle du carreau, droite ou en diagonale (mosaïque et grand carreau). */
export const POSES_PLANCHER_DOUCHE: readonly { cle: string; nom: string }[] = [
  { cle: "origine", nom: "Selon le carreau choisi" },
  { cle: "droite", nom: "Droite" },
  { cle: "diagonale", nom: "En diagonale" },
];

export const POSES_PLANCHER: readonly { cle: string; nom: string }[] = [
  { cle: "origine", nom: "Selon le plancher choisi" },
  { cle: "droite", nom: "Droite" },
  { cle: "chevrons", nom: "Chevrons" },
  { cle: "pointHongrie", nom: "Point de Hongrie" },
];

/** Céramique (C1, C3, C5) : format du carreau, joint, hauteur du dosseret (materials/ceramique.ts). */
const valeursFormat = (cles?: readonly string[]) => [
  { cle: "origine", nom: "Selon le carreau choisi" },
  ...FORMATS_CARREAU.filter((f) => !cles || cles.includes(f.cle)).map((f) => ({ cle: f.cle, nom: f.nom })),
];
const valeursJoint = JOINTS.map((j) => ({ cle: j.cle, nom: j.nom }));
const valeursLargeur = LARGEURS_JOINT.map((j) => ({ cle: j.cle, nom: j.nom }));

type Valeurs = readonly { cle: string; nom: string }[];
/**
 * Registre des styles. `groupe` : section de la page client (« ceramique » = « La céramique », sous-titre `surface`) ;
 * sans groupe = « Les détails ».
 */
export const STYLES = {
  finitionPeinture: { titre: "Finition de la peinture", valeurs: FINITIONS_PEINTURE as Valeurs, defaut: "mat" },
  formePoignees: { titre: "Forme des poignées", valeurs: FORMES_POIGNEES as Valeurs, defaut: "barre" },
  styleArmoires: { titre: "Style des portes d'armoires", valeurs: STYLES_ARMOIRES as Valeurs, defaut: "shaker" },
  poseDosseret: { titre: "Pose du dosseret", valeurs: POSES_DOSSERET, defaut: "origine", groupe: "ceramique", surface: "dosseret", court: "Pose" },
  posePlancher: { titre: "Pose du plancher", valeurs: POSES_PLANCHER, defaut: "origine", groupe: "ceramique", surface: "plancher", court: "Pose" },
  formatDosseret: { titre: "Format du carreau (dosseret)", valeurs: valeursFormat() as Valeurs, defaut: "origine", groupe: "ceramique", surface: "dosseret", court: "Format du carreau" },
  jointDosseret: { titre: "Couleur du joint (dosseret)", valeurs: valeursJoint as Valeurs, defaut: "assorti", groupe: "ceramique", surface: "dosseret", court: "Couleur du joint" },
  largeurJointDosseret: { titre: "Largeur du joint (dosseret)", valeurs: valeursLargeur as Valeurs, defaut: "origine", groupe: "ceramique", surface: "dosseret", court: "Largeur du joint" },
  hauteurDosseret: { titre: "Hauteur du dosseret", valeurs: HAUTEURS_DOSSERET as Valeurs, defaut: "origine", groupe: "ceramique", surface: "dosseret", court: "Hauteur" },
  formatPlancher: { titre: "Format du carreau (plancher)", valeurs: valeursFormat(FORMATS_PLANCHER_CLES) as Valeurs, defaut: "origine", groupe: "ceramique", surface: "plancher", court: "Format du carreau" },
  jointPlancher: { titre: "Couleur du joint (plancher)", valeurs: valeursJoint as Valeurs, defaut: "assorti", groupe: "ceramique", surface: "plancher", court: "Couleur du joint" },
  largeurJointPlancher: { titre: "Largeur du joint (plancher)", valeurs: valeursLargeur as Valeurs, defaut: "origine", groupe: "ceramique", surface: "plancher", court: "Largeur du joint" },
  // style des portes PAR ZONE (B2) : absent = le style des portes commun (styleArmoires), voir scene/armoires.ts
  styleArmoiresHaut: { titre: "Style des portes du haut", valeurs: STYLES_ARMOIRES as Valeurs, defaut: "shaker" },
  styleArmoiresBas: { titre: "Style des portes du bas", valeurs: STYLES_ARMOIRES as Valeurs, defaut: "shaker" },
  styleArmoiresIlot: { titre: "Style des portes de l'îlot", valeurs: STYLES_ARMOIRES as Valeurs, defaut: "shaker" },
  // luminaires, tabourets et chaises (scene/mobilier.ts) : section « L'éclairage et les assises » de la page client.
  // Défauts = rendu d'avant (globe opalin, tabouret et chaise d'origine, positions du plan, pas d'encastrés).
  styleLuminaires: { titre: "Style des luminaires", valeurs: STYLES_LUMINAIRES as Valeurs, defaut: "globe", groupe: "mobilier", surface: "luminaires", court: "Style" },
  finiLuminaires: { titre: "Fini des luminaires", valeurs: FINIS_METAL as Valeurs, defaut: "noir", groupe: "mobilier", surface: "luminaires", court: "Fini" },
  nombreLuminaires: { titre: "Nombre de luminaires", valeurs: NOMBRES_LUMINAIRES as Valeurs, defaut: "origine", groupe: "mobilier", surface: "luminaires", court: "Nombre" },
  encastres: { titre: "Lumières encastrées au plafond", valeurs: ENCASTRES as Valeurs, defaut: "non", groupe: "mobilier", surface: "luminaires", court: "Encastrées au plafond" },
  styleTabourets: { titre: "Style des tabourets", valeurs: STYLES_TABOURETS as Valeurs, defaut: "classique", groupe: "mobilier", surface: "tabourets", court: "Style" },
  finiTabourets: { titre: "Couleur des tabourets", valeurs: FINIS_ASSISES as Valeurs, defaut: "naturel", groupe: "mobilier", surface: "tabourets", court: "Couleur" },
  nombreTabourets: { titre: "Nombre de tabourets", valeurs: NOMBRES_TABOURETS as Valeurs, defaut: "origine", groupe: "mobilier", surface: "tabourets", court: "Nombre" },
  styleChaises: { titre: "Style des chaises", valeurs: STYLES_CHAISES as Valeurs, defaut: "classique", groupe: "mobilier", surface: "chaises", court: "Style" },
  finiChaises: { titre: "Couleur des chaises", valeurs: FINIS_ASSISES as Valeurs, defaut: "naturel", groupe: "mobilier", surface: "chaises", court: "Couleur" },
  // armoires de coin (scene/coins.ts) : type offert au client, « origine » = celui du plan
  typeCoinBas: { titre: "Armoire de coin du bas", valeurs: VALEURS_COIN_BAS as Valeurs, defaut: "origine" },
  typeCoinHaut: { titre: "Armoire de coin du haut", valeurs: VALEURS_COIN_HAUT as Valeurs, defaut: "origine" },
  // salle de bain (C7, build/sdb.ts) : groupe « sdb » (sections Douche, Bain, Vanité, Toilette et accessoires) et
  // céramique de la douche (groupe « ceramique », surfaces ceramiqueDouche / plancherDouche). Défauts = dessin sans choix.
  entreeDouche: { titre: "Entrée de la douche", valeurs: ENTREES_DOUCHE as Valeurs, defaut: "seuil", groupe: "sdb", surface: "douche", court: "Entrée" },
  porteDouche: { titre: "Porte de la douche", valeurs: PORTES_DOUCHE as Valeurs, defaut: "battante", groupe: "sdb", surface: "douche", court: "Porte" },
  drainDouche: { titre: "Drain de la douche", valeurs: DRAINS_DOUCHE as Valeurs, defaut: "central", groupe: "sdb", surface: "douche", court: "Drain et pente" },
  nicheDouche: { titre: "Niche de douche", valeurs: NICHES_DOUCHE as Valeurs, defaut: "aucune", groupe: "sdb", surface: "douche", court: "Niche" },
  hauteurNiche: { titre: "Hauteur de la niche", valeurs: HAUTEURS_NICHE as Valeurs, defaut: "44", groupe: "sdb", surface: "douche", court: "Hauteur de la niche" },
  carrelageNiche: { titre: "Carrelage de la niche", valeurs: CARRELAGES_NICHE as Valeurs, defaut: "assorti", groupe: "sdb", surface: "douche", court: "Intérieur de la niche" },
  bancDouche: { titre: "Banc de douche", valeurs: BANCS_DOUCHE as Valeurs, defaut: "aucun", groupe: "sdb", surface: "douche", court: "Banc" },
  formatCeramiqueDouche: { titre: "Format du carreau (murs de douche)", valeurs: valeursFormat() as Valeurs, defaut: "origine", groupe: "ceramique", surface: "ceramiqueDouche", court: "Format du carreau" },
  poseCeramiqueDouche: { titre: "Pose (murs de douche)", valeurs: POSES_DOSSERET, defaut: "origine", groupe: "ceramique", surface: "ceramiqueDouche", court: "Pose" },
  jointCeramiqueDouche: { titre: "Couleur du joint (murs de douche)", valeurs: valeursJoint as Valeurs, defaut: "assorti", groupe: "ceramique", surface: "ceramiqueDouche", court: "Couleur du joint" },
  largeurJointCeramiqueDouche: { titre: "Largeur du joint (murs de douche)", valeurs: valeursLargeur as Valeurs, defaut: "origine", groupe: "ceramique", surface: "ceramiqueDouche", court: "Largeur du joint" },
  finiCeramiqueDouche: { titre: "Fini du carreau (murs de douche)", valeurs: FINIS_CARREAU_DOUCHE as Valeurs, defaut: "lustre", groupe: "ceramique", surface: "ceramiqueDouche", court: "Fini du carreau" },
  formatPlancherDouche: { titre: "Format du carreau (plancher de douche)", valeurs: valeursFormat(["4x4", "hexagone", "penny", "12x24"]) as Valeurs, defaut: "origine", groupe: "ceramique", surface: "plancherDouche", court: "Format du carreau" },
  posePlancherDouche: { titre: "Pose (plancher de douche)", valeurs: POSES_PLANCHER_DOUCHE, defaut: "origine", groupe: "ceramique", surface: "plancherDouche", court: "Pose" },
  jointPlancherDouche: { titre: "Couleur du joint (plancher de douche)", valeurs: valeursJoint as Valeurs, defaut: "assorti", groupe: "ceramique", surface: "plancherDouche", court: "Couleur du joint" },
  largeurJointPlancherDouche: { titre: "Largeur du joint (plancher de douche)", valeurs: valeursLargeur as Valeurs, defaut: "origine", groupe: "ceramique", surface: "plancherDouche", court: "Largeur du joint" },
  styleBain: { titre: "Bain", valeurs: STYLES_BAIN as Valeurs, defaut: "encastre", groupe: "sdb", surface: "bain", court: "Style du bain" },
  typeVanite: { titre: "Type de vanité", valeurs: TYPES_VANITE as Valeurs, defaut: "simple", groupe: "sdb", surface: "vanite", court: "Simple ou double" },
  largeurVanite: { titre: "Largeur de la vanité", valeurs: LARGEURS_VANITE as Valeurs, defaut: "origine", groupe: "sdb", surface: "vanite", court: "Largeur" },
  vasqueVanite: { titre: "Vasque", valeurs: VASQUES_VANITE as Valeurs, defaut: "encastree", groupe: "sdb", surface: "vanite", court: "Vasque" },
  miroirVanite: { titre: "Miroir", valeurs: MIROIRS_VANITE as Valeurs, defaut: "rectangulaire", groupe: "sdb", surface: "vanite", court: "Miroir" },
  luminaireVanite: { titre: "Luminaire de la vanité", valeurs: LUMINAIRES_VANITE as Valeurs, defaut: "barre", groupe: "sdb", surface: "vanite", court: "Luminaire" },
  typeToilette: { titre: "Toilette", valeurs: TYPES_TOILETTE as Valeurs, defaut: "standard", groupe: "sdb", surface: "accessoires", court: "Toilette" },
  accessoiresSdb: { titre: "Accessoires", valeurs: ACCESSOIRES_SDB as Valeurs, defaut: "barre", groupe: "sdb", surface: "accessoires", court: "Accessoires" },
  finiRobinetterie: { titre: "Fini de la robinetterie et de la quincaillerie", valeurs: FINIS_ROBINETTERIE as Valeurs, defaut: "chrome", groupe: "sdb", surface: "accessoires", court: "Fini de la robinetterie" },
  // éclairage sous et dans les armoires (scene/eclairage-armoires.ts) : section « Éclairage et assises », groupe « Armoires ».
  // Absents d'une scène = rendu d'avant (ruban DEL le soir, 3000 K) ; défauts des gabarits : ruban, 3000 K.
  lumiereSousHauts: { titre: "Lumière sous les armoires du haut", valeurs: SOUS_HAUTS as Valeurs, defaut: "aucun", groupe: "mobilier", surface: "armoires", court: "Sous les armoires du haut" },
  temperatureDel: { titre: "Couleur de la lumière des armoires", valeurs: TEMPERATURES_DEL as Valeurs, defaut: "3000", groupe: "mobilier", surface: "armoires", court: "Couleur de la lumière" },
  lumiereCorniche: { titre: "Lumière au-dessus des armoires du haut", valeurs: OUI_NON as Valeurs, defaut: "non", groupe: "mobilier", surface: "armoires", court: "Au-dessus des armoires" },
  lumierePlinthe: { titre: "Plinthe lumineuse sous les armoires du bas", valeurs: OUI_NON as Valeurs, defaut: "non", groupe: "mobilier", surface: "armoires", court: "Plinthe lumineuse" },
  lumiereInterieur: { titre: "Lumière dans les armoires vitrées et les tiroirs", valeurs: OUI_NON as Valeurs, defaut: "non", groupe: "mobilier", surface: "armoires", court: "Dans les armoires vitrées et les tiroirs" },
  interrupteurDel: { titre: "Commande de l'éclairage des armoires", valeurs: INTERRUPTEURS_DEL as Valeurs, defaut: "mural", groupe: "mobilier", surface: "armoires", court: "Commande" },
  // moulures (scene/moulures.ts, rendu/moulures3d.ts) : section « Moulures » du client ; défauts = rendu d'avant
  couronne: { titre: "Moulure couronne", valeurs: COURONNES as Valeurs, defaut: "aucune" },
  cacheLumiere: { titre: "Cache-lumière sous les armoires du haut", valeurs: CACHES_LUMIERE as Valeurs, defaut: "aucun" },
  plinthes: { titre: "Plinthes", valeurs: PLINTHES as Valeurs, defaut: "origine" },
  cadrages: { titre: "Cadrages des portes et fenêtres", valeurs: CADRAGES as Valeurs, defaut: "origine" },
  corbeaux: { titre: "Corbeaux sous le comptoir de l'îlot", valeurs: CORBEAUX as Valeurs, defaut: "aucun" },
  cantonniere: { titre: "Cantonnière au-dessus de l'évier", valeurs: CANTONNIERES as Valeurs, defaut: "aucune" },
  panneauxFin: { titre: "Panneaux de fin", valeurs: PANNEAUX_FIN as Valeurs, defaut: "aucun" },
  pilastres: { titre: "Pilastres de l'îlot", valeurs: PILASTRES as Valeurs, defaut: "non" },
  couleurMoulures: { titre: "Couleur des moulures d'armoires", valeurs: COULEURS_MOULURES as Valeurs, defaut: "armoires" },
  couleurPlinthes: { titre: "Couleur des plinthes et cadrages", valeurs: COULEURS_PLINTHES as Valeurs, defaut: "origine" },
  // fini du carreau (C4) : reflet de la glaçure ; « origine » = celui du carreau choisi (rendu d'avant)
  finiCarreauDosseret: { titre: "Fini du carreau (dosseret)", valeurs: FINIS_CARREAU as Valeurs, defaut: "origine", groupe: "ceramique", surface: "dosseret", court: "Fini du carreau" },
  finiCarreauPlancher: { titre: "Fini du carreau (plancher)", valeurs: FINIS_CARREAU as Valeurs, defaut: "origine", groupe: "ceramique", surface: "plancher", court: "Fini du carreau" },
  // évier, robinet et électroménagers (scene/equipements.ts) : sections « Évier et robinet » et « Électroménagers ».
  // Non offerts : rendu d'avant (plaque d'inox, robinet col de cygne au fini des poignées, électros en inox).
  typeEvier: { titre: "Type d'évier", valeurs: TYPES_EVIER as Valeurs, defaut: "simple", groupe: "equipements", surface: "evier", court: "Type" },
  poseEvier: { titre: "Pose de l'évier", valeurs: POSES_EVIER as Valeurs, defaut: "sousComptoir", groupe: "equipements", surface: "evier", court: "Pose" },
  couleurEvier: { titre: "Couleur de l'évier", valeurs: COULEURS_EVIER as Valeurs, defaut: "inox", groupe: "equipements", surface: "evier", court: "Couleur" },
  styleRobinet: { titre: "Style du robinet", valeurs: STYLES_ROBINET as Valeurs, defaut: "colDeCygne", groupe: "equipements", surface: "robinet", court: "Style" },
  finiRobinet: { titre: "Fini du robinet", valeurs: FINIS_ROBINET as Valeurs, defaut: "poignees", groupe: "equipements", surface: "robinet", court: "Fini" },
  finiElectros: { titre: "Fini des électroménagers", valeurs: FINIS_ELECTROS as Valeurs, defaut: "inox", groupe: "equipements", surface: "electros", court: "Fini" },
  // frigo et lave-vaisselle intégrés, chacun à part (scene/equipements.ts : integresDe) ; « panneauIntegre » du fini
  // reste compris (les deux intégrés) quand ces styles ne sont pas offerts
  frigoIntegre: { titre: "Frigo intégré", valeurs: FRIGO_INTEGRE as Valeurs, defaut: "non", groupe: "equipements", surface: "electros", court: "Frigo" },
  laveVaisselleIntegre: { titre: "Lave-vaisselle intégré", valeurs: LAVE_VAISSELLE_INTEGRE as Valeurs, defaut: "non", groupe: "equipements", surface: "electros", court: "Lave-vaisselle" },
  // gadgets de cuisine (lot 3, scene/gadgets.ts) : section « Gadgets » de la page client ; défauts = rendu d'avant
  ...STYLES_GADGETS,
} as const;
export type CleStyle = keyof typeof STYLES;
export const CLES_STYLES = Object.keys(STYLES) as CleStyle[];
/** Rôle de fini touché par chaque style (cadrage de la caméra, planche de matériaux). */
export const ROLE_DU_STYLE: Record<CleStyle, "murs" | "poignees" | "armoiresBas" | "dosseret" | "plancher" | "armoiresHaut" | "armoiresIlot" | "comptoir" | "ceramiqueDouche" | "plancherDouche"> = {
  finitionPeinture: "murs", formePoignees: "poignees", styleArmoires: "armoiresBas", poseDosseret: "dosseret", posePlancher: "plancher",
  formatDosseret: "dosseret", jointDosseret: "dosseret", largeurJointDosseret: "dosseret", hauteurDosseret: "dosseret",
  formatPlancher: "plancher", jointPlancher: "plancher", largeurJointPlancher: "plancher",
  styleArmoiresHaut: "armoiresHaut", styleArmoiresBas: "armoiresBas", styleArmoiresIlot: "armoiresIlot",
  // luminaires et tabourets : cadrage sur les comptoirs (îlot) ; encastrés et chaises : vue d'ensemble
  styleLuminaires: "comptoir", finiLuminaires: "comptoir", nombreLuminaires: "comptoir", encastres: "plancher",
  styleTabourets: "comptoir", finiTabourets: "comptoir", nombreTabourets: "comptoir", styleChaises: "plancher", finiChaises: "plancher",
  typeCoinBas: "armoiresBas", typeCoinHaut: "armoiresHaut",
  // salle de bain : douche → ses murs carrelés ; vanité → son comptoir ; le reste → vue d'ensemble
  entreeDouche: "plancherDouche", porteDouche: "ceramiqueDouche", drainDouche: "plancherDouche", nicheDouche: "ceramiqueDouche", hauteurNiche: "ceramiqueDouche",
  carrelageNiche: "ceramiqueDouche", bancDouche: "ceramiqueDouche",
  formatCeramiqueDouche: "ceramiqueDouche", poseCeramiqueDouche: "ceramiqueDouche", jointCeramiqueDouche: "ceramiqueDouche", largeurJointCeramiqueDouche: "ceramiqueDouche", finiCeramiqueDouche: "ceramiqueDouche",
  formatPlancherDouche: "plancherDouche", posePlancherDouche: "plancherDouche", jointPlancherDouche: "plancherDouche", largeurJointPlancherDouche: "plancherDouche",
  styleBain: "plancher", typeVanite: "comptoir", largeurVanite: "comptoir", vasqueVanite: "comptoir", miroirVanite: "comptoir", luminaireVanite: "comptoir",
  typeToilette: "plancher", accessoiresSdb: "plancher", finiRobinetterie: "plancher",
  lumiereSousHauts: "comptoir", temperatureDel: "comptoir", lumiereCorniche: "armoiresHaut", lumierePlinthe: "armoiresBas", lumiereInterieur: "armoiresHaut", interrupteurDel: "comptoir",
  couronne: "armoiresHaut", cacheLumiere: "armoiresHaut", plinthes: "plancher", cadrages: "murs", corbeaux: "armoiresIlot", cantonniere: "dosseret",
  panneauxFin: "armoiresBas", pilastres: "armoiresIlot", couleurMoulures: "armoiresHaut", couleurPlinthes: "plancher",
  finiCarreauDosseret: "dosseret", finiCarreauPlancher: "plancher",
  // évier, robinet, électros : cadrage sur les comptoirs
  typeEvier: "comptoir", poseEvier: "comptoir", couleurEvier: "comptoir", styleRobinet: "comptoir", finiRobinet: "comptoir", finiElectros: "armoiresBas", frigoIntegre: "armoiresHaut", laveVaisselleIntegre: "armoiresBas",
  ...ROLE_DES_GADGETS,
};

/** Style d'un gadget de cuisine (section « Gadgets » du client, scene/gadgets.ts). */
export function estStyleGadget(k: string): k is CleGadget {
  return (CLES_GADGETS as string[]).includes(k);
}

/** Styles de céramique d'une surface (format, pose, joint, largeur, fini du carreau). */
export const CLES_CERAMIQUE = {
  dosseret: { format: "formatDosseret", pose: "poseDosseret", joint: "jointDosseret", largeurJoint: "largeurJointDosseret", fini: "finiCarreauDosseret" },
  plancher: { format: "formatPlancher", pose: "posePlancher", joint: "jointPlancher", largeurJoint: "largeurJointPlancher", fini: "finiCarreauPlancher" },
  // salle de bain (C7) : murs et plancher de la douche (clé = rôle de fini) ; fini des murs de douche : finiCeramiqueDouche, à part
  ceramiqueDouche: { format: "formatCeramiqueDouche", pose: "poseCeramiqueDouche", joint: "jointCeramiqueDouche", largeurJoint: "largeurJointCeramiqueDouche" },
  plancherDouche: { format: "formatPlancherDouche", pose: "posePlancherDouche", joint: "jointPlancherDouche", largeurJoint: "largeurJointPlancherDouche" },
} as const satisfies Record<string, Record<string, CleStyle>>;

/** Surface de céramique (clé de CLES_CERAMIQUE = rôle de fini). */
export type SurfaceCeramique = keyof typeof CLES_CERAMIQUE;
export type SurfaceSdb = "douche" | "bain" | "vanite" | "accessoires";

export type GroupeStyle =
  | { groupe: "ceramique"; surface: SurfaceCeramique; court: string }
  | { groupe: "mobilier"; surface: "luminaires" | "tabourets" | "chaises" | "armoires"; court: string }
  | { groupe: "sdb"; surface: SurfaceSdb; court: string }
  | { groupe: "equipements"; surface: "evier" | "robinet" | "electros"; court: string };

/** Groupe d'un style sur la page client (« ceramique », « mobilier », « equipements » ou rien). */
export function groupeStyle(k: CleStyle): GroupeStyle | null {
  const d = STYLES[k] as { groupe?: GroupeStyle["groupe"]; surface?: string; court?: string };
  return d.groupe && d.surface ? ({ groupe: d.groupe, surface: d.surface, court: d.court ?? STYLES[k].titre } as GroupeStyle) : null;
}

/** Valeur permise d'un style, sinon son défaut (registre). */
export function valeurStyle(k: CleStyle, v: string | null | undefined): string {
  const def = STYLES[k];
  return v && def.valeurs.some((x) => x.cle === v) ? v : def.defaut;
}

export function rugositePeinture(f: string | undefined): number | null {
  return FINITIONS_PEINTURE.find((x) => x.cle === f)?.rugosite ?? null;
}

// Combinaisons format × pose impossibles (erreursCeramique) : déplacé dans scene/regles.ts (module des règles).
