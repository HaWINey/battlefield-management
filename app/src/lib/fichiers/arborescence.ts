/**
 * Arborescence d'un dossier téléversé (glissé ou choisi) : à partir des chemins
 * relatifs des fichiers (« Chantier/Photos/a.jpg »), la liste des dossiers à
 * recréer, parents d'abord. Code PUR, partagé navigateur/serveur.
 */

/** Nombre maximal de dossiers recréés en un envoi (garde-fou). */
export const MAX_DOSSIERS_ARBORESCENCE = 500;

/** Découpe un chemin relatif en segments propres (ignore « . », « .. », vides). */
export function segments(chemin: string): string[] {
  return chemin
    .replace(/\\/g, "/")
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "." && s !== "..");
}

/** Dossier parent d'un fichier (« Chantier/Photos »), ou "" s'il est à la racine. */
export function dossierDe(chemin: string): string {
  return segments(chemin).slice(0, -1).join("/");
}

/**
 * Chemins de DOSSIERS (« Chantier/Plans/Étage 2 ») → eux et tous leurs ancêtres,
 * normalisés, chaque parent avant ses enfants, sans doublon. Sert au serveur.
 */
export function dossiersEtAncetres(dossiers: string[]): string[] {
  const vus = new Set<string>();
  for (const d of dossiers) {
    const s = segments(d);
    for (let i = 1; i <= s.length; i++) vus.add(s.slice(0, i).join("/"));
  }
  return [...vus].sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b, "fr"));
}

/** Chemins de FICHIERS (« Chantier/Photos/a.jpg ») → dossiers à créer (sans le nom du fichier). */
export function dossiersACreer(chemins: string[]): string[] {
  return dossiersEtAncetres(chemins.map(dossierDe));
}

/** Nom du fichier seul : Chrome envoie « Dossier/sous/a.jpg » comme nom pour un dossier choisi. */
export function nomSeul(nom: string): string {
  return segments(nom).at(-1) ?? nom;
}

/** Nom affiché d'un dossier : dernier segment, tronqué à 120 caractères. */
export function nomDossier(chemin: string): string {
  return (segments(chemin).at(-1) ?? "Dossier").slice(0, 120);
}
