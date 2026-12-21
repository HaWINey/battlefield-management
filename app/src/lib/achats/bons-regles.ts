/**
 * Bons de commande — règles PURES (lot 6, fiche L6-03 ; bons-regles.test.ts). La lecture et l'écriture en base sont dans
 * lib/achats/bons.ts.
 *
 * Cycle : BROUILLON → ENVOYE (« émis » = approuvé : le montant devient un coût ENGAGÉ) → RECU_PARTIEL → RECU ; ANNULE.
 * Rien n'est envoyé au fournisseur (le bon se télécharge / s'imprime). Facturé = déduit des factures fournisseurs liées
 * (Bill.purchaseOrderId) qui ne sont ni BROUILLON ni ANNULEE : ces factures comptent déjà dans le RÉEL du projet, donc
 * l'engagé d'un bon = max(0, montant du bon − facturé) (jamais de double compte).
 */
import type { CleMontant } from "@/lib/prevu-reel";

export const STATUTS_BON = ["BROUILLON", "ENVOYE", "RECU_PARTIEL", "RECU", "ANNULE"] as const;
export type StatutBon = (typeof STATUTS_BON)[number];
export const TYPES_BON = ["MATERIAUX", "SOUS_TRAITANCE", "LOCATION"] as const;
export type TypeBon = (typeof TYPES_BON)[number];

/** Bons émis : leur montant non facturé est un coût engagé. */
export const STATUTS_ENGAGES: readonly StatutBon[] = ["ENVOYE", "RECU_PARTIEL", "RECU"];

export const LIBELLE_STATUT_BON: Record<StatutBon, string> = {
  BROUILLON: "Brouillon", ENVOYE: "Approuvé", RECU_PARTIEL: "Reçu en partie", RECU: "Reçu", ANNULE: "Annulé",
};
export const LIBELLE_TYPE_BON: Record<TypeBon, string> = { MATERIAUX: "Matériaux", SOUS_TRAITANCE: "Sous-traitance", LOCATION: "Location" };

/** Poste du coût projeté où compte l'engagé d'un bon. */
export const POSTE_DU_TYPE: Record<TypeBon, CleMontant> = { MATERIAUX: "materiaux", SOUS_TRAITANCE: "sousTraitance", LOCATION: "location" };

/** Écart bon / facture au-delà duquel la liaison avertit (en %). */
export const ECART_FACTURE_MAX_PCT = 2;

const r2 = (v: number) => Math.round(v * 100) / 100;

export interface FactureLiee { statut: string; sousTotal: number }

/** Factures fournisseurs qui comptent (ni BROUILLON ni ANNULEE) : même règle que le réel (prevu-reel, suivi-couts). */
export const factureComptee = (f: { statut: string }) => f.statut !== "BROUILLON" && f.statut !== "ANNULEE";

/** Facturé HT d'un bon (factures liées qui comptent). */
export function montantFacture(factures: FactureLiee[]): number {
  return r2(factures.filter(factureComptee).reduce((s, f) => s + f.sousTotal, 0));
}

/** Engagé non facturé d'un bon : 0 hors des statuts émis. */
export function engageRestant(bon: { status: string; montant: number; factures: FactureLiee[] }): number {
  if (!STATUTS_ENGAGES.includes(bon.status as StatutBon)) return 0;
  return r2(Math.max(0, bon.montant - montantFacture(bon.factures)));
}

/** Engagé par poste du coût projeté (bons d'un projet). */
export function engageParPoste(bons: { status: string; type: string; montant: number; factures: FactureLiee[] }[]): Partial<Record<CleMontant, number>> {
  const out: Partial<Record<CleMontant, number>> = {};
  for (const b of bons) {
    const e = engageRestant(b);
    if (e <= 0) continue;
    const poste = POSTE_DU_TYPE[b.type as TypeBon] ?? "materiaux";
    out[poste] = r2((out[poste] ?? 0) + e);
  }
  return out;
}

