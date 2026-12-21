/**
 * Garde des paiements (lot 1, L1-09) — fonction PURE, sans base.
 *
 * Avant d'inscrire un paiement reçu (facture client) ou émis (facture fournisseur), on refuse :
 *  - un brouillon (rien n'est comptabilisé, il n'y a pas de compte client/fournisseur à régler) ;
 *  - une facture annulée (écriture contrepassée) ou déjà payée ;
 *  - un montant nul, ou de signe contraire au total (une note de crédit, au total négatif, se règle en négatif) ;
 *  - un montant qui dépasse le reste dû de plus d'un cent (trop-perçu : écriture manuelle, pour l'instant).
 *
 * Les appelants lisent le statut et les paiements APRÈS avoir verrouillé la ligne de la facture dans la même
 * transaction (sinon deux appels simultanés voient le même reste dû).
 */

export interface EtatPaiement {
  /** Statut de la facture (InvoiceStatut ou BillStatut). */
  statut: string;
  /** Total TTC de la facture (négatif pour une note de crédit). */
  total: number;
  /** Somme des paiements déjà inscrits sur la facture. */
  dejaPaye: number;
  /** Montant du paiement demandé. */
  montant: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => r2(n).toFixed(2).replace(".", ",") + " $";

/** Reste dû (même signe que le total), arrondi au cent. */
export function resteDu(total: number, dejaPaye: number): number {
  return r2(total - dejaPaye);
}

/** Message de refus clair, ou null si le paiement est permis. */
export function refusPaiement({ statut, total, dejaPaye, montant }: EtatPaiement): string | null {
  if (statut === "BROUILLON") return "Facture en brouillon : comptabilisez-la d'abord, puis inscrivez le paiement.";
  if (statut === "ANNULEE") return "Facture annulée : aucun paiement ne peut y être inscrit.";
  if (statut === "PAYEE") return "Facture déjà payée : aucun autre paiement ne peut y être inscrit.";
  if (!Number.isFinite(montant) || r2(montant) === 0) return "Montant du paiement nul ou invalide.";
  const t = r2(Number(total));
  if (t === 0) return "Facture à 0 $ : rien à payer.";
  if (Math.sign(montant) !== Math.sign(t)) {
    return t < 0
      ? "Note de crédit (total négatif) : le remboursement s'inscrit en montant négatif."
      : "Montant négatif refusé sur une facture : un remboursement passe par une note de crédit.";
  }
  const reste = resteDu(t, Number(dejaPaye));
  if (Math.sign(reste) !== Math.sign(t) || reste === 0) return "Facture déjà entièrement réglée : aucun reste dû.";
  if (Math.abs(montant) > Math.abs(reste) + 0.01) {
    return `Montant (${fmt(montant)}) supérieur au reste dû (${fmt(reste)}). Un trop-perçu passe par une écriture manuelle.`;
  }
  return null;
}
