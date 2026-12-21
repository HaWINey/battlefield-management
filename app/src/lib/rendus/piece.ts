/**
 * Pièce proposée d'office au rendu IA, devinée depuis la demande du lead (titre + description). Module PUR.
 * Les valeurs sont celles de la liste PIECES de rendus/rendu-form.tsx ; rien de reconnu → undefined (1re pièce).
 */
const REGLES: [RegExp, string][] = [
  [/salle\s*(de|d')\s*bain|douche|baignoire|vanit/i, "Salle de bain"],
  [/cuisine|armoire|comptoir|dosseret|[iî]lot/i, "Cuisine"],
  [/sous-sol|sous sol/i, "Sous-sol"],
  [/fa[cç]ade|rev[eê]tement ext|toiture|galerie/i, "Façade"],
  [/pav[eé]|patio|terrass|am[eé]nagement|cour\b|paysag|muret|entr[eé]e de garage|asphalte/i, "Cour / aménagement extérieur"],
  [/salon/i, "Salon"],
  [/chambre/i, "Chambre"],
];

export function pieceDepuisTexte(texte: string | null | undefined): string | undefined {
  if (!texte) return undefined;
  return REGLES.find(([re]) => re.test(texte))?.[1];
}

/** Adresse de retour acceptée : chemin interne seulement (jamais « //hote » ni une URL complète). */
export function retourInterne(v: string | string[] | undefined | null): string | null {
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.startsWith("/") && !s.startsWith("//") && !s.includes("\\") ? s : null;
}

/** Légende d'un rendu dans la soumission, tirée du nom du fichier (« Rendu Cuisine — 21/11/2026.jpg » → « Cuisine »). */
export function legendeRendu(nom: string): string {
  const sansExt = nom.replace(/\.[a-z0-9]{2,4}$/i, "");
  const piece = sansExt.replace(/^Rendu\s+/i, "").replace(/\s+—\s+\d{2}\/\d{2}\/\d{4}$/, "").trim();
  return piece === "IA" ? "" : piece;
}
