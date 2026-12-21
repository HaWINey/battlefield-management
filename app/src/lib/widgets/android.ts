/**
 * Widgets (vague 18) — Android : UNE voie, l'app « KWGT Kustom Widget Maker » (Play Store, gratuite ; la version Pro
 * payante n'est pas nécessaire pour un widget fait à la main). Sa fonction `wg()` lit un JSON sur le web : chaque texte du
 * widget KWGT reçoit une formule qui pointe vers le lien de widgets du CRM. Pas d'application native : le CRM ne peut pas
 * dessiner lui-même sur l'écran d'accueil d'Android. KWGT décide du rythme de mise à jour (souvent 15 à 60 min).
 */
export interface FormuleKwgt {
  /** Numéro du widget dans le lien (1 à 6). */
  numero: number;
  titre: string;
  /** Formule du titre du widget. */
  formuleTitre: string;
  /** Formule de la ligne résumée (chiffre + libellé, ou premières lignes d'une liste). */
  formuleResume: string;
}

/** Formules KWGT à coller dans des éléments « Texte ». Lève si l'URL n'est pas un lien de widgets du CRM en https. */
export function formulesKwgt(urlDonnees: string, titres: string[]): FormuleKwgt[] {
  if (!/^https:\/\/[^/\s"'`]+\/api\/widgets\/ecran\/[A-Za-z0-9_-]+$/.test(urlDonnees)) throw new Error("Lien de widgets invalide.");
  return titres.slice(0, 6).map((titre, i) => ({
    numero: i + 1,
    titre,
    formuleTitre: `$wg("${urlDonnees}", json, ".widgets[${i}].titre")$`,
    formuleResume: `$wg("${urlDonnees}", json, ".widgets[${i}].resume")$`,
  }));
}

/** Étapes affichées dans la page, dans l'ordre. */
export const ETAPES_KWGT: readonly string[] = [
  "Installez « KWGT Kustom Widget Maker » depuis le Play Store.",
  "Appui long sur l'écran d'accueil → Widgets → KWGT → posez un widget (taille au choix), puis touchez-le pour l'ouvrir dans KWGT.",
  "Ajoutez un élément « Texte » par ligne voulue ; dans son champ Texte, collez une des formules ci-dessous.",
  "Dans « Touch » de l'élément, choisissez « Open link » et mettez l'adresse du CRM. Enregistrez (disquette en haut).",
];
