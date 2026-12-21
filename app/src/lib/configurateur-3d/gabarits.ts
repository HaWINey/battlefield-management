/**
 * Gabarits intégrés (offerts à toutes les organisations, en plus de leurs gabarits enregistrés) : point de départ
 * d'un configurateur quand la pièce ressemble à un cas courant. Les dimensions se corrigent ensuite par notes.
 * Module PUR.
 */

import { MOULURES_OFFERTES_DEFAUT } from "./scene/moulures-liste";
import { FINIS_DEFAUT } from "./depuis-fiche";
import type { ConfigScene, Module, Mur, Zone } from "./scene/schema";
import { vuesParDefaut } from "./scene/vues";

export const PREFIXE_INTEGRE = "integre:";

/** Coquille rectangulaire : 4 murs en sens horaire, origine en haut à gauche. */
function boite(L: number, P: number, ouvertures: Partial<Record<"haut" | "droite" | "bas" | "gauche", Mur["ouvertures"]>> = {}): Mur[] {
  return [
    { id: "m-haut", de: [0, 0], a: [L, 0], ...(ouvertures.haut ? { ouvertures: ouvertures.haut } : {}) },
    { id: "m-droite", de: [L, 0], a: [L, P], ...(ouvertures.droite ? { ouvertures: ouvertures.droite } : {}) },
    { id: "m-bas", de: [L, P], a: [0, P], ...(ouvertures.bas ? { ouvertures: ouvertures.bas } : {}) },
    { id: "m-gauche", de: [0, P], a: [0, 0], ...(ouvertures.gauche ? { ouvertures: ouvertures.gauche } : {}) },
  ];
}

function scene(titre: string, L: number, P: number, murs: Mur[], fixes: Module[], zones: Zone[], piece = "Cuisine"): ConfigScene {
  const pieces = [{ id: "piece", nom: piece, polygone: [[0, 0], [L, 0], [L, P], [0, P]] as [number, number][], plancher: (piece === "Salle de bain" ? "ceramique" : "plancher") as "plancher" }];
  const vues = vuesParDefaut({ pieces, murs });
  return {
    version: 1, unite: "po", plafond: 96, pieces, murs, elementsFixes: fixes, zones,
    styles: { finitionPeinture: { defaut: "velours" }, formePoignees: { defaut: "barre" }, styleArmoires: { defaut: "shaker" }, poseDosseret: { defaut: "origine" }, posePlancher: { defaut: "origine" },
      formatDosseret: { defaut: "origine" }, jointDosseret: { defaut: "assorti" }, largeurJointDosseret: { defaut: "origine" }, hauteurDosseret: { defaut: "origine" },
      formatPlancher: { defaut: "origine" }, jointPlancher: { defaut: "assorti" }, largeurJointPlancher: { defaut: "origine" },
      styleLuminaires: { defaut: "globe" }, finiLuminaires: { defaut: "noir" }, nombreLuminaires: { defaut: "origine" }, encastres: { defaut: "non" },
      styleTabourets: { defaut: "classique" }, finiTabourets: { defaut: "naturel" }, nombreTabourets: { defaut: "origine" }, styleChaises: { defaut: "classique" }, finiChaises: { defaut: "naturel" },
      // éclairage des armoires (scene/eclairage-armoires.ts) : défauts = rendu d'avant
      lumiereSousHauts: { defaut: "ruban" }, temperatureDel: { defaut: "3000" }, lumiereCorniche: { defaut: "non" }, lumierePlinthe: { defaut: "non" }, lumiereInterieur: { defaut: "non" }, interrupteurDel: { defaut: "mural" },
      ...MOULURES_OFFERTES_DEFAUT,
      // type d'armoire de coin : montré au client seulement si le plan a une armoire de coin (scene/client.ts)
      typeCoinBas: { defaut: "origine" }, typeCoinHaut: { defaut: "origine" },
      // fini du carreau, évier, robinet, électros (2026-12-04) : défauts = rendu du carreau, évier simple inox, col de cygne
      finiCarreauDosseret: { defaut: "origine" }, finiCarreauPlancher: { defaut: "origine" },
      typeEvier: { defaut: "simple" }, poseEvier: { defaut: "sousComptoir" }, couleurEvier: { defaut: "inox" },
      styleRobinet: { defaut: "colDeCygne" }, finiRobinet: { defaut: "poignees" }, finiElectros: { defaut: "inox" } },

    finis: piece === "Salle de bain"
      ? { ...FINIS_DEFAUT, plancher: { catalogue: "planchers", defaut: "ceramique-effet-beton" }, dosseret: { catalogue: "dosserets", defaut: "grands-carreaux-effet-beton", titre: "Céramique murale" } }
      : FINIS_DEFAUT,
    vues: [{ id: "piece", titre: piece, cible: [L / 2, 10, 42], distance: Math.max(L, P) * 1.5 + 60, theta: 0.1, phi: 1.25 }, ...vues],
    client: { titre: `Votre ${piece.toLowerCase()}`, sousTitre: `Votre projet de ${piece.toLowerCase()}` },
  };
}

