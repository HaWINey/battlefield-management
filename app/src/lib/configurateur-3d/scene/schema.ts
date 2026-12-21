/**
 * Format de scène du configurateur 3D (`ConfigScene`, version 1).
 *
 * Une scène, ce sont des DONNÉES : Claude la crée et la modifie uniquement par des opérations sur ce
 * JSON (voir `operations.ts`). Le moteur (build/ → boîtes → three.js) ne code rien en dur.
 *
 * Conventions (pouces) :
 *  - plan : x vers la droite, y vers le bas de l'écran (vue de haut), z = hauteur depuis le plancher ;
 *  - un mur va de `de` à `a` ; la pièce est du côté de la normale n = (-dy, dx) (sens horaire à l'écran) ;
 *    l'épaisseur est posée de l'autre côté (extérieur) ;
 *  - un module « le long d'un mur » se place de `de` à `a` (distances depuis le début du mur) et avance
 *    dans la pièce sur sa profondeur ; sa face avant regarde la pièce ;
 *  - un module « libre » prend son emprise (x, y, w, d) dans le plan et sa face (`face`).
 *
 * Module PUR (aucun three.js) : utilisé par le serveur, les outils MCP et le navigateur.
 */

import { z } from "zod";
import { CLES_STYLES, STYLES, type CleStyle } from "./styles";
import { AMBIANCES_CLIENT, IDS_SECTIONS_REGLABLES } from "./sections";
import { AMENAGEMENTS_COIN, NIVEAUX_COIN, TYPES_COIN } from "./coins";
import { CLES_AMENAGEMENTS, normaliserAmenagements, type CleAmenagement } from "./amenagements";

export const VERSION_SCENE = 1 as const;

const num = z.number().finite();
const pos = num.nonnegative();
export const pointSchema = z.tuple([num, num]);
export type Point = z.infer<typeof pointSchema>;

/** Rôles de finis : changer un fini change TOUS les modules de ce rôle d'un coup. */
export const ROLES_FINIS = ["armoiresHaut", "armoiresBas", "comptoir", "dosseret", "poignees", "plancher", "murs", "mursAccent", "moulures", "armoiresIlot",
  // salle de bain (C7) : céramique des murs et du plancher de la douche, choisis à part du plancher de la pièce
  "ceramiqueDouche", "plancherDouche"] as const;
export type RoleFini = (typeof ROLES_FINIS)[number];

export const LIBELLES_ROLES: Record<RoleFini, string> = {
  armoiresHaut: "Armoires du haut",
  armoiresBas: "Armoires du bas et îlot",
  comptoir: "Comptoirs",
  dosseret: "Dosseret",
  poignees: "Poignées",
  plancher: "Plancher",
  murs: "Couleur des murs",
  mursAccent: "Mur d'accent",
  moulures: "Plinthes et cadrages",
  armoiresIlot: "Armoires de l'îlot",
  ceramiqueDouche: "Céramique des murs de douche",
  plancherDouche: "Plancher de douche",
};

/** Matériaux fixes (ne changent pas avec les finis du client). */
export const MATERIAUX_FIXES = [
  "inox", "noir", "bois", "verre", "verrePorte", "verreFonce", "table", "marche", "marcheDescend", "ceramique", "blanc",
  // salle de bain (C7) : miroir et finis de la robinetterie (style finiRobinetterie) ; aussi le robinet de l'évier
  "miroir", "metalChrome", "metalNoir", "metalNickel", "metalLaiton", "metalBronze",
  // évier et électros (scene/equipements-liste.ts) : chrome, laiton, bronze = métaux ci-dessus
  "noirMat", "granitNoir",
] as const;
export type MateriauFixe = (typeof MATERIAUX_FIXES)[number];
export const materiauSchema = z.enum([...ROLES_FINIS, ...MATERIAUX_FIXES]);
export type Materiau = z.infer<typeof materiauSchema>;

export const FAMILLES_FINIS = ["armoires", "comptoirs", "dosserets", "planchers", "quincaillerie", "peinture"] as const;
export type FamilleFini = (typeof FAMILLES_FINIS)[number];

