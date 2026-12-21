/**
 * Modalités de paiement d'une soumission : 2 à 4 versements en % (20/80, 30/70, 30/30/40…), choisis dans le
 * constructeur avant de générer. Module pur, partagé par le PDF, le DOCX, la page de signature et le connecteur.
 *
 * Compatibilité : `acomptePct` reste le 1er versement (tout le code existant le lit) ; un brouillon sans
 * `versements` vaut [acomptePct, 100 − acomptePct] (« acompte à la signature, solde à la fin »).
 */

/** Choix offerts dans le constructeur (le 1er = défaut). */
export const MODALITES_PAIEMENT: readonly (readonly number[])[] = [
  [20, 80],
  [30, 70],
  [40, 60],
  [50, 50],
  [30, 30, 40],
  [25, 25, 50],
  [25, 25, 25, 25],
];

export const texteModalite = (v: readonly number[]) => v.join(" / ");

/** Valide : 2 à 4 entiers de 5 à 95, total 100. */
export function versementsValides(v: unknown): v is number[] {
  return (
    Array.isArray(v) &&
    v.length >= 2 &&
    v.length <= 4 &&
    v.every((x) => Number.isInteger(x) && x >= 5 && x <= 95) &&
    v.reduce((a: number, b: number) => a + b, 0) === 100
  );
}

/** « 30/30/40 », « 30-70 », « 30 30 40 » → [30, 30, 40] ; invalide → null. */
export function lireModalite(texte: string): number[] | null {
  const v = texte.split(/[\s/,;-]+/).filter(Boolean).map((x) => Number(x.replace("%", "")));
  return versementsValides(v) ? v : null;
}

/** Versements du brouillon (défaut : acompte + solde). */
export function versementsDe(d: { acomptePct: number; versements?: number[] | null }): number[] {
  if (versementsValides(d.versements)) return d.versements;
  const a = Number.isFinite(d.acomptePct) && d.acomptePct > 0 && d.acomptePct < 100 ? Math.round(d.acomptePct) : 20;
  return [a, 100 - a];
}

/** Moment de chaque versement. */
export function momentsVersements(n: number): string[] {
  if (n <= 2) return ["à la signature", "à la fin des travaux"];
  if (n === 3) return ["à la signature", "à mi-chantier", "à la fin des travaux"];
  return ["à la signature", "au début des travaux", "à mi-chantier", "à la fin des travaux"];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Montants (au cent) ; le dernier versement absorbe l'arrondi : la somme vaut toujours le total. */
export function montantsVersements(ttc: number, v: number[]): number[] {
  const m = v.slice(0, -1).map((p) => r2((ttc * p) / 100));
  return [...m, r2(ttc - m.reduce((a, b) => a + b, 0))];
}

/** « 30 % à la signature, 30 % à mi-chantier et 40 % à la fin des travaux » (avec montants si `ttc`). */
export function phraseVersements(v: number[], ttc?: number, argent?: (n: number) => string): string {
  const moments = momentsVersements(v.length);
  const montants = ttc != null && argent ? montantsVersements(ttc, v) : null;
  const morceaux = v.map((p, i) => `${p}\u00a0% ${moments[i]}${montants ? ` (${argent!(montants[i])})` : ""}`);
  return morceaux.length > 1 ? `${morceaux.slice(0, -1).join(", ")} et ${morceaux[morceaux.length - 1]}` : morceaux[0];
}
