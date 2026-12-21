/**
 * Détecteur de prix UNIQUE de la garde d'envoi (L1-01) — module PUR.
 *
 * Union des deux détecteurs historiques : `contientUnPrix` (lib/marketing/publication.ts : « 2 500 $ », « $2500 »,
 * « 45$/pi² », « 1,5 k$ », « 300 dollars », « piastres ») et `contientMontant` (lib/courriel/transactionnels.ts :
 * espaces insécables, « 4599 CAD »). Pas les autres nombres : années, téléphones, licence RBQ, adresses, heures.
 * Les deux anciens noms restent en place pour leurs appelants (à faire pointer ici quand ils seront reclassés).
 */

const AVEC_SYMBOLE = /\d[\d\s.,  ]*\s?(k\s?)?\$|\$\s?\d/i;
const EN_MOTS = /\d[\d\s.,  ]*\s?(dollars?|piastres?|CAD)\b/i;

/** Vrai si le texte contient un montant d'argent. */
export function contientUnPrix(texte: string): boolean {
  const t = texte || "";
  return AVEC_SYMBOLE.test(t) || EN_MOTS.test(t);
}

/** Entités HTML courantes → caractères (assez pour la détection : &nbsp;, &#36;, &dollar;…). */
function decoderEntites(s: string): string {
  return s
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/&dollar;|&#36;|&#x24;/gi, "$")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

/**
 * Texte VISIBLE d'un courriel HTML : sans <head>, <style>, <script>, commentaires, balises ni attributs (un
 * « width:100% » ou une couleur ne doivent jamais passer pour un prix), entités décodées.
 */
export function texteVisibleHtml(html: string): string {
  return decoderEntites(
    (html || "")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/[ \t]+/g, " ")
    .trim();
}

/** Texte analysé d'un courriel : sujet + texte brut + texte visible du HTML. */
export function texteDuCourriel(c: { subject?: string | null; text?: string | null; html?: string | null }): string {
  return [c.subject ?? "", c.text ?? "", texteVisibleHtml(c.html ?? "")].filter(Boolean).join("\n");
}