export const TEXTURES = [
  "aucune", "quartz", "quartzBold", "zellige", "subway", "herring", "planks", "herringWood", "grain", "butcher",
  "concrete", "square", "largetile",
] as const;
export type TextureFini = (typeof TEXTURES)[number];

export const faceSchema = z.enum(["x+", "x-", "y+", "y-"]);
export type Face = z.infer<typeof faceSchema>;

/** Hauteur : un nombre de pouces, ou « plafond » (jusqu'au plafond depuis z). */
const hauteurSchema = z.union([pos, z.literal("plafond")]);

// ---------------------------------------------------------------- placement

const placementMur = {
  mur: z.string().min(1),
  /** Distance depuis le début du mur (po). */
  de: num,
  a: num,
  /** Distance entre la face du mur et l'arrière du module (po). */
  decalage: num.optional(),
};
const placementLibre = {
  x: num,
  y: num,
  w: pos,
  d: pos,
  face: faceSchema.optional(),
};

/** Champs communs à tous les modules. */
const commun = {
  id: z.string().min(1).optional(),
  /** Hauteur de départ (po) depuis le plancher. */
  z: num.optional(),
  /** Matériau à la place de celui du module (ex. un meuble aux couleurs des armoires du haut). */
  materiau: materiauSchema.optional(),
};

function moduleMural<T extends string, S extends z.ZodRawShape>(type: T, extra: S) {
  return z.object({ type: z.literal(type), ...commun, ...placementMur, profondeur: pos.optional(), ...extra }).strict();
}
function moduleLibre<T extends string, S extends z.ZodRawShape>(type: T, extra: S) {
  return z.object({ type: z.literal(type), ...commun, ...placementLibre, ...extra }).strict();
}
/** Les modules d'armoires acceptent les deux placements. */
function moduleDouble<T extends string, S extends z.ZodRawShape>(type: T, extra: S) {
  return [moduleMural(type, extra), moduleLibre(type, extra)] as const;
}

/**
 * Banc de tiroirs : chaque colonne (`portes` = nombre de colonnes, défaut une par 20 po) devient N tiroirs empilés (2 à 5),
 * le plus mince en haut (3 = environ 6, 10 et 12 po). Remplace la porte et le tiroir du haut.
 */
const tiroirsSchema = z.number().int().min(2).max(5).optional();

const optArmoire = {
  hauteur: hauteurSchema.optional(),
  vitree: z.boolean().optional(),
  sansPortes: z.boolean().optional(),
  /** Nombre de portes (défaut : une par 20 po environ). */
  portes: z.number().int().min(1).max(12).optional(),
  /** Aménagements intérieurs posés dans le plan (scene/amenagements.ts) ; le client peut les changer (choix.amenagements). */
  amenagements: z.array(z.enum(CLES_AMENAGEMENTS)).max(4).optional(),
};

