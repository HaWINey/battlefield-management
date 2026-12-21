/**
 * AMÉNAGEMENTS INTÉRIEURS des armoires (F3 du plan « options du configurateur ») : registre, choix PAR ARMOIRE.
 * Module PUR, sans dépendance (importé par schema.ts) : la compatibilité avec l'armoire (largeur, hauteur, genre) est
 * dans scene/regles.ts (règles déclaratives), la géométrie dans rendu/amenagements.ts.
 *
 * Où vit un aménagement :
 *  - posé par l'équipe dans le plan : champ `amenagements` d'un module d'armoire (opérations `amenagement.poser` /
 *    `amenagement.retirer`) ;
 *  - choisi par le client : `choix.amenagements[idModule]` = la liste COMPLÈTE de cette armoire (remplace celle du plan ;
 *    [] = aucun aménagement). Offert au client seulement si la scène a `amenagements` (opération `amenagements.offrir`,
 *    ou réglages de l'entreprise à la création). Scène sans ce champ (configurateurs d'avant) : rien d'offert.
 *
 * Un aménagement occupe un EMPLACEMENT de l'armoire : « tiroir » (le tiroir du haut d'un bas), « corps » (derrière la
 * porte, ou la façade devenue tiroir), « lumiere ». Un seul par emplacement : en choisir un autre remplace le premier.
 * Certains changent la façade (poubelle, casseroles, range-épices : la porte devient un tiroir qui glisse) ; le métré
 * et l'export ébéniste comptent alors un tiroir au lieu d'une porte.
 */

export const CLES_AMENAGEMENTS = [
  "poubelle2", "poubelle3", "tiroirsAnglaise", "rangeEpices", "separateurs", "ustensiles", "couteaux", "casseroles",
  "gardeManger", "mixerLift", "eclairage",
] as const;
export type CleAmenagement = (typeof CLES_AMENAGEMENTS)[number];

export type EmplacementAmenagement = "tiroir" | "corps" | "lumiere";

export interface DefAmenagement {
  cle: CleAmenagement;
  /** Nom complet (éditeur, planche, devis de l'ébéniste). */
  nom: string;
  /** Nom court pour la page client. */
  court: string;
  emplacement: EmplacementAmenagement;
  /**
   * Façade : « tiroir » = la porte du bas devient un tiroir (une seule façade de corps) ; « pleine » = une seule
   * façade-tiroir de toute la hauteur (le tiroir du haut disparaît). Absent : la façade ne change pas.
   */
  facade?: "tiroir" | "pleine";
  /** Le tiroir du haut disparaît (porte pleine hauteur : tablette pour mélangeur qui se lève). */
  sansTiroirHaut?: boolean;
  /** Une ligne pour l'ébéniste (quincaillerie à prévoir). */
  detail: string;
}

export const AMENAGEMENTS: readonly DefAmenagement[] = [
  { cle: "poubelle2", nom: "Poubelle et recyclage sur glissière (2 bacs)", court: "Poubelle et recyclage, 2 bacs", emplacement: "corps", facade: "tiroir", detail: "glissières pleine extension, cadre et 2 bacs ; la façade suit la glissière" },
  { cle: "poubelle3", nom: "Poubelle et recyclage sur glissière (3 bacs)", court: "Poubelle et recyclage, 3 bacs", emplacement: "corps", facade: "tiroir", detail: "glissières pleine extension, cadre et 3 bacs ; la façade suit la glissière" },
  { cle: "tiroirsAnglaise", nom: "Tiroirs à l'anglaise derrière la porte", court: "Tiroirs à l'anglaise", emplacement: "corps", detail: "3 tiroirs intérieurs bas (roll-out) sur glissières, derrière la porte" },
  { cle: "rangeEpices", nom: "Range-épices coulissant", court: "Range-épices coulissant", emplacement: "corps", facade: "pleine", detail: "colonne coulissante pleine hauteur avec étagères à épices ; façade sur la glissière" },
  { cle: "separateurs", nom: "Séparateurs à plaques et plateaux", court: "Séparateurs à plaques", emplacement: "corps", detail: "cloisons verticales amovibles, sans tablette" },
  { cle: "ustensiles", nom: "Tiroir à ustensiles avec organisateur", court: "Organisateur à ustensiles", emplacement: "tiroir", detail: "organisateur à compartiments dans le tiroir du haut" },
  { cle: "couteaux", nom: "Organisateur de tiroir à couteaux", court: "Organisateur à couteaux", emplacement: "tiroir", detail: "bloc à couteaux encastré dans le tiroir du haut" },
  { cle: "casseroles", nom: "Tiroir à casseroles profond avec séparateurs de couvercles", court: "Tiroir à casseroles profond", emplacement: "corps", facade: "tiroir", detail: "tiroir profond sur glissières robustes, séparateurs de couvercles" },
  { cle: "gardeManger", nom: "Garde-manger avec tiroirs intérieurs", court: "Garde-manger à tiroirs", emplacement: "corps", detail: "4 à 6 tiroirs intérieurs (roll-out) derrière les portes de la colonne" },
  { cle: "mixerLift", nom: "Tablette pour mélangeur qui se lève", court: "Tablette pour mélangeur qui se lève", emplacement: "corps", sansTiroirHaut: true, detail: "mécanisme de levage (mixer lift) et tablette ; porte pleine hauteur, sans tiroir du haut ni tablette fixe" },
  { cle: "eclairage", nom: "Éclairage intérieur", court: "Éclairage intérieur", emplacement: "lumiere", detail: "ruban DEL à l'intérieur, interrupteur de porte ; sortie électrique à prévoir" },
];

