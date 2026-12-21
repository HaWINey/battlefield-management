/**
 * Un courriel reçu avec des images insérées dans le texte (Outlook, Apple Mail) laisse des renvois bruts
 * « [cid:e39306fd-…@CANP288.PROD.OUTLOOK.COM] » dans le corps. À l'affichage, on les remplace par une seule mention
 * lisible ; le texte enregistré n'est pas modifié. PUR.
 */
export function sansRenvoisImages(texte: string): string {
  let n = 0;
  const sans = texte
    .replace(/^[ \t]*\[cid:[^\]\s]{3,200}\][ \t]*\n?/gim, () => { n++; return ""; }) // renvoi seul sur sa ligne
    .replace(/[ \t]*\[cid:[^\]\s]{3,200}\][ \t]*/gi, () => { n++; return " "; }); // renvoi dans une phrase
  if (!n) return texte;
  const mention = n === 1 ? "(1 image insérée dans le courriel)" : `(${n} images insérées dans le courriel)`;
  const propre = sans.replace(/\n{3,}/g, "\n\n").trimEnd();
  return propre ? `${propre}\n${mention}` : mention;
}