export const ARMOIRES = [
  ...moduleDouble("armoireBas", { ...optArmoire, comptoir: z.boolean().optional(), tiroir: z.boolean().optional(), tiroirs: tiroirsSchema }),
  ...moduleDouble("armoireHaut", optArmoire),
  ...moduleDouble("armoireJusquauComptoir", optArmoire),
  // colonne : `electro` = niche(s) d'électro à hauteur réelle (build/placement.ts : micro-ondes ~54 po, four ~30 po,
  // four + micro) ; `zElectro` = bas de l'électro du bas ; les portes se découpent autour (tiroirs ou porte dessous,
  // portes au-dessus)
  ...moduleDouble("colonne", { ...optArmoire, electro: z.enum(["microOndes", "four", "fourMicro"]).optional(), zElectro: pos.optional() }),
  // porte : battantes (défaut, rendu d'origine), relevante ou à rideau (gadget G4, scene/gadgets.ts)
  ...moduleDouble("garageElectros", { porte: z.enum(["portes", "relevante", "rideau"]).optional() }),
  ...moduleDouble("cellier", { hauteur: hauteurSchema.optional() }),
  ...moduleDouble("tablettes", { niveaux: z.array(num).min(1).max(12).optional() }),
  ...moduleDouble("frigoEncastre", {
    hauteurFrigo: pos.optional(),
    /** Panneau pleine hauteur à la fin (côté `a`) du frigo. */
    panneauFin: z.boolean().optional(),
    panneauDebut: z.boolean().optional(),
    /** Retour du panneau au-dessus du frigo, côté début. */
    retourDebut: z.boolean().optional(),
    profondeurArmoire: pos.optional(),
  }),
  ...moduleDouble("plaqueEtFour", { four: z.boolean().optional() }),
  ...moduleDouble("cuisiniere", {}),
  // hottes (build/placement.ts) : bas à `degagement` po au-dessus de la cuisson (défaut 30, permis 28 à 36) ; l'armoire du
  // haut au-dessus se raccourcit d'elle-même (bas = dessus de la hotte) ; `z` donné = bas imposé (vérifié)
  ...moduleDouble("hotteCheminee", { style: z.enum(["inox", "habillee", "platre"]).optional(), largeurHotte: pos.optional(), degagement: z.number().min(28).max(36).optional() }),
  ...moduleDouble("hotteEncastree", { degagement: z.number().min(28).max(36).optional() }),
  ...moduleDouble("microHotte", { degagement: z.number().min(28).max(36).optional(), hauteur: z.number().min(12).max(20).optional() }),
  ...moduleDouble("evier", {}),
  ...moduleDouble("laveVaisselle", {}),
  ...moduleDouble("dosseret", { z1: num.optional() }),
  ...moduleDouble("buffet", { vitree: z.boolean().optional(), profondeurHaut: pos.optional() }),
  ...moduleDouble("portesCoulissantes", { panneaux: z.number().int().min(2).max(8).optional() }),
  ...moduleDouble("toilette", {}),
  // vanité : `meuble` = vraie vanité de salle de bain (caisson aux portes des armoires, vasques, miroir, luminaire :
  // build/sdb.ts) ; absent = bloc d'origine
  ...moduleDouble("vanite", { meuble: z.boolean().optional() }),
  // salle de bain (C7, build/sdb.ts) : bain (encastré en alcôve ou autoportant selon le style styleBain) ; accessoires
  // (barre à serviettes, crochets) posés sur le pan de mur donné
  ...moduleDouble("bain", {}),
  moduleMural("accessoiresSdb", {}),
  // gadgets qu'on pose (scene/gadgets.ts) : cellier / frigo à boissons sous le comptoir (15 ou 24 po), tiroir
  // micro-ondes ou réchaud (24 ou 30 po) sous le comptoir, station café posée sur le comptoir
  ...moduleDouble("refroidisseur", { genre: z.enum(["vin", "boissons"]).optional(), comptoir: z.boolean().optional() }),
  ...moduleDouble("tiroirElectro", { genre: z.enum(["microOndes", "rechaud"]).optional(), comptoir: z.boolean().optional() }),
  ...moduleDouble("stationCafe", { hauteur: hauteurSchema.optional() }),
] as const;

const positionSchema = z.tuple([num, num]);

