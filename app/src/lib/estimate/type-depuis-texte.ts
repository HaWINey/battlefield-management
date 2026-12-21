import type { TypeSoumission } from "./types";

/** Type de soumission deviné depuis la demande du client (le choix reste modifiable). */
export function typeDepuisTexte(texte: string): TypeSoumission {
  const t = texte.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const interieur = /cuisine|salle de bain|salle d.eau|sous-sol|douche|vanite|armoire|comptoir|ceramique|plancher|gypse|peinture|platre|renovation interieure|toilette|bain\b/.test(t);
  const exterieur = /pave|patio|terrasse|muret|amenagement|paysag|entree|asphalte|gazon|excavation|terrassement|cour arriere|bordure|pierre|drain/.test(t);
  return interieur && !exterieur ? "RENOVATION_INTERIEURE" : "EXTERIEUR";
}