const hautsOuTablettes = (mur: string, de: number, a: number): Zone => ({
  id: `dessus-${mur}`, titre: "Au-dessus du comptoir", visibleClient: true, ordre: 2, defaut: "armoires",
  variantes: [
    { id: "armoires", titre: "Armoires du haut", modules: [{ type: "armoireHaut", id: `hauts-${mur}`, mur, de, a }] },
    { id: "plafond", titre: "Armoires du haut jusqu'au plafond", modules: [{ type: "armoireHaut", id: `hauts-${mur}`, mur, de, a, hauteur: "plafond" }] },
    { id: "tablettes", titre: "Tablettes ouvertes en bois", modules: [{ type: "tablettes", id: `tab-${mur}`, mur, de, a }] },
  ],
});

const cuisson = (mur: string, de: number): Zone => ({
  id: "cuisson", titre: "Cuisson", visibleClient: true, ordre: 3, defaut: "plaque",
  base: [{ type: "hotteCheminee", id: "hotte", mur, de, a: de + 30, profondeur: 20, style: "inox" }],
  variantes: [
    { id: "plaque", titre: "Plaque à induction et four intégré", modules: [{ type: "plaqueEtFour", id: "cuisson", mur, de, a: de + 30 }] },
    { id: "cuisiniere", titre: "Cuisinière", modules: [{ type: "cuisiniere", id: "cuisson", mur, de, a: de + 30 }] },
  ],
});

function cuisineL(): ConfigScene {
  const L = 180, P = 160;
  const murs = boite(L, P, { haut: [{ type: "fenetre", debut: 70, largeur: 40, allege: 42, hauteur: 40 }], bas: [{ type: "passage", debut: 20, largeur: 36, hauteur: 82 }] });
  const fixes: Module[] = [
    { type: "armoireBas", id: "bas-1", mur: "m-haut", de: 0, a: 40 },
    { type: "armoireBas", id: "bas-evier", mur: "m-haut", de: 70, a: 106 },
    { type: "evier", id: "evier", mur: "m-haut", de: 70, a: 106 },
    { type: "laveVaisselle", id: "lv", mur: "m-haut", de: 106, a: 130 },
    { type: "armoireBas", id: "bas-coin", mur: "m-haut", de: 130, a: 144 },
    // armoire de coin (scene/coins.ts) : carrousel 36 × 36 entre les deux murs
    { type: "armoireCoin", id: "coin-bas", mur: "m-haut", murCoin: "m-droite", coin: "carrousel" },
    { type: "dosseret", id: "dosseret-haut", mur: "m-haut", de: 0, a: 180 },
    { type: "armoireBas", id: "bas-droite", mur: "m-droite", de: 36, a: 90 },
    { type: "dosseret", id: "dosseret-droite", mur: "m-droite", de: 0, a: 90 },
    { type: "frigoEncastre", id: "frigo", mur: "m-droite", de: 92, a: 128, panneauFin: true },
  ];
  const zones: Zone[] = [
    { ...hautsOuTablettes("m-haut", 0, 40), id: "dessus-gauche", titre: "Au-dessus du comptoir (gauche de la fenêtre)" },
    cuisson("m-haut", 40),
    { id: "ilot", titre: "Îlot", visibleClient: true, ordre: 1, defaut: "std", variantes: [
      { id: "std", titre: "Îlot avec 3 tabourets", modules: [{ type: "ilot", id: "ilot", x: 45, y: 72, w: 72, d: 24, face: "y-" }, { type: "tabourets", id: "tabourets", positions: [[50, 112], [74, 112], [98, 112]] }] },
      { id: "sans", titre: "Pas d'îlot (table de cuisine)", modules: [{ type: "table", id: "table", x: 55, y: 80, w: 60, d: 36, chaises: 4 }] },
    ] },
  ];
  return scene("Cuisine en L + îlot", L, P, murs, fixes, zones);
}