export const LIBRES = [
  moduleLibre("ilot", {
    /** Débord du comptoir à l'arrière (côté des tabourets). */
    debord: pos.optional(),
    /** Débord du comptoir sur les côtés. */
    debordLateral: pos.optional(),
    panneaux: z.boolean().optional(),
    /** Caissons aussi du côté des tabourets (profondeur). */
    doubleFace: pos.optional(),
    hauteur: pos.optional(),
    /** Colonnes de façades (défaut : une par 20 po) ; avec `tiroirs`, un banc de tiroirs par colonne. */
    portes: z.number().int().min(1).max(12).optional(),
    tiroirs: tiroirsSchema,
  }),
  moduleLibre("peninsule", {
    debord: pos.optional(),
    debordLateral: pos.optional(),
    panneaux: z.boolean().optional(),
    hauteur: pos.optional(),
    portes: z.number().int().min(1).max(12).optional(),
    tiroirs: tiroirsSchema,
  }),
  moduleLibre("table", { chaises: z.number().int().min(0).max(16).optional(), hauteur: pos.optional() }),
  z.object({ type: z.literal("tabourets"), ...commun, positions: z.array(positionSchema).min(1).max(12), hauteurAssise: pos.optional() }).strict(),
  z.object({ type: z.literal("luminaires"), ...commun, positions: z.array(positionSchema).min(1).max(12), hauteurBas: pos.optional() }).strict(),
  z.object({
    type: z.literal("escalier"),
    ...commun,
    depart: positionSchema,
    direction: faceSchema,
    largeur: pos,
    marches: z.number().int().min(1).max(30),
    giron: pos.optional(),
    contremarche: pos.optional(),
    sens: z.enum(["monte", "descend"]),
    /** Décalage latéral : l'escalier part vers la droite (défaut) ou la gauche de sa direction. */
    cote: z.enum(["droite", "gauche"]).optional(),
  }).strict(),
  // armoire de coin (scene/coins.ts) : entre `mur` et `murCoin`, longueur le long de `mur`, longueurCoin le long de `murCoin`
  z.object({
    type: z.literal("armoireCoin"),
    ...commun,
    mur: z.string().min(1),
    murCoin: z.string().min(1),
    niveau: z.enum(NIVEAUX_COIN).optional(),
    coin: z.enum(TYPES_COIN),
    longueur: pos.optional(),
    longueurCoin: pos.optional(),
    profondeur: pos.optional(),
    hauteur: hauteurSchema.optional(),
    amenagement: z.enum(AMENAGEMENTS_COIN).optional(),
    /** Aveugle : remplissage côté coin (défaut 3 po). */
    remplissage: pos.optional(),
    comptoir: z.boolean().optional(),
    tiroir: z.boolean().optional(),
  }).strict(),
  // douche en céramique (C7, build/sdb.ts) : emprise (x, y, w, d), côté ouvert = `face` ; murs carrelés pleine hauteur
  // sur les trois autres côtés (muret ajouté là où la pièce n'a pas de mur), porte, niches, banc, drain selon les styles
  moduleLibre("douche", {}),
  z.object({
    type: z.literal("dalle"),
    ...commun,
    polygone: z.array(pointSchema).min(3).max(64),
    materiau: materiauSchema.optional(),
    epaisseur: pos.optional(),
  }).strict(),
  z.object({
    type: z.literal("boite"),
    ...commun,
    x: num, y: num, w: pos, d: pos, h: pos,
    materiau: materiauSchema,
    /** Rotation autour de l'axe vertical, en degrés. */
    rotation: num.optional(),
    /** Porte d'armoire shaker sur cette face. */
    portes: faceSchema.optional(),
  }).strict(),
] as const;

export const moduleSchema = z.union([...ARMOIRES, ...LIBRES]);
export type Module = z.infer<typeof moduleSchema>;
export type TypeModule = Module["type"];

/** Modules qui occupent l'espace (comptent pour les chevauchements et les dégagements). */
export const MODULES_SOLIDES: ReadonlySet<TypeModule> = new Set<TypeModule>([
  "armoireBas", "colonne", "garageElectros", "cellier", "frigoEncastre", "plaqueEtFour", "cuisiniere", "laveVaisselle",
  "buffet", "portesCoulissantes", "ilot", "peninsule", "toilette", "vanite", "table", "armoireJusquauComptoir", "armoireCoin", "douche", "bain",
  "refroidisseur", "tiroirElectro", "stationCafe",
]);

// ---------------------------------------------------------------- coquille

export const ouvertureSchema = z.object({
  type: z.enum(["fenetre", "passage", "porte"]),
  /** Distance depuis le début du mur (po). */
  debut: pos,
  largeur: pos.min(1),
  /** Hauteur du bas de l'ouverture (allège d'une fenêtre). */
  allege: pos.optional(),
  hauteur: pos.min(1),
  /** Porte fermée : matériau du panneau (défaut : blanc). */
  materiau: materiauSchema.optional(),
}).strict();
export type Ouverture = z.infer<typeof ouvertureSchema>;

