/** Date de validité d'une soumission donnée en AAAA-MM-JJ — code PUR (aucun fuseau : la date est une date de calendrier). */

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** « 2027-04-30 » valide (vraie date du calendrier) ? */
export function dateValiditeValide(iso: unknown): iso is string {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [a, m, j] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCFullYear() === a && d.getUTCMonth() === m - 1 && d.getUTCDate() === j;
}

/** « 2027-04-30 » → « 30 avril 2027 » (« 1er » le premier du mois), même forme que valideJusquau(). */
export function dateLongueIso(iso: string): string {
  const [a, m, j] = iso.split("-").map(Number);
  return `${j === 1 ? "1er" : j} ${MOIS[m - 1]} ${a}`;
}
