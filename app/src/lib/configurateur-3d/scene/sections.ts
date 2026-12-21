/**
 * Sections du menu de la page client (accordéon) : identifiants stables, titres, alias acceptés du MCP.
 * Module PUR, sans dépendance (importé par schema.ts). La logique (contenu, résumé, ordre) : scene/menu-client.ts.
 */

export const SECTIONS_MENU = [
  "disposition",
  // salle de bain (C7) : sections propres, montrées seulement quand la scène en a le contenu
  "douche", "ceramiqueDouche", "bain", "vanite", "accessoires", "mursPlancher",
  // armoires : une section par zone (haut, bas, îlot) quand la scène les règle zone par zone, sinon « Armoires » seule
  "armoiresHaut", "armoiresBas", "ilot", "armoires", "poignees",
  "comptoirs", "dosseret", "plancher", "murs", "moulures",
  // éclairage et assises : découpé (2026-12-05) ; l'ancien id « eclairage » reste accepté (groupe)
  "luminaires", "eclairageArmoires", "assises",
  "evier", "electros", "gadgets", "details", "notes", "images", "combinaisons",
] as const;
export type SectionMenu = (typeof SECTIONS_MENU)[number];

/**
 * Groupes de sections : un id réglable (client.sections, MCP) qui couvre plusieurs sections du menu. « armoires » =
 * toutes les sections d'armoires ; « eclairage » = l'ancienne section « Éclairage et assises », découpée.
 */
export const GROUPES_SECTIONS: Partial<Record<string, readonly SectionMenu[]>> = {
  armoires: ["armoiresHaut", "armoiresBas", "ilot", "armoires"],
  eclairage: ["luminaires", "eclairageArmoires", "assises"],
};
/** Ids acceptés dans client.sections : les sections, plus les anciens ids devenus des groupes. */
export const IDS_SECTIONS_REGLABLES = [...SECTIONS_MENU, "eclairage"] as const;
export type IdSectionReglable = (typeof IDS_SECTIONS_REGLABLES)[number];

/** Sections couvertes par un id réglé (un groupe en couvre plusieurs). */
export function sectionsDe(id: IdSectionReglable): readonly SectionMenu[] {
  return GROUPES_SECTIONS[id] ?? [id as SectionMenu];
}

export const TITRES_SECTIONS: Record<SectionMenu, string> = {
  disposition: "Disposition",
  douche: "Douche",
  ceramiqueDouche: "Céramique de la douche",
  bain: "Bain",
  vanite: "Vanité",
  accessoires: "Toilette et accessoires",
  mursPlancher: "Murs et plancher",
  armoiresHaut: "Armoires du haut",
  armoiresBas: "Armoires du bas",
  ilot: "Îlot",
  armoires: "Armoires",
  comptoirs: "Comptoirs",
  dosseret: "Dosseret",
  plancher: "Plancher",
  murs: "Murs et peinture",
  moulures: "Moulures",
  luminaires: "Luminaires",
  eclairageArmoires: "Éclairage des armoires",
  assises: "Tabourets et chaises",
  poignees: "Poignées",
  gadgets: "Gadgets",
  details: "Détails",
  notes: "Mes notes",
  images: "Mes images",
  combinaisons: "Mes combinaisons",
  evier: "Évier et robinet",
  electros: "Électroménagers",
};

/** Autres noms acceptés (MCP) : « ceramique » = le dosseret, etc. */
export const ALIAS_SECTIONS: Record<string, IdSectionReglable> = {
  ceramique: "dosseret", "céramique": "dosseret", variantes: "disposition", options: "disposition", comptoir: "comptoirs",
  peinture: "murs", mursEtPeinture: "murs", quincaillerie: "poignees", "poignées": "poignees", "détails": "details",
  favoris: "combinaisons", robinet: "evier", "évier": "evier", electromenagers: "electros", "électroménagers": "electros", "électros": "electros", tabourets: "assises", chaises: "assises", tabouretsEtChaises: "assises", suspensions: "luminaires", eclairageDesArmoires: "eclairageArmoires", del: "eclairageArmoires", lumiereArmoires: "eclairageArmoires",
  haut: "armoiresHaut", armoiresDuHaut: "armoiresHaut", bas: "armoiresBas", armoiresDuBas: "armoiresBas", "îlot": "ilot", moulure: "moulures", plinthes: "moulures", couronne: "moulures", cadrages: "moulures", corbeaux: "moulures", mesNotes: "notes", gadget: "gadgets", mesImages: "images", mesCombinaisons: "combinaisons",
  // salle de bain
  "vanité": "vanite", "miroir": "vanite", toilette: "accessoires", robinetterie: "accessoires", murDouche: "ceramiqueDouche", plancherDouche: "ceramiqueDouche",
  "céramiqueDouche": "ceramiqueDouche", mursEtPlancher: "mursPlancher",
};

// anciens noms de l'éclairage : le groupe (les trois sections)
Object.assign(ALIAS_SECTIONS, { mobilier: "eclairage", "éclairage": "eclairage", eclairageEtAssises: "eclairage" });

/** Identifiant de section (ou de groupe) d'après un nom ou un alias (null : inconnu). */
export function idSection(v: string): IdSectionReglable | null {
  if ((IDS_SECTIONS_REGLABLES as readonly string[]).includes(v)) return v as IdSectionReglable;
  return ALIAS_SECTIONS[v] ?? null;
}

export const AMBIANCES_CLIENT = ["jour", "soir"] as const;
