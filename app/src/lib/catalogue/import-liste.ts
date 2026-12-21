/**
 * Import d'une liste de prix de fournisseur (CSV ou Excel) — comptes entrepreneurs des grandes surfaces
 * (Canac, RONA, BMR, Home Depot…) dont le site ne peut pas être lu automatiquement : leur portail Pro
 * exporte l'historique d'achats ou des listes de prix. Plan Battlefield 12/R49 rang 3 « IMPORT_COMPTE_PRO ».
 * Colonnes reconnues par leur titre (français ou anglais), dans n'importe quel ordre. Code PUR (testé).
 */
import * as XLSX from "xlsx";

export interface LigneListe {
  sku: string;
  nomProduit: string;
  prix: number | null;
  uniteVente: string | null;
  marque: string | null;
  categorie: string | null;
}

const COLONNES: Record<keyof LigneListe, RegExp> = {
  sku: /^(sku|code( produit| article)?|n(o|°)\.? ?(d['’])? ?(article|produit|item)?|num(e|é)ro( d['’]article| de produit)?|article|item ?(#|no|number)?|#|upc|product code|model|part ?(#|no|number))$/i,
  nomProduit: /^(description|nom|produit|libell(e|é)|item description|product|product name|d(e|é)signation)$/i,
  prix: /^(prix|price|co(u|û)t|cost|net|prix net|prix unitaire|unit price|prix pro|your price|montant)$/i,
  uniteVente: /^(unit(e|é)|unit|uom|u\/m|format|unit(e|é) de vente)$/i,
  marque: /^(marque|brand|fabricant|manufacturer)$/i,
  categorie: /^(cat(e|é)gorie|category|d(e|é)partement|department|classe|class)$/i,
};

/** « 1 234,56 $ » → 1234.56 ; vide/illisible → null. */
export function lireMontant(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? Math.round(v * 10000) / 10000 : null;
  let s = String(v ?? "").replace(/[\s$ ]/g, "").replace(/CAD/i, "");
  if (/,\d{1,4}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) && n > 0 && n < 10_000_000 ? Math.round(n * 10000) / 10000 : null;
}

/** Lit le fichier ; erreurs lisibles pour l'utilisateur (colonnes manquantes). */
export function lireListePrix(donnees: Buffer | string): { lignes: LigneListe[]; ignorees: number; erreur?: string } {
  const wb = typeof donnees === "string" ? XLSX.read(donnees, { type: "string" }) : XLSX.read(donnees, { type: "buffer" });
  const feuille = wb.Sheets[wb.SheetNames[0]];
  if (!feuille) return { lignes: [], ignorees: 0, erreur: "Fichier vide." };
  const rangees = XLSX.utils.sheet_to_json<unknown[]>(feuille, { header: 1, raw: true, blankrows: false });
  // Ligne de titres : la première (dans les 10) qui contient au moins une description et un prix.
  let iTitre = -1;
  let col: Partial<Record<keyof LigneListe, number>> = {};
  for (let i = 0; i < Math.min(10, rangees.length); i++) {
    const titres = (rangees[i] ?? []).map((c) => String(c ?? "").trim());
    const essai: Partial<Record<keyof LigneListe, number>> = {};
    for (const [cle, re] of Object.entries(COLONNES) as [keyof LigneListe, RegExp][]) {
      const j = titres.findIndex((t) => re.test(t));
      if (j >= 0) essai[cle] = j;
    }
    if (essai.nomProduit !== undefined && essai.prix !== undefined) {
      iTitre = i;
      col = essai;
      break;
    }
  }
  if (iTitre < 0) return { lignes: [], ignorees: 0, erreur: "Colonnes introuvables : il faut au moins une colonne « Description » (ou Nom/Produit) et une colonne « Prix »." };
  const lignes: LigneListe[] = [];
  let ignorees = 0;
  const vu = new Set<string>();
  for (const r of rangees.slice(iTitre + 1)) {
    const cell = (k: keyof LigneListe) => (col[k] === undefined ? "" : String(r?.[col[k]!] ?? "").trim());
    const nom = cell("nomProduit");
    const prix = col.prix === undefined ? null : lireMontant(r?.[col.prix]);
    if (!nom || prix === null) { ignorees++; continue; }
    // Sans code produit : on en fabrique un stable à partir du nom (même nom = même produit à la mise à jour).
    const sku = (cell("sku") || `nom:${nom.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").slice(0, 80)}`).slice(0, 120);
    if (vu.has(sku)) { ignorees++; continue; }
    vu.add(sku);
    lignes.push({ sku, nomProduit: nom.slice(0, 300), prix, uniteVente: cell("uniteVente") || null, marque: cell("marque") || null, categorie: cell("categorie") || null });
  }
  return { lignes, ignorees };
}
