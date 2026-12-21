/**
 * Planche de matériaux (parcours Mesures → Matériaux → Rendu IA → Soumission, plan 2026-11-21) — module PUR,
 * importable côté client et serveur. Éléments à choisir par type de pièce, ambiances prêtes, validation et
 * consigne de rendu IA construite à partir des choix.
 */
import type { TypePiece } from "@/lib/fiches/types";

export const GAMMES_PLANCHE = ["ECONOMIQUE", "STANDARD", "HAUT_DE_GAMME"] as const;
export type GammePlanche = (typeof GAMMES_PLANCHE)[number];
export const NOM_GAMME_PLANCHE: Record<GammePlanche, string> = { ECONOMIQUE: "Économique", STANDARD: "Standard", HAUT_DE_GAMME: "Haut de gamme" };
export const estGammePlanche = (g: unknown): g is GammePlanche => typeof g === "string" && (GAMMES_PLANCHE as readonly string[]).includes(g);

export const AVIS_STATUTS = ["BROUILLON", "ENVOYEE", "APPROUVEE", "CHANGEMENTS"] as const;
export type AvisStatut = (typeof AVIS_STATUTS)[number];
export const LIBELLE_AVIS: Record<AvisStatut, string> = {
  BROUILLON: "Pas encore envoyée", ENVOYEE: "Envoyée au client", APPROUVEE: "Direction approuvée", CHANGEMENTS: "Changements demandés",
};
export const libelleAvis = (s: string) => (LIBELLE_AVIS as Record<string, string | undefined>)[s] ?? s;

/** Un élément à choisir. `categorie` = catégorie de `Material` proposée pour relier un matériau du catalogue. */
export interface DefElement { cle: string; libelle: string; categorie?: string; exemple: string }

const E = (cle: string, libelle: string, exemple: string, categorie?: string): DefElement => ({ cle, libelle, exemple, categorie });

const CUISINE: DefElement[] = [
  E("armoires", "Armoires (style et couleur)", "shaker blanc mat", "ARMOIRES"),
  E("comptoir", "Comptoir", "quartz blanc veiné gris"),
  E("dosseret", "Dosseret", "céramique métro blanche 3 x 12", "CERAMIQUE"),
  E("plancher", "Plancher", "vinyle de bois chêne naturel", "BOIS"),
  E("poignees", "Poignées et quincaillerie", "barres noir mat", "QUINCAILLERIE"),
  E("evier", "Évier et robinet", "évier simple sous le comptoir, robinet col de cygne noir", "PLOMBERIE"),
  E("peinture", "Peinture des murs", "blanc chaud", "PEINTURE"),
  E("eclairage", "Éclairage", "encastrés + 3 suspensions au-dessus de l'îlot", "ELECTRICITE"),
];

const SALLE_DE_BAIN: DefElement[] = [
  E("vanite", "Vanité (style et couleur)", "vanité flottante 48 po bois naturel", "ARMOIRES"),
  E("comptoir", "Comptoir de vanité", "quartz blanc, lavabo intégré"),
  E("plancher", "Céramique du plancher", "porcelaine effet béton 12 x 24", "CERAMIQUE"),
  E("murs_douche", "Céramique murale / douche", "grand format blanc 24 x 48 jusqu'au plafond", "CERAMIQUE"),
  E("douche_bain", "Douche ou bain", "douche en céramique avec porte vitrée 10 mm"),
  E("robinetterie", "Robinetterie", "noir mat, pomme pluie", "PLOMBERIE"),
  E("miroir", "Miroir et éclairage", "miroir rond rétroéclairé", "ELECTRICITE"),
  E("peinture", "Peinture des murs", "gris pâle", "PEINTURE"),
];

const GENERIQUE: DefElement[] = [
  E("plancher", "Plancher", "vinyle de bois chêne pâle", "BOIS"),
  E("peinture", "Peinture des murs", "blanc chaud", "PEINTURE"),
  E("moulures", "Moulures et plinthes", "plinthes 5 po blanches, cadrages simples", "BOIS"),
  E("portes", "Portes", "portes shaker blanches, poignées noires"),
  E("eclairage", "Éclairage", "luminaires encastrés", "ELECTRICITE"),
];

const SOUS_SOL: DefElement[] = [...GENERIQUE, E("plafond", "Plafond", "gypse lisse peint blanc", "GYPSE")];

export function elementsDePiece(piece: TypePiece | string): DefElement[] {
  if (piece === "CUISINE") return CUISINE;
  if (piece === "SALLE_DE_BAIN") return SALLE_DE_BAIN;
  if (piece === "SOUS_SOL") return SOUS_SOL;
  if (piece === "SALLE_DE_LAVAGE") return [CUISINE[0], CUISINE[1], CUISINE[2], ...GENERIQUE.slice(0, 2)];
  return GENERIQUE;
}

