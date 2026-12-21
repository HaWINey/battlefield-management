/**
 * Plan 20 étape 3 — retrouver le montant HORS TAXES d'une transaction bancaire (toujours TTC), pour créer la dépense
 * avec le même total au cent près que le relevé. Module pur.
 *
 * createExpense calcule : tps = arrondi(HT × tauxTps), tvq = arrondi(HT × tauxTvq), total = HT + tps + tvq.
 * À cause des arrondis, HT = TTC ÷ 1,14975 arrondi ne redonne pas toujours le TTC : on essaie les cents voisins.
 */
const arrondi = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function totalDepuisHt(ht: number, tauxTps: number, tauxTvq: number): number {
  return arrondi(ht + arrondi(ht * tauxTps) + arrondi(ht * tauxTvq));
}

/** HT dont le total recalculé égale `ttc` (exact = true), sinon le plus proche (écart d'un cent possible). */
export function htDepuisTtc(ttc: number, tauxTps: number, tauxTvq: number): { ht: number; exact: boolean } {
  const base = arrondi(ttc / (1 + tauxTps + tauxTvq));
  let meilleur = base;
  let ecart = Math.abs(totalDepuisHt(base, tauxTps, tauxTvq) - ttc);
  for (let d = -3; d <= 3; d++) {
    const ht = arrondi(base + d / 100);
    if (ht <= 0) continue;
    const e = Math.abs(totalDepuisHt(ht, tauxTps, tauxTvq) - ttc);
    if (e < ecart - 1e-9) { meilleur = ht; ecart = e; }
  }
  return { ht: meilleur, exact: ecart < 0.005 };
}