function cuisineU(): ConfigScene {
  const L = 144, P = 150;
  const murs = boite(L, P, { haut: [{ type: "fenetre", debut: 52, largeur: 40, allege: 42, hauteur: 40 }], bas: [{ type: "passage", debut: 54, largeur: 36, hauteur: 82 }] });
  const fixes: Module[] = [
    { type: "armoireBas", id: "bas-g", mur: "m-gauche", de: 70, a: 124 },
    // coin aveugle de 42 po (bout caché derrière la rangée du mur de gauche, remplissage de 3 po)
    { type: "armoireCoin", id: "coin-bas", mur: "m-haut", murCoin: "m-gauche", coin: "aveugle" },
    { type: "armoireBas", id: "bas-coin-g", mur: "m-haut", de: 42, a: 52 },
    { type: "armoireBas", id: "bas-evier", mur: "m-haut", de: 52, a: 92 },
    { type: "evier", id: "evier", mur: "m-haut", de: 52, a: 92 },
    { type: "laveVaisselle", id: "lv", mur: "m-haut", de: 92, a: 116 },
    { type: "armoireBas", id: "bas-coin-d", mur: "m-haut", de: 116, a: 144 },
    { type: "dosseret", id: "dosseret-haut", mur: "m-haut", de: 0, a: 144 },
    { type: "dosseret", id: "dosseret-gauche", mur: "m-gauche", de: 70, a: 150 },
    { type: "frigoEncastre", id: "frigo", mur: "m-droite", de: 92, a: 128, panneauFin: true },
    { type: "dosseret", id: "dosseret-droite", mur: "m-droite", de: 0, a: 26 },
  ];
  const zones: Zone[] = [
    hautsOuTablettes("m-gauche", 70, 124),
    { ...cuisson("m-droite", 26), base: [{ type: "hotteCheminee", id: "hotte", mur: "m-droite", de: 26, a: 56, profondeur: 20, style: "inox" }], variantes: [
      { id: "plaque", titre: "Plaque à induction et four intégré", modules: [{ type: "plaqueEtFour", id: "cuisson", mur: "m-droite", de: 26, a: 56 }, { type: "armoireBas", id: "bas-d", mur: "m-droite", de: 56, a: 90 }] },
      { id: "cuisiniere", titre: "Cuisinière", modules: [{ type: "cuisiniere", id: "cuisson", mur: "m-droite", de: 26, a: 56 }, { type: "armoireBas", id: "bas-d", mur: "m-droite", de: 56, a: 90 }] },
    ] },
  ];
  return scene("Cuisine en U", L, P, murs, fixes, zones);
}

function cuisineGalere(): ConfigScene {
  const L = 168, P = 110;
  const murs = boite(L, P, { gauche: [{ type: "passage", debut: 30, largeur: 50, hauteur: 82 }], droite: [{ type: "fenetre", debut: 35, largeur: 40, allege: 42, hauteur: 40 }] });
  const fixes: Module[] = [
    { type: "armoireBas", id: "bas-h1", mur: "m-haut", de: 0, a: 50 },
    { type: "armoireBas", id: "bas-evier", mur: "m-haut", de: 80, a: 116 },
    { type: "evier", id: "evier", mur: "m-haut", de: 80, a: 116 },
    { type: "laveVaisselle", id: "lv", mur: "m-haut", de: 116, a: 140 },
    { type: "armoireBas", id: "bas-h2", mur: "m-haut", de: 140, a: 168 },
    { type: "dosseret", id: "dosseret-haut", mur: "m-haut", de: 0, a: 168 },
    { type: "frigoEncastre", id: "frigo", mur: "m-bas", de: 0, a: 36, panneauFin: true },
    { type: "armoireBas", id: "bas-b1", mur: "m-bas", de: 37.5, a: 100 },
    { type: "colonne", id: "garde-manger", mur: "m-bas", de: 140, a: 168, hauteur: "plafond" },
    { type: "dosseret", id: "dosseret-bas", mur: "m-bas", de: 37.5, a: 140 },
  ];
  const zones: Zone[] = [
    hautsOuTablettes("m-haut", 0, 50),
    { ...cuisson("m-bas", 100), base: [{ type: "hotteCheminee", id: "hotte", mur: "m-bas", de: 105, a: 135, profondeur: 20, style: "inox" }], variantes: [
      { id: "plaque", titre: "Plaque à induction et four intégré", modules: [{ type: "plaqueEtFour", id: "cuisson", mur: "m-bas", de: 105, a: 135 }, { type: "armoireBas", id: "bas-b2", mur: "m-bas", de: 100, a: 105 }, { type: "armoireBas", id: "bas-b3", mur: "m-bas", de: 135, a: 140 }] },
      { id: "cuisiniere", titre: "Cuisinière", modules: [{ type: "cuisiniere", id: "cuisson", mur: "m-bas", de: 105, a: 135 }, { type: "armoireBas", id: "bas-b2", mur: "m-bas", de: 100, a: 105 }, { type: "armoireBas", id: "bas-b3", mur: "m-bas", de: 135, a: 140 }] },
    ] },
  ];
  return scene("Cuisine en galère", L, P, murs, fixes, zones);
}

