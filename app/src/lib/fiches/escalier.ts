/**
 * Escalier relevé sur place : hauteur de marche et giron calculés à partir de la hauteur totale, de la
 * longueur de la volée et du nombre de contremarches, puis comparés aux REPÈRES du Code pour un escalier
 * privé de logement (Code de construction du Québec, partie 9). Module PUR.
 *
 * Ce sont des repères pour ne rien oublier sur place, pas un avis de conformité : la version du Code en
 * vigueur et le cas particulier (issue, escalier commun, bâtiment existant) restent à valider.
 */
export const REPERES_ESCALIER = {
  contremarcheMinMm: 125,
  contremarcheMaxMm: 200,
  gironMinMm: 210,
  gironMaxMm: 355,
  largeurMinMm: 860,
  echappeeMinMm: 1950,
} as const;

export interface EscalierReleve {
  /** Hauteur totale à monter, de plancher fini à plancher fini. */
  hauteurMm: number | null;
  /** Longueur horizontale de la volée (du nez de la première marche au nez du palier). */
  courseMm: number | null;
  largeurMm: number | null;
  echappeeMm: number | null;
  /** Nombre de contremarches (hauteurs à monter) ; une volée droite a une marche de moins. */
  nbContremarches: number | null;
}

export interface EscalierCalcule {
  contremarcheMm: number | null;
  gironMm: number | null;
  /** Nombre de contremarches qui donnerait une hauteur de marche confortable (autour de 7 1/2 po), si la hauteur est connue. */
  nbSuggere: number | null;
  /** Ce qui sort des repères, en clair. */
  alertes: string[];
  /** Vrai seulement si tout ce qu'il faut a été mesuré ET rien ne sort des repères. */
  conforme: boolean;
  /** Mesures encore à prendre pour pouvoir conclure. */
  manque: string[];
}

const po = (mm: number): string => `${(mm / 25.4).toFixed(1).replace(".", ",")} po`;

export function verifierEscalier(e: EscalierReleve): EscalierCalcule {
  const R = REPERES_ESCALIER;
  const n = e.nbContremarches && e.nbContremarches > 0 ? e.nbContremarches : null;
  const contremarcheMm = e.hauteurMm !== null && n ? Math.round((e.hauteurMm / n) * 10) / 10 : null;
  // Volée droite : n contremarches = n − 1 girons (le dernier « giron » est le plancher du haut).
  const gironMm = e.courseMm !== null && n && n > 1 ? Math.round((e.courseMm / (n - 1)) * 10) / 10 : null;
  const nbSuggere = e.hauteurMm !== null && e.hauteurMm > 0 ? Math.max(1, Math.ceil(e.hauteurMm / 190)) : null;
  const alertes: string[] = [];
  const manque: string[] = [];
  if (e.hauteurMm === null) manque.push("hauteur totale");
  if (e.courseMm === null) manque.push("longueur de la volée");
  if (!n) manque.push("nombre de contremarches");
  if (e.largeurMm === null) manque.push("largeur");
  if (e.echappeeMm === null) manque.push("échappée");
  if (contremarcheMm !== null) {
    if (contremarcheMm > R.contremarcheMaxMm) alertes.push(`hauteur de marche de ${po(contremarcheMm)}, plus que le maximum de ${po(R.contremarcheMaxMm)}`);
    else if (contremarcheMm < R.contremarcheMinMm) alertes.push(`hauteur de marche de ${po(contremarcheMm)}, moins que le minimum de ${po(R.contremarcheMinMm)}`);
  }
  if (gironMm !== null) {
    if (gironMm < R.gironMinMm) alertes.push(`giron de ${po(gironMm)}, moins que le minimum de ${po(R.gironMinMm)}`);
    else if (gironMm > R.gironMaxMm) alertes.push(`giron de ${po(gironMm)}, plus que le maximum de ${po(R.gironMaxMm)}`);
  }
  if (e.largeurMm !== null && e.largeurMm < R.largeurMinMm) alertes.push(`largeur de ${po(e.largeurMm)}, moins que le minimum de ${po(R.largeurMinMm)}`);
  if (e.echappeeMm !== null && e.echappeeMm < R.echappeeMinMm) alertes.push(`échappée de ${po(e.echappeeMm)}, moins que le minimum de ${po(R.echappeeMinMm)}`);
  return { contremarcheMm, gironMm, nbSuggere, alertes, manque, conforme: manque.length === 0 && alertes.length === 0 };
}
