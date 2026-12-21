// Taxes du Québec. Paramétrables au cas où les taux changent.
export const TPS_RATE = 0.05; // 5 %
export const TVQ_RATE = 0.09975; // 9,975 %
/** Prix avec taxes = hors taxes × 1,14975 ; hors taxes = avec taxes ÷ 1,14975. (Littéral : 1 + 0,05 + 0,09975 en virgule flottante ne donne pas exactement 1,14975.) */
export const FACTEUR_TTC = 1.14975;

export interface LineInput {
  quantite: number;
  prixUnitaire: number;
}

export interface QuoteTotals {
  sousTotal: number;
  tps: number;
  tvq: number;
  total: number;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function lineMontant(line: LineInput): number {
  return round2((line.quantite || 0) * (line.prixUnitaire || 0));
}

/** Calcule sous-total, TPS, TVQ et total à partir des lignes. */
export function computeTotals(lines: LineInput[]): QuoteTotals {
  const sousTotal = round2(lines.reduce((acc, l) => acc + lineMontant(l), 0));
  const tps = round2(sousTotal * TPS_RATE);
  const tvq = round2(sousTotal * TVQ_RATE);
  const total = round2(sousTotal + tps + tvq);
  return { sousTotal, tps, tvq, total };
}