/**
 * Salle de bain 9 x 8 pi (C7) : douche en céramique ou bain (zone « bain-douche »), toilette, vanité-meuble double au
 * mur du bas, accessoires près de la douche. Toutes les options de salle de bain offertes (scene/styles.ts, groupe
 * « sdb » et céramique de la douche) ; sections du client propres (Douche, Céramique de la douche, Vanité…).
 */
function sdb(douche: "bain" | "sans-seuil"): ConfigScene {
  const L = 108, P = 96;
  const sansSeuil = douche === "sans-seuil";
  const murs = boite(L, P, { droite: [{ type: "fenetre", debut: 40, largeur: 30, allege: 48, hauteur: 32 }], bas: [{ type: "porte", debut: 70, largeur: 30, hauteur: 80 }] });
  const pieces = [{ id: "piece", nom: "Salle de bain", polygone: [[0, 0], [L, 0], [L, P], [0, P]] as [number, number][], plancher: "plancher" as const }];
  const fixes: Module[] = [
    { type: "toilette", id: "toilette", mur: "m-haut", de: 74, a: 94 },
    { type: "vanite", id: "vanite", mur: "m-bas", de: 6, a: 66, meuble: true },
    { type: "accessoiresSdb", id: "accessoires", mur: "m-gauche", de: 24, a: 52 },
  ];
  const D = sansSeuil ? 40 : 36;
  const zones: Zone[] = [
    { id: "bain-douche", titre: "Bain ou douche", visibleClient: true, ordre: 1, defaut: "douche",
      variantes: [
        { id: "douche", titre: sansSeuil ? "Douche sans seuil en céramique" : "Douche en céramique", modules: [{ type: "douche", id: "douche", x: 0, y: 0, w: 60, d: D, face: "y+" }] },
        { id: "bain", titre: "Bain", modules: [{ type: "bain", id: "bain", x: 0, y: 0, w: 60, d: 32, face: "y+" }] },
      ] },
  ];
  const vues = vuesParDefaut({ pieces, murs });
  return {
    version: 1, unite: "po", plafond: 96, pieces, murs, elementsFixes: fixes, zones,
    styles: {
      finitionPeinture: { defaut: "velours" }, formePoignees: { defaut: "barre" }, styleArmoires: { defaut: "shaker" },
      posePlancher: { defaut: "origine" }, formatPlancher: { defaut: "12x24" }, jointPlancher: { defaut: "grisPale" }, largeurJointPlancher: { defaut: "origine" },
      entreeDouche: { defaut: sansSeuil ? "sansSeuil" : "seuil" }, porteDouche: { defaut: sansSeuil ? "vitreFixe" : "battante" },
      drainDouche: { defaut: sansSeuil ? "lineaire" : "central" }, nicheDouche: { defaut: "une" }, hauteurNiche: { defaut: "44" },
      carrelageNiche: { defaut: sansSeuil ? "contraste" : "assorti" }, bancDouche: { defaut: "aucun" },
      formatCeramiqueDouche: { defaut: "3x12" }, poseCeramiqueDouche: { defaut: "origine" }, jointCeramiqueDouche: { defaut: "grisPale" },
      largeurJointCeramiqueDouche: { defaut: "origine" }, finiCeramiqueDouche: { defaut: "lustre" },
      formatPlancherDouche: { defaut: sansSeuil ? "12x24" : "hexagone" }, posePlancherDouche: { defaut: "origine" }, jointPlancherDouche: { defaut: "grisFonce" },
      largeurJointPlancherDouche: { defaut: "origine" },
      styleBain: { defaut: "encastre" }, typeVanite: { defaut: "double" }, largeurVanite: { defaut: "origine" }, vasqueVanite: { defaut: "encastree" },
      miroirVanite: { defaut: sansSeuil ? "rond" : "rectangulaire" }, luminaireVanite: { defaut: sansSeuil ? "appliques" : "barre" },
      typeToilette: { defaut: sansSeuil ? "suspendue" : "standard" }, accessoiresSdb: { defaut: "barreCrochets" }, finiRobinetterie: { defaut: sansSeuil ? "noir" : "chrome" },
      // pas de section « Éclairage et assises » : ni suspensions ni assises dans une salle de bain (le luminaire est
      // dans la section Vanité) ; mobilierClient la cache aussi pour toute scène de salle de bain
    },
    finis: {
      armoiresBas: { catalogue: "armoires", defaut: sansSeuil ? "chene-naturel" : "blanc-pur", titre: "Couleur de la vanité" },
      comptoir: { catalogue: "comptoirs", defaut: "quartz-blanc-pur", titre: "Comptoir de la vanité" },
      poignees: { catalogue: "quincaillerie", defaut: sansSeuil ? "noir-mat" : "chrome" },
      plancher: { catalogue: "planchers", defaut: "ceramique-effet-beton", titre: "Plancher de la pièce" },
      murs: { catalogue: "peinture", defaut: "blanc-chaud" },
      ceramiqueDouche: { catalogue: "dosserets", defaut: sansSeuil ? "grands-carreaux-effet-beton" : "metro-blanc-3-x-6", titre: "Murs de la douche" },
      plancherDouche: { catalogue: "dosserets", defaut: sansSeuil ? "grands-carreaux-effet-beton" : "carreaux-blancs-4-x-4", titre: "Plancher de douche" },
    },
    vues: [
      { id: "douche", titre: "La douche", cible: [30, 20, 44], distance: 150, theta: 0.55, phi: 1.3, murs: "auto" },
      { id: "vanite", titre: "La vanité", cible: [72, 84, 46], distance: 140, theta: Math.PI - 0.35, phi: 1.3, murs: "auto" },
      ...vues,
    ],
    client: { titre: "Votre salle de bain", sousTitre: "Votre projet de salle de bain" },
  };
}

