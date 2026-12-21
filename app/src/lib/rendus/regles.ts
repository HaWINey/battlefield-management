/**
 * Règles PURES des rendus IA (lot 2 multi-soumissions) : consignes de retouche, nom d'un rendu enregistré, ordre avec
 * le « rendu final » en premier, bornes des lectures en image. Sans base ni fichier : testées dans regles.test.ts.
 */

export const LONGUEUR_MAX_CONSIGNE = 500;
/** Images au plus par appel de lecture en image (connecteur). */
export const MAX_IMAGES_PAR_APPEL = 4;
/** Côté long des images renvoyées au connecteur (px) et qualité JPEG. */
export const COTE_MAX_IMAGE = 1024;
export const QUALITE_IMAGE = 80;

/** Consigne d'une retouche à deux images : [photo d'origine, version actuelle]. */
export function consigneRetouche(changement: string): string {
  return (
    "La première image est la pièce réelle (photo d'origine). La deuxième image est la version actuelle du rendu. " +
    `Applique UNIQUEMENT ce changement à la version actuelle : ${changement}. ` +
    "Garde tout le reste de la version actuelle identique et reste fidèle à la pièce réelle : même géométrie, " +
    "mêmes murs, portes, fenêtres, éléments fixes et meubles conservés, même perspective et même éclairage. Photo réaliste."
  );
}

/** Consigne d'une retouche à UNE image (rendu déjà enregistré, sans sa photo d'origine). */
export function consigneRetoucheSeule(changement: string): string {
  return (
    `Cette image est le rendu actuel d'une pièce. Applique UNIQUEMENT ce changement : ${changement}. ` +
    "Garde tout le reste identique : même géométrie, mêmes murs, portes, fenêtres, éléments fixes et meubles, " +
    "même perspective et même éclairage. Photo réaliste."
  );
}

/** Nom du Document d'un rendu enregistré (« Rendu Cuisine — 01/12/2026.jpg »), comme l'écran l'a toujours fait. */
export function nomRenduEnregistre(piece: string, date: Date, ext: string): string {
  const dateStr = new Intl.DateTimeFormat("fr-CA", { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
  return `Rendu ${piece || "IA"} — ${dateStr}${ext}`;
}

/** Nouveau nom d'un rendu : l'extension d'origine est gardée (le type du fichier ne change pas). */
export function nomRenomme(ancien: string, nouveau: string): string | null {
  const sansControle = [...nouveau].map((c) => (c.charCodeAt(0) < 32 ? " " : c)).join("");
  const propre = sansControle.replace(/[\\/]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!propre) return null;
  const ext = /\.[a-z0-9]{2,4}$/i.exec(ancien)?.[0] ?? "";
  return ext && !propre.toLowerCase().endsWith(ext.toLowerCase()) ? `${propre}${ext}` : propre;
}

/** Ids sans doublon ni vide, ordre gardé, `max` au plus. */
export function bornerIds(ids: unknown, max = MAX_IMAGES_PAR_APPEL): string[] {
  const brut = Array.isArray(ids) ? ids : typeof ids === "string" ? [ids] : [];
  return [...new Set(brut.map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean))].slice(0, max);
}

/** Liste d'ids avec le rendu final EN PREMIER (ajouté s'il n'y était pas), puis les autres dans leur ordre ; `max` au plus. */
export function idsAvecFinal(ids: readonly string[], finalId: string | null | undefined, max = Infinity): string[] {
  const reste = [...new Set(ids)].filter((x) => x !== finalId);
  return (finalId ? [finalId, ...reste] : reste).slice(0, max);
}

/** Éléments ordonnés avec ceux marqués « finaux » en premier (ordre relatif gardé des deux côtés). */
export function ordreAvecFinal<T extends { id: string }>(items: readonly T[], finals: ReadonlySet<string> | readonly string[] | string | null | undefined): T[] {
  const ens = new Set(typeof finals === "string" ? [finals] : finals ? [...finals] : []);
  return [...items.filter((i) => ens.has(i.id)), ...items.filter((i) => !ens.has(i.id))];
}

/**
 * Réordonne une liste existante : `ordre` doit être une permutation de `actuels` (mêmes ids, rien d'ajouté). Les ids
 * absents de `ordre` gardent leur place relative à la fin. null si `ordre` contient un id étranger.
 */
export function reordonner(actuels: readonly string[], ordre: readonly string[]): string[] | null {
  const demandes = [...new Set(ordre)];
  if (demandes.some((x) => !actuels.includes(x))) return null;
  return [...demandes, ...actuels.filter((x) => !demandes.includes(x))];
}

/** Pages d'un PDF à montrer : celles demandées (1…nbPages), sinon les premières ; `max` au plus. */
export function pagesAVoir(demandees: unknown, nbPages: number, max = MAX_IMAGES_PAR_APPEL): number[] {
  const liste = Array.isArray(demandees) ? demandees : demandees == null || demandees === "" ? [] : [demandees];
  const ok = [...new Set(liste.map((p) => Number(p)).filter((p) => Number.isInteger(p) && p >= 1 && p <= nbPages))];
  return (ok.length ? ok : Array.from({ length: nbPages }, (_, i) => i + 1)).slice(0, max);
}

/** Dimensions après réduction « côté long ≤ max » (jamais d'agrandissement). */
export function dimensionsReduites(l: number, h: number, max = COTE_MAX_IMAGE): { largeur: number; hauteur: number } {
  if (!(l > 0 && h > 0)) return { largeur: 0, hauteur: 0 };
  const r = Math.min(1, max / Math.max(l, h));
  return { largeur: Math.round(l * r), hauteur: Math.round(h * r) };
}
