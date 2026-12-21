/**
 * Répare un texte dont les accents ont été cassés en route (« remarquÃ© » au lieu de « remarqué »).
 *
 * Vu le 2026-12-09 sur un long texto reçu en MMS : l'opérateur a transmis l'UTF-8 relu comme du Latin-1 / Windows-1252.
 * Le webhook décode bien ce qu'il reçoit ; c'est le texte reçu qui est déjà cassé. On ne répare que si :
 *  - le texte contient une séquence typique (Ã ou Â suivi d'un octet de suite, ou « â€ ») ;
 *  - tous ses caractères tiennent sur un octet en Windows-1252 ;
 *  - relu en UTF-8 strict, il est valide.
 * Sinon le texte est rendu tel quel : un vrai « Ã » dans un message normal ne passe pas ces trois conditions ensemble.
 */

// Caractères Windows-1252 de 0x80 à 0x9F (les autres octets valent leur point de code Latin-1).
const CP1252: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8a,
  "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97,
  "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f,
};

const SUITE = "[\\u0080-\\u00BF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]";
const INDICE = new RegExp(`[ÃÂ]${SUITE}|â€|â‚¬`);

export function reparerAccentsCasses(texte: string): string {
  if (!texte || !INDICE.test(texte)) return texte;
  const octets = new Uint8Array(texte.length);
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    const code = texte.charCodeAt(i);
    const octet = CP1252[c] ?? (code <= 0xff ? code : -1);
    if (octet < 0) return texte; // un caractère hors Windows-1252 : ce n'est pas un texte cassé de bout en bout
    octets[i] = octet;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(octets);
  } catch {
    return texte;
  }
}
