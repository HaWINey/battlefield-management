/** Échelles « rondes » pour les axes des graphiques (0 $, 10 000 $, 20 000 $…) et dates courtes déterministes (rendu serveur = navigateur). */

const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/** Pas « rond » (1, 2, 2,5, 5 × 10^k) le plus proche au-dessus de `brut`. */
export function pasRond(brut: number): number {
  if (!(brut > 0) || !Number.isFinite(brut)) return 1;
  const p = 10 ** Math.floor(Math.log10(brut));
  const f = brut / p;
  const m = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return m * p;
}

/** Graduations rondes couvrant [min, max] (zéro toujours inclus), environ `n` intervalles. */
export function echelle(min: number, max: number, n = 4): { bas: number; haut: number; graduations: number[] } {
  const lo = Math.min(0, min);
  const hi = Math.max(0, max);
  if (lo === hi) return { bas: 0, haut: 1, graduations: [0] };
  const pas = pasRond((hi - lo) / n);
  const bas = Math.floor(lo / pas) * pas;
  const haut = Math.ceil(hi / pas) * pas;
  const graduations: number[] = [];
  for (let v = bas; v <= haut + pas / 1e6; v += pas) graduations.push(Math.round(v * 100) / 100 || 0);
  return { bas, haut, graduations };
}

/** Montant arrondi au dollar, espace fine comme séparateur : « 12 345 $ », « −2 300 $ ». */
export function dollars(v: number): string {
  const r = Math.round(v);
  const abs = Math.abs(r).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${r < 0 ? "−" : ""}${abs} $`;
}

/** Date AAAA-MM-JJ → « 12 mars 2026 » (ou « 12 mars » sans l'année). */
export function dateCourte(ymd: string, avecAnnee = true): string {
  const [a, m, j] = ymd.slice(0, 10).split("-").map(Number);
  if (!a || !m || !j) return ymd;
  return `${j} ${MOIS[m - 1]}${avecAnnee ? ` ${a}` : ""}`;
}