export const GABARITS_INTEGRES: { id: string; nom: string; description: string; piece: string; scene: () => ConfigScene }[] = [
  { id: "cuisine-l-ilot", nom: "Cuisine en L + îlot", description: "15 x 13 pi, évier sous la fenêtre, frigo encastré, îlot ou table.", piece: "cuisine", scene: cuisineL },
  { id: "cuisine-u", nom: "Cuisine en U", description: "12 x 12,5 pi, évier sous la fenêtre, cuisson et frigo face à face.", piece: "cuisine", scene: cuisineU },
  { id: "cuisine-galere", nom: "Cuisine en galère", description: "14 x 9 pi, deux murs parallèles.", piece: "cuisine", scene: cuisineGalere },
  { id: "sdb-bain-douche", nom: "SDB bain → douche", description: "9 x 8 pi, douche en céramique avec seuil (ou bain), vanité double, toilette ; toutes les options de salle de bain.", piece: "salle de bain", scene: () => sdb("bain") },
  { id: "sdb-douche-sans-seuil", nom: "SDB douche sans seuil", description: "9 x 8 pi, douche de plain-pied avec drain linéaire et vitre fixe (ou bain), vanité double, toilette suspendue.", piece: "salle de bain", scene: () => sdb("sans-seuil") },
];

export function gabaritIntegre(id: string): ConfigScene | null {
  const g = GABARITS_INTEGRES.find((x) => `${PREFIXE_INTEGRE}${x.id}` === id || x.id === id);
  return g ? g.scene() : null;
}