/** Choix enregistré pour un élément de la planche (JSON `PlancheMateriaux.elements`). */
export interface ElementPlanche {
  cle: string;
  description: string;
  /** Code du matériau du catalogue (`Material.code`) : alimente la soumission (lot 3). */
  materialCode?: string | null;
  /** Produit du catalogue avec photo (`ProductListing.id`). */
  productListingId?: string | null;
  /** Photo d'inspiration (`Document.id`). */
  photoId?: string | null;
}

const texte = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const idOuNull = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v.trim()) ? v.trim() : null);

/**
 * Valide et nettoie les éléments reçus (interface, MCP, IA) : clés inconnues de la pièce rejetées, doublons fusionnés
 * (le dernier gagne), éléments vides retirés, ordre de la pièce conservé.
 */
export function normaliserElements(piece: TypePiece | string, v: unknown): ElementPlanche[] {
  const defs = elementsDePiece(piece);
  const parCle = new Map<string, ElementPlanche>();
  for (const brut of Array.isArray(v) ? v : []) {
    if (!brut || typeof brut !== "object") continue;
    const o = brut as Record<string, unknown>;
    const cle = texte(o.cle, 40);
    if (!defs.some((d) => d.cle === cle)) continue;
    const e: ElementPlanche = { cle, description: texte(o.description, 300) };
    const m = idOuNull(o.materialCode), p = idOuNull(o.productListingId), ph = idOuNull(o.photoId);
    if (m) e.materialCode = m;
    if (p) e.productListingId = p;
    if (ph) e.photoId = ph;
    if (!e.description && !m && !p && !ph) { parCle.delete(cle); continue; }
    parCle.set(cle, e);
  }
  return defs.flatMap((d) => (parCle.has(d.cle) ? [parCle.get(d.cle)!] : []));
}

// ── Ambiances prêtes ─────────────────────────────────────────────────────────

export interface Ambiance { cle: string; nom: string; descriptions: Record<string, string> }

export const AMBIANCES: Ambiance[] = [
  {
    cle: "moderne", nom: "Moderne",
    descriptions: {
      armoires: "armoires à panneaux plats sans poignée, blanc lustré", comptoir: "quartz blanc pur", dosseret: "dalle de quartz pleine hauteur assortie au comptoir",
      plancher: "porcelaine grand format gris pâle", poignees: "ouverture par pression ou barres minces inox", evier: "évier sous le comptoir inox, robinet à bec haut inox",
      peinture: "blanc neutre", eclairage: "encastrés DEL et ruban DEL sous les armoires", vanite: "vanité flottante blanc lustré", murs_douche: "porcelaine grand format blanc 24 x 48",
      douche_bain: "douche à l'italienne avec panneau de verre fixe", robinetterie: "chrome, mitigeur minimaliste", miroir: "miroir rectangulaire rétroéclairé",
      moulures: "plinthes minces, sans cadrage décoratif", portes: "portes à panneau plat blanches", plafond: "gypse lisse, encastrés",
    },
  },
  {
    cle: "contemporain", nom: "Contemporain",
    descriptions: {
      armoires: "armoires à panneaux plats deux tons : bas en bois de noyer, haut blanc mat", comptoir: "quartz blanc veiné gris", dosseret: "céramique rectangulaire blanche pose verticale",
      plancher: "vinyle de bois chêne naturel planches larges", poignees: "barres longues noir mat", evier: "évier sous le comptoir noir, robinet noir mat",
      peinture: "blanc chaud", eclairage: "encastrés + suspensions linéaires noires", vanite: "vanité flottante noyer", murs_douche: "céramique effet marbre blanc",
      douche_bain: "douche en céramique, porte vitrée 10 mm cadre noir", robinetterie: "noir mat, pomme pluie", miroir: "miroir rond cadre noir et appliques murales",
      moulures: "plinthes 5 po blanches", portes: "portes à panneau plat, poignées noires", plafond: "gypse lisse, encastrés",
    },
  },
  {
    cle: "scandinave", nom: "Scandinave",
    descriptions: {
      armoires: "armoires shaker blanc cassé avec touches de bois pâle", comptoir: "comptoir effet bois de bouleau ou quartz blanc mat", dosseret: "céramique carrée blanche, coulis gris pâle",
      plancher: "bois franc ou vinyle chêne très pâle", poignees: "boutons en laiton brossé", evier: "évier blanc, robinet laiton brossé",
      peinture: "blanc doux", eclairage: "suspensions en bois et tissu", vanite: "vanité en chêne pâle", murs_douche: "zellige blanc", douche_bain: "baignoire autoportante blanche",
      robinetterie: "laiton brossé", miroir: "miroir arrondi cadre de bois", moulures: "plinthes blanches simples", portes: "portes shaker blanches", plafond: "gypse lisse blanc",
    },
  },
  {
    cle: "champetre", nom: "Champêtre",
    descriptions: {
      armoires: "armoires shaker vert sauge avec moulures", comptoir: "comptoir de bois de boucher ou quartz crème", dosseret: "céramique métro crème pose à chevrons",
      plancher: "bois de grange ou vinyle chêne rustique", poignees: "poignées coquille en laiton vieilli", evier: "évier tablier blanc, robinet pont laiton",
      peinture: "crème", eclairage: "suspensions en verre et laiton", vanite: "vanité de style meuble, couleur sauge", murs_douche: "céramique métro blanche, frise",
      douche_bain: "bain sur pattes", robinetterie: "laiton vieilli, robinet style antique", miroir: "miroir à cadre de bois", moulures: "moulures larges et cadrages classiques",
      portes: "portes à panneaux style classique", plafond: "poutres apparentes décoratives",
    },
  },
  {
    cle: "industriel", nom: "Industriel",
    descriptions: {
      armoires: "armoires gris anthracite, tablettes ouvertes en bois et métal noir", comptoir: "comptoir effet béton", dosseret: "brique blanche ou céramique effet brique",
      plancher: "porcelaine effet béton", poignees: "barres noir mat épaisses", evier: "évier inox, robinet à douchette noir",
      peinture: "gris charbon sur un mur, blanc ailleurs", eclairage: "suspensions métal noir et ampoules apparentes", vanite: "vanité métal noir et bois",
      murs_douche: "porcelaine effet béton grand format", douche_bain: "douche vitrée avec cadre noir façon atelier", robinetterie: "noir mat, tuyaux apparents",
      miroir: "miroir cadre métal noir", moulures: "plinthes simples noires ou grises", portes: "porte coulissante de grange noire", plafond: "plafond peint noir, conduits apparents",
    },
  },
  {
    cle: "classique", nom: "Classique",
    descriptions: {
      armoires: "armoires à panneaux surélevés blanches, corniche", comptoir: "granit noir ou quartz blanc veiné", dosseret: "céramique effet marbre en chevrons",
      plancher: "bois franc chêne teint moyen", poignees: "poignées en nickel brossé", evier: "évier double sous le comptoir, robinet nickel brossé",
      peinture: "gris greige", eclairage: "lustre et encastrés", vanite: "vanité double blanche à panneaux", murs_douche: "céramique effet marbre blanc", douche_bain: "bain encastré et douche séparée vitrée",
      robinetterie: "nickel brossé", miroir: "grand miroir encadré et appliques", moulures: "moulures couronnées et cadrages larges", portes: "portes à 2 panneaux blanches", plafond: "gypse lisse, moulure couronnée",
    },
  },
];