export const murSchema = z.object({
  id: z.string().min(1),
  de: pointSchema,
  a: pointSchema,
  epaisseur: pos.optional(),
  /** Bas du mur (négatif = descend sous le plancher, ex. cage d'escalier). */
  z0: num.optional(),
  /** Haut du mur (défaut : le plafond). */
  z1: num.optional(),
  ouvertures: z.array(ouvertureSchema).max(20).optional(),
  /** Prolonger les bouts de l'épaisseur pour fermer les coins (défaut : vrai). */
  prolonger: z.boolean().optional(),
  /** Mesure « à confirmer » (dessinée en pointillé dans l'éditeur). */
  aConfirmer: z.boolean().optional(),
  /** Mur d'accent : peint avec le fini du rôle « mursAccent » (sinon la couleur des murs). */
  accent: z.boolean().optional(),
  /** Nom montré au client (« Mur derrière la table »). */
  nom: z.string().max(80).optional(),
  /** Le client peut choisir la couleur de CE mur (section « Couleur par mur »). */
  couleurModifiable: z.boolean().optional(),
  /** Couleur de peinture propre à ce mur (clé du catalogue « peinture ») ; sinon la couleur des murs ou de l'accent. */
  couleur: z.string().optional(),
  /** Plinthes et cadrages sur ce mur (défaut : vrai). */
  moulures: z.boolean().optional(),
}).strict();
export type Mur = z.infer<typeof murSchema>;

export const pieceSchema = z.object({
  id: z.string().min(1),
  nom: z.string().min(1),
  polygone: z.array(pointSchema).min(3).max(64),
  plancher: materiauSchema.optional(),
  /** Pièce voisine montrée pour le contexte seulement. */
  contexte: z.boolean().optional(),
}).strict();
export type Piece = z.infer<typeof pieceSchema>;

// ---------------------------------------------------------------- options

export const varianteSchema = z.object({
  id: z.string().min(1),
  titre: z.string().min(1),
  modules: z.array(moduleSchema).max(200),
  /** Murs propres à cette variante (ex. un garde-manger fermé qui disparaît avec des portes coulissantes). */
  murs: z.array(murSchema).max(40).optional(),
}).strict();
export type Variante = z.infer<typeof varianteSchema>;

export const zoneSchema = z.object({
  id: z.string().min(1),
  titre: z.string().min(1),
  visibleClient: z.boolean().optional(),
  ordre: z.number().int().optional(),
  /** Modules communs à toutes les variantes. */
  base: z.array(moduleSchema).max(200).optional(),
  variantes: z.array(varianteSchema).max(20).optional(),
  defaut: z.string().optional(),
  /** Note montrée sous les options (client). */
  note: z.string().max(400).optional(),
}).strict();
export type Zone = z.infer<typeof zoneSchema>;

export const finiRoleSchema = z.object({
  catalogue: z.enum(FAMILLES_FINIS),
  defaut: z.string().min(1),
  /** Clés offertes au client (défaut : tout le catalogue de la famille, visible au client). */
  offerts: z.array(z.string().min(1)).max(60).optional(),
  /** Libellé à la place du libellé du rôle. */
  titre: z.string().optional(),
  /** Zones qui suivent ce fini (information pour le client : « l'îlot suit le bas »). */
  inclut: z.array(z.string()).optional(),
  visibleClient: z.boolean().optional(),
}).strict();
export type FiniRole = z.infer<typeof finiRoleSchema>;

export const MODES_MURS = ["plein", "coupes", "caches", "auto"] as const;
export type ModeMurs = (typeof MODES_MURS)[number];

export const vueSchema = z.object({
  id: z.string().min(1),
  titre: z.string().min(1),
  /** Point visé, en coordonnées du plan : [x, y, hauteur]. */
  cible: z.tuple([num, num, num]),
  distance: pos.min(1),
  /** Angle horizontal (radians, 0 = la caméra regarde vers -y, depuis le bas du plan). */
  theta: num,
  /** Angle depuis la verticale (radians, petit = vue de haut). */
  phi: num,
  murs: z.enum(MODES_MURS).optional(),
  visibleClient: z.boolean().optional(),
}).strict();
export type Vue = z.infer<typeof vueSchema>;