/** Statut d'un bon émis après une réception (null = rien de reçu : il reste ENVOYE). */
export function statutApresReception(lignes: { quantite: number; quantiteRecue: number }[]): "RECU" | "RECU_PARTIEL" | null {
  if (!lignes.length) return null;
  const recues = lignes.filter((l) => l.quantiteRecue > 0);
  if (!recues.length) return null;
  return lignes.every((l) => l.quantiteRecue >= l.quantite - 1e-9) ? "RECU" : "RECU_PARTIEL";
}

/** Quantité reçue bornée entre 0 et la quantité commandée (2 décimales). */
export const borneRecue = (recue: number, quantite: number) => r2(Math.min(Math.max(0, quantite), Math.max(0, Number.isFinite(recue) ? recue : 0)));

/** Gestes permis selon le statut. */
export const peutModifier = (s: string) => s === "BROUILLON";
export const peutEmettre = (s: string) => s === "BROUILLON";
export const peutRecevoir = (s: string) => s === "ENVOYE" || s === "RECU_PARTIEL";
export const peutLierFacture = (s: string) => STATUTS_ENGAGES.includes(s as StatutBon);
/** Annuler : brouillon, ou bon émis dont rien n'est reçu ni facturé (un bon émis n'est jamais supprimé). */
export const peutAnnuler = (s: string, o: { recu: boolean; factures: number }) => s === "BROUILLON" || (s === "ENVOYE" && !o.recu && o.factures === 0);

/** Écart entre le bon et ses factures, en % du bon (null si le bon vaut 0). */
export function ecartFacturePct(montantBon: number, facture: number): number | null {
  if (!(montantBon > 0)) return null;
  return Math.round(((facture - montantBon) / montantBon) * 1000) / 10;
}

/** Avertissement d'écart (> 2 %) entre le bon et le total de ses factures liées ; null sinon. */
export function avertissementEcart(montantBon: number, facture: number): string | null {
  const e = ecartFacturePct(montantBon, facture);
  if (e == null || Math.abs(e) <= ECART_FACTURE_MAX_PCT) return null;
  return `Les factures liées s'écartent du bon de ${e > 0 ? "+" : ""}${e.toLocaleString("fr-CA")} % (plus de ${ECART_FACTURE_MAX_PCT} %) : à vérifier.`;
}

/** Plus grand numéro BC-NNNN parmi `numeros` (0 s'il n'y en a aucun). */
export function plusGrandNumeroBc(numeros: string[]): number {
  let max = 0;
  for (const n of numeros) {
    const m = /^BC-(\d+)$/.exec(n);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

export const numeroBc = (seq: number) => `BC-${String(seq).padStart(4, "0")}`;

export interface LigneSaisie { description: string; quantite: number; prixUnitaire: number }

/** Lignes saisies nettoyées (description obligatoire, quantité > 0, prix ≥ 0) et leur montant ; au plus 100. */
export function nettoyerLignes(lignes: unknown): (LigneSaisie & { montant: number })[] {
  if (!Array.isArray(lignes)) return [];
  const out: (LigneSaisie & { montant: number })[] = [];
  for (const l of lignes.slice(0, 100)) {
    if (!l || typeof l !== "object") continue;
    const o = l as Record<string, unknown>;
    const description = typeof o.description === "string" ? o.description.trim().slice(0, 300) : "";
    const quantite = Number(typeof o.quantite === "string" ? o.quantite.replace(",", ".") : o.quantite);
    const prix = Number(typeof o.prixUnitaire === "string" ? o.prixUnitaire.replace(",", ".") : o.prixUnitaire ?? 0);
    if (!description || !Number.isFinite(quantite) || quantite <= 0) continue;
    const prixUnitaire = Number.isFinite(prix) && prix > 0 ? r2(prix) : 0;
    out.push({ description, quantite: r2(quantite), prixUnitaire, montant: r2(quantite * prixUnitaire) });
  }
  return out;
}
