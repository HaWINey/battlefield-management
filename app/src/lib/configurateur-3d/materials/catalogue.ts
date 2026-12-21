/**
 * Catalogue de finis : type commun (table `FiniCatalogue` côté CRM) et finis du pilote Démo, qui remplissent
 * le catalogue au départ (23 armoires, 10 comptoirs, 14 dosserets, 10 planchers, 6 poignées, 7 couleurs de murs).
 * Module PUR.
 */

import type { FamilleFini, Materiau, MateriauFixe, RoleFini, TextureFini } from "../scene/schema";

export interface FiniCatalogueEntree {
  famille: FamilleFini;
  cle: string;
  nom: string;
  couleurHex: string;
  texture: TextureFini;
  rugosite?: number | null;
  metal?: number | null;
  ordre?: number;
  /** URL de la photo de l'échantillon (facultatif). */
  imageUrl?: string | null;
}

/** Famille par défaut de chaque rôle. */
export const FAMILLE_DU_ROLE: Record<RoleFini, FamilleFini> = {
  armoiresHaut: "armoires",
  armoiresBas: "armoires",
  comptoir: "comptoirs",
  dosseret: "dosserets",
  poignees: "quincaillerie",
  plancher: "planchers",
  murs: "peinture",
  mursAccent: "peinture",
  moulures: "peinture",
  armoiresIlot: "armoires",
  ceramiqueDouche: "dosserets",
  plancherDouche: "dosserets",
};

export const LIBELLES_FAMILLES: Record<FamilleFini, string> = {
  armoires: "Armoires",
  comptoirs: "Comptoirs",
  dosserets: "Dosserets",
  planchers: "Planchers",
  quincaillerie: "Poignées",
  peinture: "Peinture",
};

/** Couleurs des matériaux fixes (ne changent pas avec les choix). */
export const COULEURS_FIXES: Record<MateriauFixe, string> = {
  inox: "#b9bdc1",
  noir: "#1f1f21",
  bois: "#b4895c",
  verre: "#bfd6e2",
  verrePorte: "#d8e4e6",
  verreFonce: "#101214",
  table: "#9c7451",
  marche: "#c9b48f",
  marcheDescend: "#9c8564",
  ceramique: "#dcdad5",
  blanc: "#f3f0ea",
  miroir: "#dfe6ea",
  // métaux (robinetterie de salle de bain, robinet de l'évier) : une seule définition par métal
  metalChrome: "#e3e5e8",
  metalNoir: "#1b1b1b",
  metalNickel: "#bdb8ad",
  metalLaiton: "#b08d57",
  metalBronze: "#4f3a2a",
  // évier et électros
  noirMat: "#28282a",
  granitNoir: "#2c2c2e",
};

