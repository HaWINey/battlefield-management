/**
 * Recherche globale (⌘K, L3-06) — module PUR : simplification du texte tapé (sans accents ni majuscules), détection d'un
 * numéro de téléphone, mots à chercher et classement. Le même traitement est fait côté SQL (`SQL_ACCENTS` / `SQL_SANS`,
 * voir globale.ts) pour que « levesque » trouve « Lévesque » et « oeuvre » trouve « Œuvre ».
 */

/** Lettres accentuées remplacées par translate() côté SQL (même longueur que SQL_SANS ; œ/æ traités à part). */
export const SQL_ACCENTS = "àâäáãåçéèêëíìîïñóòôöõúùûüýÿÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝŸ";
export const SQL_SANS = "aaaaaaceeeeiiiinooooouuuuyyAAAAAACEEEEIIIINOOOOOUUUUYY";

/** Nombre maximal de mots pris en compte (le reste est ignoré : requête bornée). */
export const MAX_MOTS = 6;
/** Longueur maximale de la requête lue. */
export const MAX_REQUETE = 120;

/** « Lévesque Œuvre » → « levesque oeuvre » : sans accents, minuscules, œ→oe, æ→ae, espaces resserrés. */
export function simplifier(t: string): string {
  return t
    .replace(/[œŒ]/g, "oe")
    .replace(/[æÆ]/g, "ae")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Chiffres d'un numéro de téléphone tapé (« 418 555-1234 », « (418) 555 », « +1 418… »), sinon null. Il faut au moins
 * 3 chiffres et presque que des chiffres (espaces, tirets, points, parenthèses, + permis). 11 chiffres commençant par 1
 * → le 1 de tête est retiré (les numéros sont gardés sous plusieurs formes : on compare les chiffres seulement).
 */
export function chiffresTelephone(q: string): string | null {
  const t = q.trim();
  if (!/^[\d\s().+-]+$/.test(t)) return null;
  let d = t.replace(/\D/g, "");
  if (d.length < 3) return null;
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  return d;
}

/** Mots simplifiés à trouver (chacun doit être dans au moins un champ de la fiche). */
export function motsDe(q: string): string[] {
  const s = simplifier(q.slice(0, MAX_REQUETE));
  return s ? [...new Set(s.split(" ").filter(Boolean))].slice(0, MAX_MOTS) : [];
}

/** Échappe %, _ et \ pour un LIKE (caractère d'échappement par défaut de PostgreSQL : \). */
export function echapperLike(t: string): string {
  return t.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Motif « contient » d'un LIKE, échappé. */
export const contient = (t: string): string => `%${echapperLike(t)}%`;

/**
 * Rang d'un libellé pour la requête (plus petit = mieux) : 0 = égal, 1 = commence par la requête ou un de ses mots
 * commence par elle, 2 = la contient ailleurs (ou trouvée par un autre champ). Même règle que le SQL de globale.ts.
 */
export function rang(libelle: string, q: string): 0 | 1 | 2 {
  const l = simplifier(libelle);
  const s = simplifier(q);
  if (!s) return 2;
  if (l === s) return 0;
  if (l.startsWith(s) || l.includes(` ${s}`)) return 1;
  return 2;
}

/** Requête analysée une seule fois : texte simplifié, mots, chiffres de téléphone. null = rien à chercher. */
export interface RequeteAnalysee {
  texte: string;
  mots: string[];
  chiffres: string | null;
}

export function analyser(q: string | null | undefined): RequeteAnalysee | null {
  const brut = (q ?? "").slice(0, MAX_REQUETE).trim();
  const texte = simplifier(brut);
  if (texte.length < 2) return null;
  return { texte, mots: motsDe(brut), chiffres: chiffresTelephone(brut) };
}
