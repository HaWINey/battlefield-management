/**
 * Gadgets de cuisine (lot 3, section G du plan) : options du registre des styles (scene/styles.ts). Données PURES,
 * sans import : lues par le registre, la logique (scene/gadgets.ts) et le rendu (rendu/gadgets3d.ts).
 *
 * Deux natures :
 *  - accessoires d'un module existant (robinet de remplissage, prises escamotables, robinets spéciaux, savon,
 *    broyeur, évier atelier, barre de prises, tiroir de recharge) : un style « non / oui » offert au client ;
 *  - modules qu'on pose (refroidisseur, tiroirElectro, stationCafe, garageElectros à porte relevante ou à rideau) :
 *    nouveaux types de modules ; le style (s'il est offert) laisse le client choisir le genre ou la porte.
 * Valeur par défaut = rendu d'avant (rien n'apparaît).
 */

const NON_OUI = [
  { cle: "non", nom: "Non" },
  { cle: "oui", nom: "Oui" },
] as const;

export const VALEURS_POT_FILLER = [
  { cle: "non", nom: "Aucun" },
  { cle: "oui", nom: "Robinet de remplissage au mur" },
] as const;
export const VALEURS_PRISES_ILOT = [
  { cle: "non", nom: "Aucune" },
  { cle: "deux", nom: "2 prises escamotables" },
  { cle: "trois", nom: "3 prises escamotables" },
] as const;
export const VALEURS_PORTE_GARAGE = [
  { cle: "portes", nom: "Portes battantes" },
  { cle: "relevante", nom: "Porte relevante" },
  { cle: "rideau", nom: "Porte à rideau" },
] as const;
export const GENRES_TIROIR_ELECTRO = [
  { cle: "microOndes", nom: "Tiroir micro-ondes" },
  { cle: "rechaud", nom: "Tiroir réchaud" },
] as const;
export const GENRES_REFROIDISSEUR = [
  { cle: "vin", nom: "Cellier à vin" },
  { cle: "boissons", nom: "Frigo à boissons" },
] as const;
export const VALEURS_ROBINET = [
  { cle: "non", nom: "Ordinaire" },
  { cle: "oui", nom: "Sans contact" },
] as const;
export const VALEURS_APPOINT = [
  { cle: "aucun", nom: "Aucun" },
  { cle: "eauFiltree", nom: "Eau filtrée" },
  { cle: "eauBouillante", nom: "Eau bouillante instantanée" },
] as const;
export const VALEURS_EVIER_ATELIER = [
  { cle: "non", nom: "Évier ordinaire" },
  { cle: "oui", nom: "Évier atelier (planche et égouttoir coulissants)" },
] as const;
export const VALEURS_BARRE_PRISES = [
  { cle: "non", nom: "Prises au dosseret" },
  { cle: "oui", nom: "Barre de prises sous les armoires" },
] as const;

export type GenreTiroirElectro = (typeof GENRES_TIROIR_ELECTRO)[number]["cle"];
export type GenreRefroidisseur = (typeof GENRES_REFROIDISSEUR)[number]["cle"];
export type PorteGarage = (typeof VALEURS_PORTE_GARAGE)[number]["cle"];

type Valeurs = readonly { cle: string; nom: string }[];
const def = (titre: string, valeurs: Valeurs, defaut: string, court: string) => ({ titre, valeurs, defaut, court });

/** Entrées du registre des styles (scene/styles.ts) : section « Gadgets » de la page client. */
export const STYLES_GADGETS = {
  potFiller: def("Robinet de remplissage au-dessus de la cuisson", VALEURS_POT_FILLER, "non", "Robinet de remplissage"),
  prisesIlot: def("Prises escamotables dans l'îlot", VALEURS_PRISES_ILOT, "non", "Prises escamotables"),
  tiroirRecharge: def("Tiroir de recharge (USB)", NON_OUI, "non", "Tiroir de recharge"),
  porteGarage: def("Porte du garage à électros", VALEURS_PORTE_GARAGE, "portes", "Garage à électros"),
  tiroirElectro: def("Tiroir sous le comptoir", GENRES_TIROIR_ELECTRO, "microOndes", "Tiroir chauffant"),
  refroidisseur: def("Cellier sous le comptoir", GENRES_REFROIDISSEUR, "vin", "Cellier"),
  robinetSansContact: def("Robinet de l'évier", VALEURS_ROBINET, "non", "Robinet"),
  robinetAppoint: def("Petit robinet d'appoint", VALEURS_APPOINT, "aucun", "Robinet d'appoint"),
  evierAtelier: def("Évier atelier", VALEURS_EVIER_ATELIER, "non", "Évier"),
  barrePrises: def("Prises du comptoir", VALEURS_BARRE_PRISES, "non", "Prises du comptoir"),
  savon: def("Distributeur de savon intégré", NON_OUI, "non", "Distributeur de savon"),
  broyeur: def("Broyeur à déchets", NON_OUI, "non", "Broyeur"),
};
export type CleGadget = keyof typeof STYLES_GADGETS;
export const CLES_GADGETS = Object.keys(STYLES_GADGETS) as CleGadget[];

/** Cadrage de la caméra (rôle de fini près du gadget). */
export const ROLE_DES_GADGETS: Record<CleGadget, "comptoir" | "armoiresBas" | "armoiresHaut"> = {
  potFiller: "comptoir", prisesIlot: "comptoir", tiroirRecharge: "armoiresBas", porteGarage: "armoiresHaut", tiroirElectro: "armoiresBas",
  refroidisseur: "armoiresBas", robinetSansContact: "comptoir", robinetAppoint: "comptoir", evierAtelier: "comptoir", barrePrises: "armoiresHaut",
  savon: "comptoir", broyeur: "comptoir",
};

/** Largeurs courantes (po) : cellier 15 ou 24 ; tiroir micro-ondes ou réchaud 24 ou 30. */
export const LARGEURS_REFROIDISSEUR = [15, 24] as const;
export const LARGEURS_TIROIR_ELECTRO = [24, 30] as const;
