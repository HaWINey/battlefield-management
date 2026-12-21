/**
 * Règles du préchargement « à l'intention » (components/prechargement-intention.tsx). Module neutre : testable sans DOM.
 */

/** Survol minimal avant de précharger (évite de précharger chaque ligne d'un tableau traversé par la souris). */
export const DELAI_SURVOL_MS = 80;
/** Navigation par lien plus longue que ce délai : barre de progression en haut de l'écran. */
export const DELAI_BARRE_MS = 150;
/** Un lien préchargé ne l'est pas de nouveau avant ce délai (= staleTimes de next.config.mjs). */
export const FRAICHEUR_MS = 25_000;

/**
 * Pages JAMAIS préchargées : l'affichage a un effet (ex. /demarrage marque l'assistant comme vu), ou ce ne sont pas des
 * pages de l'application (API, fichiers, déconnexion).
 */
const EXCLUS = [/^\/api(\/|$)/, /^\/reglages(\/|$)/, /^\/demarrage(\/|$)/, /^\/_next\//, /^\/login(\/|$)/, /^\/portail(\/|$)/, /^\/export(\/|$)/];

interface LienMinimal {
  getAttribute(nom: string): string | null;
  hasAttribute(nom: string): boolean;
}

/** Adresse (chemin + requête) à précharger pour ce lien, ou null. */
export function cibleDePrechargement(a: LienMinimal | null, ici: { origin: string; pathname: string; search: string }): string | null {
  if (!a) return null;
  const brut = a.getAttribute("href");
  if (!brut || brut.startsWith("#") || a.hasAttribute("download") || a.hasAttribute("data-sans-prechargement")) return null;
  const cible = a.getAttribute("target");
  if (cible && cible !== "_self") return null;
  let url: URL;
  try {
    url = new URL(brut, ici.origin);
  } catch {
    return null;
  }
  if (url.origin !== ici.origin) return null;
  if (EXCLUS.some((r) => r.test(url.pathname))) return null;
  if (/\.[a-z0-9]{2,5}$/i.test(url.pathname)) return null; // fichier (pdf, png…)
  if (url.pathname === ici.pathname && url.search === ici.search) return null;
  return url.pathname + url.search;
}

/** Adresse (chemin + requête) d'une navigation interne déclenchée par ce lien (barre de progression), ou null. */
export function cibleDeNavigation(a: LienMinimal | null, ici: { origin: string; pathname: string; search: string }): string | null {
  if (!a) return null;
  const brut = a.getAttribute("href");
  if (!brut || brut.startsWith("#") || a.hasAttribute("download")) return null;
  const cible = a.getAttribute("target");
  if (cible && cible !== "_self") return null;
  let url: URL;
  try {
    url = new URL(brut, ici.origin);
  } catch {
    return null;
  }
  if (url.origin !== ici.origin) return null;
  if (url.pathname === ici.pathname && url.search === ici.search) return null;
  return url.pathname + url.search;
}
