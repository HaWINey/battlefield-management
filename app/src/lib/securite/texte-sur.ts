/**
 * Nettoyage des textes venus de l'extérieur (formulaire du site, Meta, visualiseur) : une donnée, jamais une
 * instruction ni un lien glissé dans un texto signé Exemple.
 */

/** Caractères de contrôle (sauf saut de ligne si permis) et Unicode invisible (format, bidi, zéro-largeur). */
const CONTROLE = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g;
const CONTROLE_ET_LIGNES = /[\u0000-\u001F\u007F-\u009F]/g;
const INVISIBLES = /[\p{Cf}͏ᅟᅠ឴឵᠋-᠏ㅤﾠ︀-️]/gu;

/** Retire contrôle + invisibles, normalise (NFC). `multiligne` garde les sauts de ligne. */
export function nettoyerTexte(brut: unknown, multiligne = false): string {
  if (typeof brut !== "string") return "";
  let s = brut.normalize("NFC").replace(/\r\n?/g, "\n").replace(INVISIBLES, "");
  s = multiligne ? s.replace(CONTROLE, "") : s.replace(CONTROLE_ET_LIGNES, " ").replace(/\s+/g, " ");
  return s.trim();
}

/**
 * Nom (prénom, ville) qu'on peut insérer dans un texto ou un courriel : lettres, espaces, trait d'union et
 * apostrophe seulement (aucun chiffre, point ni barre oblique → aucun lien, aucun numéro), coupé à `max`.
 */
export function nomPourMessage(brut: unknown, max = 50): string {
  return nettoyerTexte(brut)
    .replace(/[^\p{L}\p{M} '’-]/gu, "")
    .replace(/(?<![\p{L}\p{M}])[-'’]+|[-'’]+(?![\p{L}\p{M}])/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}
