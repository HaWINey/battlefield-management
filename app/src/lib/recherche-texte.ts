/**
 * Recherche plein texte côté navigateur pour les listes cherchables (components/ui/liste-cherchable.tsx).
 * Sans majuscules ni accents (« ceramique » trouve « Céramique »), n'importe quelle partie du texte
 * (« marco » trouve « Marco Essai »), plusieurs mots = tous doivent se trouver (« marco plancher »).
 */
export function normaliserRecherche(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Vrai si chaque mot de `requete` apparaît quelque part dans `texte` (déjà normalisé ou non). */
export function correspond(texte: string, requete: string): boolean {
  const mots = normaliserRecherche(requete).split(" ").filter(Boolean);
  if (mots.length === 0) return true;
  const t = normaliserRecherche(texte);
  return mots.every((m) => t.includes(m));
}

/** Les éléments qui correspondent, ceux dont le libellé COMMENCE par la requête d'abord (ordre stable sinon). */
export function filtrer<T>(elements: T[], requete: string, texte: (e: T) => string, libelle: (e: T) => string): T[] {
  const q = normaliserRecherche(requete);
  if (!q) return elements;
  const trouves = elements.filter((e) => correspond(texte(e), q));
  const debut = trouves.filter((e) => normaliserRecherche(libelle(e)).startsWith(q));
  return debut.length ? [...debut, ...trouves.filter((e) => !debut.includes(e))] : trouves;
}
