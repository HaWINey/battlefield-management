import { Prisma } from "@prisma/client";

const D = Prisma.Decimal;
type Money = Prisma.Decimal | number | string;

export interface LigneTaxable {
  montant: Money;
  tauxTps: Money;
  tauxTvq: Money;
}

export interface Totaux {
  sousTotal: Prisma.Decimal;
  tps: Prisma.Decimal;
  tvq: Prisma.Decimal;
  total: Prisma.Decimal;
}

/**
 * Calcule les totaux d'une facture/facture fournisseur à partir des lignes, en Decimal exact.
 * - mode « ligne » (défaut) : taxe arrondie au cent PAR LIGNE (pratique usuelle TPS/TVQ) ;
 * - mode « total » (L2A-27) : taxe calculée une fois sur le sous-total de chaque taux, puis arrondie — comme la signature
 *   en ligne (lib/soumission-choix.ts, taxesSur) : la facture tirée d'une soumission signée vaut au cent près le montant signé.
 */
export function computeTotaux(lignes: LigneTaxable[], opts: { mode?: "ligne" | "total" } = {}): Totaux {
  let sousTotal = new D(0);
  let tps = new D(0);
  let tvq = new D(0);
  if (opts.mode === "total") {
    // Sous-total par taux (une facture a presque toujours un seul code de taxe), taxe arrondie une fois par taux.
    const parTps = new Map<string, Prisma.Decimal>();
    const parTvq = new Map<string, Prisma.Decimal>();
    for (const l of lignes) {
      const m = new D(l.montant).toDecimalPlaces(2);
      sousTotal = sousTotal.plus(m);
      const kTps = new D(l.tauxTps).toString();
      const kTvq = new D(l.tauxTvq).toString();
      parTps.set(kTps, (parTps.get(kTps) ?? new D(0)).plus(m));
      parTvq.set(kTvq, (parTvq.get(kTvq) ?? new D(0)).plus(m));
    }
    for (const [taux, base] of parTps) tps = tps.plus(base.times(new D(taux)).toDecimalPlaces(2));
    for (const [taux, base] of parTvq) tvq = tvq.plus(base.times(new D(taux)).toDecimalPlaces(2));
    return { sousTotal, tps, tvq, total: sousTotal.plus(tps).plus(tvq) };
  }
  for (const l of lignes) {
    const m = new D(l.montant).toDecimalPlaces(2);
    sousTotal = sousTotal.plus(m);
    tps = tps.plus(m.times(new D(l.tauxTps)).toDecimalPlaces(2));
    tvq = tvq.plus(m.times(new D(l.tauxTvq)).toDecimalPlaces(2));
  }
  return { sousTotal, tps, tvq, total: sousTotal.plus(tps).plus(tvq) };
}

/** Montant d'une ligne = quantité × prix unitaire, arrondi au cent. */
export function montantLigne(quantite: Money, prixUnitaire: Money): Prisma.Decimal {
  return new D(quantite).times(new D(prixUnitaire)).toDecimalPlaces(2);
}