/** Style offert : défaut parmi les valeurs du registre (scene/styles.ts) et visibilité pour le client. */
function styleSchema(k: CleStyle) {
  const cles = STYLES[k].valeurs.map((x) => x.cle) as [string, ...string[]];
  // offertes : valeurs offertes au client (défaut : toutes celles du registre) — réglages de l'entreprise
  return z.object({ defaut: z.enum(cles), visibleClient: z.boolean().optional(), offertes: z.array(z.enum(cles)).min(1).max(40).optional() }).strict().optional();
}

export const configSceneSchema = z.object({
  version: z.literal(VERSION_SCENE),
  unite: z.literal("po"),
  plafond: pos.min(48).max(240),
  pieces: z.array(pieceSchema).max(30),
  murs: z.array(murSchema).max(200),
  elementsFixes: z.array(moduleSchema).max(400),
  zones: z.array(zoneSchema).max(40),
  finis: z.record(z.enum(ROLES_FINIS), finiRoleSchema),
  /** Styles (finition de peinture, poignées, portes, poses) : défaut et visibilité pour le client. */
  styles: z.object({
    finitionPeinture: styleSchema("finitionPeinture"),
    formePoignees: styleSchema("formePoignees"),
    styleArmoires: styleSchema("styleArmoires"),
    poseDosseret: styleSchema("poseDosseret"),
    posePlancher: styleSchema("posePlancher"),
    formatDosseret: styleSchema("formatDosseret"),
    jointDosseret: styleSchema("jointDosseret"),
    largeurJointDosseret: styleSchema("largeurJointDosseret"),
    hauteurDosseret: styleSchema("hauteurDosseret"),
    formatPlancher: styleSchema("formatPlancher"),
    jointPlancher: styleSchema("jointPlancher"),
    largeurJointPlancher: styleSchema("largeurJointPlancher"),
    styleArmoiresHaut: styleSchema("styleArmoiresHaut"),
    styleArmoiresBas: styleSchema("styleArmoiresBas"),
    styleArmoiresIlot: styleSchema("styleArmoiresIlot"),
    styleLuminaires: styleSchema("styleLuminaires"),
    finiLuminaires: styleSchema("finiLuminaires"),
    nombreLuminaires: styleSchema("nombreLuminaires"),
    encastres: styleSchema("encastres"),
    styleTabourets: styleSchema("styleTabourets"),
    finiTabourets: styleSchema("finiTabourets"),
    nombreTabourets: styleSchema("nombreTabourets"),
    styleChaises: styleSchema("styleChaises"),
    finiChaises: styleSchema("finiChaises"),
    typeCoinBas: styleSchema("typeCoinBas"),
    typeCoinHaut: styleSchema("typeCoinHaut"),
    // salle de bain (C7)
    entreeDouche: styleSchema("entreeDouche"),
    porteDouche: styleSchema("porteDouche"),
    drainDouche: styleSchema("drainDouche"),
    nicheDouche: styleSchema("nicheDouche"),
    hauteurNiche: styleSchema("hauteurNiche"),
    carrelageNiche: styleSchema("carrelageNiche"),
    bancDouche: styleSchema("bancDouche"),
    formatCeramiqueDouche: styleSchema("formatCeramiqueDouche"),
    poseCeramiqueDouche: styleSchema("poseCeramiqueDouche"),
    jointCeramiqueDouche: styleSchema("jointCeramiqueDouche"),
    largeurJointCeramiqueDouche: styleSchema("largeurJointCeramiqueDouche"),
    finiCeramiqueDouche: styleSchema("finiCeramiqueDouche"),
    formatPlancherDouche: styleSchema("formatPlancherDouche"),
    posePlancherDouche: styleSchema("posePlancherDouche"),
    jointPlancherDouche: styleSchema("jointPlancherDouche"),
    largeurJointPlancherDouche: styleSchema("largeurJointPlancherDouche"),
    styleBain: styleSchema("styleBain"),
    typeVanite: styleSchema("typeVanite"),
    largeurVanite: styleSchema("largeurVanite"),
    vasqueVanite: styleSchema("vasqueVanite"),
    miroirVanite: styleSchema("miroirVanite"),
    luminaireVanite: styleSchema("luminaireVanite"),
    typeToilette: styleSchema("typeToilette"),
    accessoiresSdb: styleSchema("accessoiresSdb"),
    finiRobinetterie: styleSchema("finiRobinetterie"),
    lumiereSousHauts: styleSchema("lumiereSousHauts"),
    temperatureDel: styleSchema("temperatureDel"),
    lumiereCorniche: styleSchema("lumiereCorniche"),
    lumierePlinthe: styleSchema("lumierePlinthe"),
    lumiereInterieur: styleSchema("lumiereInterieur"),
    interrupteurDel: styleSchema("interrupteurDel"),
    couronne: styleSchema("couronne"),
    cacheLumiere: styleSchema("cacheLumiere"),
    plinthes: styleSchema("plinthes"),
    cadrages: styleSchema("cadrages"),
    corbeaux: styleSchema("corbeaux"),
    cantonniere: styleSchema("cantonniere"),
    panneauxFin: styleSchema("panneauxFin"),
    pilastres: styleSchema("pilastres"),
    couleurMoulures: styleSchema("couleurMoulures"),
    couleurPlinthes: styleSchema("couleurPlinthes"),
    finiCarreauDosseret: styleSchema("finiCarreauDosseret"),
    finiCarreauPlancher: styleSchema("finiCarreauPlancher"),
    typeEvier: styleSchema("typeEvier"),
    poseEvier: styleSchema("poseEvier"),
    couleurEvier: styleSchema("couleurEvier"),
    styleRobinet: styleSchema("styleRobinet"),
    finiRobinet: styleSchema("finiRobinet"),
    finiElectros: styleSchema("finiElectros"),
    frigoIntegre: styleSchema("frigoIntegre"),
    laveVaisselleIntegre: styleSchema("laveVaisselleIntegre"),
    // gadgets de cuisine (scene/gadgets-liste.ts)
    potFiller: styleSchema("potFiller"),
    prisesIlot: styleSchema("prisesIlot"),
    tiroirRecharge: styleSchema("tiroirRecharge"),
    porteGarage: styleSchema("porteGarage"),
    tiroirElectro: styleSchema("tiroirElectro"),
    refroidisseur: styleSchema("refroidisseur"),
    robinetSansContact: styleSchema("robinetSansContact"),
    robinetAppoint: styleSchema("robinetAppoint"),
    evierAtelier: styleSchema("evierAtelier"),
    barrePrises: styleSchema("barrePrises"),
    savon: styleSchema("savon"),
    broyeur: styleSchema("broyeur"),
  }).strict().optional(),
  /**
   * Aménagements intérieurs offerts au client (scene/amenagements.ts) : absent = rien d'offert (configurateurs d'avant) ;
   * `offerts` absent = tous. Choisis PAR ARMOIRE (choix.amenagements).
   */
  amenagements: z.object({ offerts: z.array(z.enum(CLES_AMENAGEMENTS)).max(CLES_AMENAGEMENTS.length).optional(), visibleClient: z.boolean().optional() }).strict().optional(),
  /** Règles « de goût » désactivées pour cette scène (scene/regles.ts ; posé à la création selon les réglages de l'entreprise). */
  regles: z.object({ desactivees: z.array(z.string().min(1)).max(40) }).strict().optional(),
  vues: z.array(vueSchema).max(12),
  client: z.object({
    titre: z.string().min(1).max(120),
    sousTitre: z.string().max(120).optional(),
    intro: z.string().max(1000).optional(),
    contact: z.string().max(120).optional(),
    /** Vue montrée à l'ouverture de la page client (id d'une vue visible au client ; défaut : la première). */
    vueDepart: z.string().min(1).optional(),
    /** Ambiance à l'ouverture (défaut : jour). */
    ambiance: z.enum(AMBIANCES_CLIENT).optional(),
    /**
     * Menu du client (accordéon) : sections dans l'ordre voulu, ouvertes au départ ou masquées. Sections absentes de la
     * liste : après, dans l'ordre standard. Absent : ordre standard, la première section ouverte (scene/menu-client.ts).
     */
    sections: z.array(z.object({ id: z.enum(IDS_SECTIONS_REGLABLES), ouverte: z.boolean().optional(), masquee: z.boolean().optional() }).strict()).max(IDS_SECTIONS_REGLABLES.length).optional(),
  }).strict(),
}).strict();
export type ConfigScene = z.infer<typeof configSceneSchema>;