/**
 * Applique une ambiance : remplit la description des éléments de la pièce. Les éléments déjà décrits sont gardés
 * (sauf `ecraser`), et un matériau du catalogue déjà relié n'est jamais retiré.
 */
export function appliquerAmbiance(piece: TypePiece | string, elements: ElementPlanche[], cleAmbiance: string, ecraser = false): ElementPlanche[] {
  const a = AMBIANCES.find((x) => x.cle === cleAmbiance);
  if (!a) return elements;
  const actuels = new Map(elements.map((e) => [e.cle, e]));
  return elementsDePiece(piece).flatMap((d) => {
    const e = actuels.get(d.cle);
    const proposee = a.descriptions[d.cle];
    if (!proposee) return e ? [e] : [];
    if (e && e.description && !ecraser) return [e];
    return [{ ...(e ?? { cle: d.cle }), description: proposee }];
  });
}

/** Critères du rendu IA tirés de la planche : « comptoir : quartz blanc, plancher : chêne… » (éléments décrits seulement). */
export function criteresRendu(piece: string, elements: ElementPlanche[]): string {
  const defs = elementsDePiece(piece);
  return elements
    .filter((e) => e.description)
    .map((e) => `${(defs.find((d) => d.cle === e.cle)?.libelle ?? e.cle).toLowerCase()} : ${e.description}`)
    .join(", ");
}

/** Pièce de la liste du formulaire de rendu (rendus/rendu-form.tsx, PIECES) pour un type de pièce. */
export function pieceRendu(piece: string): string {
  const m: Record<string, string> = { CUISINE: "Cuisine", SALLE_DE_BAIN: "Salle de bain", SALON: "Salon", CHAMBRE: "Chambre", SOUS_SOL: "Sous-sol" };
  return m[piece] ?? "Autre";
}

/** Consigne de rendu IA construite depuis la planche : pièce, style, puis chaque élément décrit. */
export function consigneRendu(p: { piece: string; libellePiece: string; style?: string | null; elements: ElementPlanche[] }): string {
  return [`${p.libellePiece.toLowerCase()} rénové`, p.style && `style ${p.style}`, criteresRendu(p.piece, p.elements), "photoréaliste, éclairage réaliste, haute qualité"].filter(Boolean).join(", ");
}
