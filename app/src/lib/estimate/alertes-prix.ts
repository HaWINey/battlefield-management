/**
 * R54 — Alertes de prix (module PUR) :
 * 1. hausse > 5 % d'un matériau, chez le même fournisseur, depuis le prix utilisé dans une soumission ENVOYÉE et non
 *    signée → la réviser avant la signature ;
 * 2. produit en spécial pour un matériau prévu dans une soumission SIGNÉE → acheter d'avance.
 */
import type { Catalogue, ResultatEstimation } from "./types";
import { prixRetenu } from "./engine";

export const SEUIL_HAUSSE = 0.05;

export interface EstimationAlerte { id: string; titre: string; typeSoumission: string; quoteNumero: string | null; signee: boolean; resultat: ResultatEstimation }
export interface Hausse { estimateId: string; titre: string; quoteNumero: string | null; materialId: string; nom: string; fournisseur: string; avant: number; maintenant: number; pct: number; impact: number }
export interface Special { estimateId: string; titre: string; materialId: string; nom: string; fournisseur: string; prix: number; prixRegulier: number | null; quantite: number; unite: string; url: string | null }

const r2 = (x: number) => Math.round(x * 100) / 100;

export function hausses(estimations: EstimationAlerte[], catalogues: Record<string, Catalogue>, seuil = SEUIL_HAUSSE): Hausse[] {
  const out: Hausse[] = [];
  for (const e of estimations.filter((x) => !x.signee)) {
    const cat = catalogues[e.typeSoumission];
    if (!cat) continue;
    const vus = new Set<string>();
    for (const o of e.resultat.options) for (const m of o.materiaux) {
      if (m.prixUnitaire === null || !m.vendorId || vus.has(m.materialId)) continue;
      vus.add(m.materialId);
      const actuel = prixRetenu((cat.materiaux[m.materialId]?.prix ?? []).filter((p) => p.vendorId === m.vendorId));
      if (!actuel || actuel.prixUnitaire <= m.prixUnitaire * (1 + seuil)) continue;
      out.push({
        estimateId: e.id, titre: e.titre, quoteNumero: e.quoteNumero, materialId: m.materialId, nom: m.nom, fournisseur: m.vendorNom ?? "",
        avant: m.prixUnitaire, maintenant: actuel.prixUnitaire, pct: Math.round(((actuel.prixUnitaire - m.prixUnitaire) / m.prixUnitaire) * 1000) / 10,
        impact: r2((actuel.prixUnitaire - m.prixUnitaire) * m.quantiteAchat),
      });
    }
  }
  return out.sort((a, b) => b.impact - a.impact);
}

export interface ProduitEnSpecial { materialCode: string; nomProduit: string; fournisseur: string; prixParUnite: number; prixRegulierParUnite: number | null; url: string | null }
export function specials(estimations: EstimationAlerte[], produits: ProduitEnSpecial[]): Special[] {
  const out: Special[] = [];
  for (const e of estimations.filter((x) => x.signee)) {
    const besoins = new Map<string, { nom: string; quantite: number; unite: string }>();
    for (const o of e.resultat.options) for (const m of o.materiaux) {
      const b = besoins.get(m.materialId);
      besoins.set(m.materialId, { nom: m.nom, quantite: Math.max(b?.quantite ?? 0, m.quantiteAchat), unite: m.unite });
    }
    for (const p of produits) {
      const b = besoins.get(p.materialCode);
      if (!b) continue;
      out.push({ estimateId: e.id, titre: e.titre, materialId: p.materialCode, nom: b.nom, fournisseur: p.fournisseur, prix: p.prixParUnite, prixRegulier: p.prixRegulierParUnite, quantite: b.quantite, unite: b.unite, url: p.url });
    }
  }
  return out;
}

/** Clé stable d'une alerte (pour ne prévenir l'admin qu'une fois). */
export const cleHausse = (h: Hausse) => `${h.estimateId}:${h.materialId}:${h.maintenant}`;