/** Choix courants : une variante par zone, un fini par rôle. */
export interface Choix {
  variantes: Record<string, string>;
  finis: Partial<Record<RoleFini, string>>;
  /** Couleur choisie pour un mur « couleurModifiable » : { murId: clé de peinture }. */
  murs?: Record<string, string>;
  /** Styles choisis : { finitionPeinture: "velours", formePoignees: "bouton", styleArmoires: "plat", poseDosseret: "chevrons" }. */
  styles?: Partial<Record<CleStyle, string>>;
  /** Aménagements intérieurs PAR ARMOIRE : { idModule: [clés] } = liste complète de l'armoire (remplace celle du plan). */
  amenagements?: Record<string, CleAmenagement[]>;
}

/** Choix par défaut de la scène. */
export function choixParDefaut(scene: ConfigScene): Choix {
  const variantes: Record<string, string> = {};
  for (const zne of scene.zones) {
    const v = zne.variantes ?? [];
    if (v.length) variantes[zne.id] = zne.defaut && v.some((x) => x.id === zne.defaut) ? zne.defaut : v[0].id;
  }
  const finis: Partial<Record<RoleFini, string>> = {};
  for (const [role, f] of Object.entries(scene.finis) as [RoleFini, FiniRole][]) finis[role] = f.defaut;
  const styles: Partial<Record<CleStyle, string>> = {};
  for (const k of CLES_STYLES) if (scene.styles?.[k]) styles[k] = scene.styles[k]!.defaut;
  return { variantes, finis, ...(Object.keys(styles).length ? { styles } : {}) };
}