export const DEF_AMENAGEMENT: Record<CleAmenagement, DefAmenagement> = Object.fromEntries(AMENAGEMENTS.map((a) => [a.cle, a])) as Record<CleAmenagement, DefAmenagement>;

export const TITRES_EMPLACEMENTS: Record<EmplacementAmenagement, string> = {
  corps: "Intérieur de l'armoire",
  tiroir: "Tiroir du haut",
  lumiere: "Éclairage",
};

/** Types de modules qui reçoivent des aménagements (une armoire = un module). */
export const TYPES_AVEC_AMENAGEMENTS = ["armoireBas", "armoireHaut", "colonne", "armoireJusquauComptoir"] as const;

export function estCleAmenagement(v: unknown): v is CleAmenagement {
  return typeof v === "string" && (CLES_AMENAGEMENTS as readonly string[]).includes(v);
}

/**
 * Liste propre : clés connues seulement, sans doublon, une seule par emplacement (la DERNIÈRE gagne : c'est la plus
 * récente), dans l'ordre du registre.
 */
export function normaliserAmenagements(v: unknown): CleAmenagement[] {
  const parEmplacement = new Map<EmplacementAmenagement, CleAmenagement>();
  for (const x of Array.isArray(v) ? v : []) if (estCleAmenagement(x)) parEmplacement.set(DEF_AMENAGEMENT[x].emplacement, x);
  const corps = parEmplacement.get("corps");
  // façade pleine hauteur (range-épices) ou porte pleine hauteur (mélangeur) : plus de tiroir du haut à aménager
  if (corps && (DEF_AMENAGEMENT[corps].facade === "pleine" || DEF_AMENAGEMENT[corps].sansTiroirHaut)) parEmplacement.delete("tiroir");
  const garde = new Set(parEmplacement.values());
  return CLES_AMENAGEMENTS.filter((k) => garde.has(k));
}

/** Le tiroir du haut de l'armoire disparaît-il avec ces aménagements ? */
export function retireTiroirHaut(liste: readonly string[] | undefined): boolean {
  return (liste ?? []).some((k) => estCleAmenagement(k) && (DEF_AMENAGEMENT[k].facade === "pleine" || !!DEF_AMENAGEMENT[k].sansTiroirHaut));
}

/** Ajoute un aménagement (remplace celui du même emplacement). */
export function avecAmenagement(liste: readonly string[] | undefined, cle: CleAmenagement): CleAmenagement[] {
  return normaliserAmenagements([...(liste ?? []), cle]);
}

/** Retire un aménagement (ou tous si `cle` est absent). */
export function sansAmenagement(liste: readonly string[] | undefined, cle?: CleAmenagement): CleAmenagement[] {
  return cle ? normaliserAmenagements((liste ?? []).filter((x) => x !== cle)) : [];
}

/** Aménagement qui change la façade (porte → tiroir, ou façade-tiroir pleine hauteur), s'il y en a un. */
export function facadeAmenagee(liste: readonly string[] | undefined): "tiroir" | "pleine" | null {
  for (const k of liste ?? []) { const f = estCleAmenagement(k) ? DEF_AMENAGEMENT[k].facade : undefined; if (f) return f; }
  return null;
}

/** Aménagements offerts au client par une scène (null : rien d'offert). */
export function amenagementsOfferts(scene: { amenagements?: { offerts?: string[]; visibleClient?: boolean } }): CleAmenagement[] | null {
  const a = scene.amenagements;
  if (!a) return null;
  return a.offerts?.length ? CLES_AMENAGEMENTS.filter((k) => a.offerts!.includes(k)) : [...CLES_AMENAGEMENTS];
}

/** Liste lisible : « poubelle et recyclage sur glissière (2 bacs), éclairage intérieur ». */
export function texteAmenagements(liste: readonly string[] | undefined, court = false): string {
  return (liste ?? []).filter(estCleAmenagement).map((k) => (court ? DEF_AMENAGEMENT[k].court : DEF_AMENAGEMENT[k].nom)).map((t, i) => (i === 0 ? t : t.charAt(0).toLowerCase() + t.slice(1))).join(", ");
}