export function cleDe(nom: string): string {
  return nom
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

type Ligne = [string, number, TextureFini?];
const hex = (n: number) => "#" + n.toString(16).padStart(6, "0");

const ARMOIRES: Ligne[] = [
  ["Blanc pur", 0xf7f7f4], ["Blanc chaud", 0xefe6d2], ["Crème", 0xede3cc], ["Lin", 0xe3dccd], ["Grège", 0xcfc4b2],
  ["Grège foncé", 0xb5a894], ["Taupe", 0x8e8173], ["Gris pâle", 0xd5d5d2], ["Gris pierre", 0x9a9893], ["Charbon", 0x4a4c50],
  ["Noir", 0x232325], ["Sauge pâle", 0xc3cbb8], ["Sauge", 0xa9b5a0], ["Vert olive", 0x7c7f5e], ["Vert forêt", 0x3e4a3d],
  ["Bleu poudre", 0xb8c6cf], ["Bleu ardoise", 0x5b6b78], ["Marine", 0x2f3b4f], ["Terracotta", 0xb96f50],
  ["Chêne blanchi", 0xd9c7a8, "grain"], ["Chêne pâle", 0xc8a27a, "grain"], ["Chêne naturel", 0xb0814f, "grain"], ["Noyer", 0x6b4a33, "grain"],
];
const COMPTOIRS: Ligne[] = [
  ["Quartz blanc pur", 0xf5f4f1, "quartz"], ["Quartz Calacatta (veiné)", 0xf3f1ec, "quartzBold"], ["Quartz crème", 0xece5d8, "quartz"],
  ["Quartz gris pâle", 0xd2d1ce, "quartz"], ["Quartz effet béton", 0xb7b4ae, "concrete"], ["Quartz charbon", 0x3b3b3e, "quartz"],
  ["Quartz noir", 0x1e1e20, "quartz"], ["Bois de chêne", 0xc39a6b, "butcher"], ["Bois de noyer", 0x7a5638, "butcher"], ["Stratifié blanc", 0xeeedea],
];
const DOSSERETS: Ligne[] = [
  ["Zellige blanc cassé", 0xeee9e0, "zellige"], ["Zellige crème", 0xe8dcc6, "zellige"], ["Zellige sauge", 0xb4c0aa, "zellige"],
  ["Zellige bleu", 0x9fb2c0, "zellige"], ["Zellige terracotta", 0xc27d5b, "zellige"], ["Zellige vert forêt", 0x4e6150, "zellige"],
  ["Zellige noir", 0x2e2e30, "zellige"], ["Métro blanc 3 x 6", 0xf6f6f4, "subway"], ["Métro grège 3 x 6", 0xd6ccbc, "subway"],
  ["Chevrons blancs", 0xf2f0ec, "herring"], ["Chevrons grège", 0xcfc5b6, "herring"], ["Carreaux blancs 4 x 4", 0xf4f3f0, "square"],
  ["Grands carreaux effet béton", 0xbdb9b2, "largetile"], ["Quartz, comme le comptoir", 0xf1f0ed, "quartz"],
];
const POIGNEES: [string, number, number, number][] = [
  ["Noir mat", 0x1b1b1b, 0.5, 0.4], ["Laiton brossé", 0xb08d57, 0.28, 1], ["Or brossé", 0xc9a55c, 0.28, 1],
  ["Bronze", 0x6e5136, 0.28, 1], ["Inox", 0xc7c9cc, 0.28, 1], ["Chrome", 0xe3e5e8, 0.08, 1],
];
const PLANCHERS: Ligne[] = [
  ["Chêne pâle", 0xcdb79a, "planks"], ["Chêne blanchi", 0xe0d3be, "planks"], ["Chêne miel", 0xc49a62, "planks"],
  ["Chêne naturel", 0xb8915f, "planks"], ["Noyer", 0x7a5a40, "planks"], ["Gris cendré", 0xa9a39a, "planks"],
  ["Chevrons de chêne", 0xc9a980, "herringWood"], ["Céramique effet béton", 0xbdb7ae, "largetile"],
  ["Céramique blanche", 0xe9e6e0, "largetile"], ["Céramique noire", 0x3a3a3c, "largetile"],
];
const PEINTURES: Ligne[] = [
  ["Blanc", 0xf4f1ec], ["Blanc chaud", 0xf1eadd], ["Grège pâle", 0xe3dccf], ["Sauge pâle", 0xdce2d6],
  ["Bleu pâle", 0xdce3e8], ["Corail poudré", 0xefdcd9], ["Gris pâle", 0xe2e2e0],
  // ajoutées le 2026-12-02 (demande de l'admin) : neutres plus soutenus et couleurs d'accent
  ["Blanc cassé", 0xece6da], ["Crème", 0xeee4cf], ["Lin", 0xe2d8c6], ["Grège", 0xcfc4b2], ["Taupe", 0xa89a8a],
  ["Gris pierre", 0xb9b7b1], ["Gris ardoise", 0x7d8288], ["Charbon", 0x4b4d52], ["Noir doux", 0x2f2f31],
  ["Sauge", 0xb3bda6], ["Vert olive", 0x8a8c68], ["Vert forêt", 0x47554a], ["Bleu brume", 0xb7c4cc],
  ["Bleu ardoise", 0x62717f], ["Marine", 0x323e52], ["Terracotta", 0xc07a5a], ["Argile", 0xc9a196],
  ["Jaune ocre", 0xc9a35a],
];

function lignes(famille: FamilleFini, l: Ligne[]): FiniCatalogueEntree[] {
  return l.map(([nom, c, t], i) => ({ famille, cle: cleDe(nom), nom, couleurHex: hex(c), texture: t ?? "aucune", ordre: i }));
}

/** Finis du pilote Démo (catalogue de départ de chaque organisation). */
export const CATALOGUE_PILOTE: FiniCatalogueEntree[] = [
  ...lignes("armoires", ARMOIRES),
  ...lignes("comptoirs", COMPTOIRS),
  ...lignes("dosserets", DOSSERETS),
  ...POIGNEES.map(([nom, c, r, m], i): FiniCatalogueEntree => ({ famille: "quincaillerie", cle: cleDe(nom), nom, couleurHex: hex(c), texture: "aucune", rugosite: r, metal: m, ordre: i })),
  ...lignes("planchers", PLANCHERS),
  ...lignes("peinture", PEINTURES),
];

/** Fini d'un rôle selon les choix (repli : premier du catalogue de la famille). */
export function finiDe(catalogue: FiniCatalogueEntree[], famille: FamilleFini, cle: string | undefined): FiniCatalogueEntree | undefined {
  return catalogue.find((f) => f.famille === famille && f.cle === cle) ?? catalogue.find((f) => f.famille === famille);
}

/** Paramètres PBR d'un matériau (rendu réaliste ou simple). */
export function parametresMateriau(m: Materiau, fini: FiniCatalogueEntree | undefined, realiste: boolean): { rugosite: number; metal: number } {
  if (fini?.rugosite != null || fini?.metal != null) {
    if (realiste) return { rugosite: fini.rugosite ?? 0.5, metal: fini.metal ?? 0 };
    return { rugosite: 0.4, metal: (fini.metal ?? 0) > 0.5 ? 0.5 : 0 };
  }
  if (!realiste) {
    if (m === "inox") return { rugosite: 0.35, metal: 0.6 };
    if (m === "comptoir") return { rugosite: 0.4, metal: 0 };
    if (m === "poignees" || m.startsWith("metal")) return { rugosite: 0.4, metal: 0.5 };
    if (m === "miroir") return { rugosite: 0.15, metal: 0.7 };
    return { rugosite: 0.75, metal: 0 };
  }
  switch (m) {
    // inox brossé : assez de diffus pour rester gris clair (à 0,9 le reflet du ciel le rendait bleu ardoise, QA 2026-12-05)
    case "inox": return { rugosite: 0.34, metal: 0.72 };
    case "comptoir": return { rugosite: 0.18, metal: 0 };
    case "dosseret": return { rugosite: 0.12, metal: 0 };
    case "armoiresHaut": case "armoiresBas": case "armoiresIlot": return { rugosite: 0.5, metal: 0 };
    case "plancher": return { rugosite: 0.55, metal: 0 };
    case "noir": return { rugosite: 0.45, metal: 0.2 };
    case "noirMat": return { rugosite: 0.55, metal: 0.35 };
    case "granitNoir": return { rugosite: 0.5, metal: 0 };
    case "blanc": return { rugosite: 0.15, metal: 0 };
    case "poignees": return { rugosite: 0.28, metal: 1 };
    case "verrePorte": return { rugosite: 0.05, metal: 0.1 };
    case "verreFonce": return { rugosite: 0.1, metal: 0.3 };
    case "murs": case "mursAccent": return { rugosite: 0.92, metal: 0 };
    case "moulures": return { rugosite: 0.35, metal: 0 };
    case "ceramiqueDouche": case "plancherDouche": return { rugosite: 0.15, metal: 0 };
    case "miroir": return { rugosite: 0.02, metal: 1 };
    case "metalChrome": return { rugosite: 0.08, metal: 1 };
    case "metalNoir": return { rugosite: 0.5, metal: 0.4 };
    case "metalNickel": case "metalLaiton": return { rugosite: 0.3, metal: 1 };
    case "metalBronze": return { rugosite: 0.4, metal: 0.8 };
    default: return { rugosite: 0.75, metal: 0 };
  }
}

/** Texture d'un matériau : celle du fini, sinon celle par défaut du matériau (rendu réaliste seulement). */
export function textureMateriau(m: Materiau, fini: FiniCatalogueEntree | undefined): string | null {
  if (fini && fini.texture !== "aucune") return fini.texture;
  switch (m) {
    case "armoiresHaut": case "armoiresBas": case "armoiresIlot": return "peinture";
    case "murs": case "mursAccent": return "platre";
    case "bois": case "table": case "marche": case "marcheDescend": return "grain";
    case "ceramique": return "carrelage";
    default: return null;
  }
}

/** Motif SVG en ligne (joints foncés) pour une pastille : `url(...)` à combiner avec la couleur du fini. */
function svgMotif(l: number, h: number, chemin: string, opacite: number): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${l}' height='${h}'><path d='${chemin}' stroke='rgb(0,0,0)' stroke-opacity='${opacite}' stroke-width='1' fill='none'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** Aperçu CSS d'un échantillon (pastille du panneau client). */
export const MOTIFS_CSS: Partial<Record<TextureFini, string>> = {
  grain: "repeating-linear-gradient(100deg,rgba(0,0,0,.10) 0 1px,transparent 1px 5px)",
  butcher: "repeating-linear-gradient(90deg,rgba(0,0,0,.12) 0 1px,transparent 1px 6px)",
  quartz: "linear-gradient(120deg,transparent 45%,rgba(0,0,0,.12) 47%,transparent 50%)",
  quartzBold: "linear-gradient(120deg,transparent 35%,rgba(0,0,0,.25) 38%,transparent 42%),linear-gradient(60deg,transparent 60%,rgba(0,0,0,.18) 62%,transparent 65%)",
  concrete: "radial-gradient(circle at 30% 30%,rgba(255,255,255,.25),transparent 60%)",
  zellige: "linear-gradient(90deg,rgba(0,0,0,.15) 1px,transparent 1px) 0 0/6px 100%,linear-gradient(0deg,rgba(0,0,0,.15) 1px,transparent 1px) 0 0/100% 14px",
  // métro 3 x 6 posé en brique (joints verticaux décalés d'une rangée à l'autre, comme le rendu)
  subway: svgMotif(24, 12, "M0 .5H24M0 6.5H24M.5 0V6M12.5 6V12", 0.2) + " 0 0/24px 12px",
  // point de Hongrie : colonnes de « V » (comme le rendu), pas un quadrillage en diagonale
  herring: svgMotif(12, 12, "M0 0L6 6L12 0M0 6L6 12L12 6M6 0V12", 0.16) + " 0 0/12px 12px",
  herringWood: svgMotif(16, 16, "M0 0L8 8L16 0M0 8L8 16L16 8M8 0V16", 0.22) + " 0 0/16px 16px",
  square: "linear-gradient(90deg,rgba(0,0,0,.15) 1px,transparent 1px) 0 0/7px 7px,linear-gradient(0deg,rgba(0,0,0,.15) 1px,transparent 1px) 0 0/7px 7px",
  largetile: "linear-gradient(90deg,rgba(0,0,0,.18) 1px,transparent 1px) 0 0/14px 14px,linear-gradient(0deg,rgba(0,0,0,.18) 1px,transparent 1px) 0 0/14px 14px",
  // lattes de 6 po, bouts décalés d'une rangée à l'autre
  planks: svgMotif(48, 12, "M0 .5H48M0 6.5H48M14.5 0V6M38.5 6V12", 0.2) + ",repeating-linear-gradient(0deg,rgba(60,40,20,.06) 0 1px,transparent 1px 3px) 0 0/100% 6px",
};

export function fondPastille(f: Pick<FiniCatalogueEntree, "couleurHex" | "texture">): string {
  const motif = MOTIFS_CSS[f.texture];
  return motif ? `${motif},${f.couleurHex}` : f.couleurHex;
}