/** Fusionne des choix partiels avec ceux par défaut (clés inconnues ignorées). */
export function completerChoix(scene: ConfigScene, partiel?: Partial<Choix> | null): Choix {
  const base = choixParDefaut(scene);
  for (const [zid, vid] of Object.entries(partiel?.variantes ?? {})) {
    const zne = scene.zones.find((x) => x.id === zid);
    if (zne?.variantes?.some((v) => v.id === vid)) base.variantes[zid] = vid;
  }
  for (const [role, cle] of Object.entries(partiel?.finis ?? {})) {
    if ((ROLES_FINIS as readonly string[]).includes(role) && typeof cle === "string" && cle) base.finis[role as RoleFini] = cle;
  }
  const modifiables = new Set(tousLesMurs(scene).filter((m) => m.couleurModifiable).map((m) => m.id));
  for (const [id, cle] of Object.entries(partiel?.murs ?? {})) {
    if (modifiables.has(id) && typeof cle === "string" && cle) (base.murs ??= {})[id] = cle;
  }
  for (const [k, v] of Object.entries(partiel?.styles ?? {})) {
    const def = STYLES[k as CleStyle];
    if (def && scene.styles?.[k as CleStyle] && def.valeurs.some((x) => x.cle === v)) (base.styles ??= {})[k as CleStyle] = v as string;
  }
  for (const [id, liste] of Object.entries(partiel?.amenagements ?? {})) {
    if (typeof id === "string" && id && Array.isArray(liste)) (base.amenagements ??= {})[id] = normaliserAmenagements(liste);
  }
  return base;
}

/** Murs de la coquille et des variantes (sans doublon d'id). */
export function tousLesMurs(scene: Pick<ConfigScene, "murs" | "zones">): Mur[] {
  const vus = new Map<string, Mur>();
  for (const m of [...scene.murs, ...scene.zones.flatMap((z) => (z.variantes ?? []).flatMap((v) => v.murs ?? []))]) if (!vus.has(m.id)) vus.set(m.id, m);
  return [...vus.values()];
}
