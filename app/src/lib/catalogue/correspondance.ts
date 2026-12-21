/**
 * R50 — Relier un produit d'un fournisseur (ProductListing) à un matériau de l'estimateur (Material). Module PUR :
 * score de ressemblance des noms et facteur de conversion suggéré (unités du matériau contenues dans UNE unité vendue).
 * Prix par unité du matériau = prix du produit ÷ facteur (lib/estimate/charger.ts).
 */

const VIDES = new Set(["de", "du", "des", "la", "le", "les", "et", "a", "au", "aux", "en", "pour", "avec", "sans", "un", "une", "po", "pi", "x", "net", "gamme", "format", "courant", "qualite", "superieure", "assortiment"]);

export function normaliser(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9/.,]+/g, " ").trim();
}
/** Mots significatifs (3 lettres et plus, ou mesures comme « 1/2 »), sans les mots vides. */
export function jetons(s: string): string[] {
  return [...new Set(normaliser(s).split(/\s+/).map((t) => t.replace(/[.,]+$/, "")).filter((t) => (t.length >= 3 || /\d/.test(t)) && !VIDES.has(t)))];
}

/** Score 0–1 : part des mots du matériau retrouvés dans le nom du produit (un mot préfixe compte à moitié). */
export function score(nomMateriau: string, nomProduit: string, categorieProduit = ""): number {
  const m = jetons(nomMateriau);
  if (!m.length) return 0;
  const p = jetons(`${nomProduit} ${categorieProduit}`);
  let s = 0;
  for (const t of m) {
    if (p.includes(t)) s += 1;
    else if (t.length >= 5 && p.some((x) => x.startsWith(t.slice(0, 5)) || t.startsWith(x.slice(0, 5)) && x.length >= 5)) s += 0.5;
  }
  return Math.round((s / m.length) * 100) / 100;
}

const nombre = (s: string) => Number(s.replace(",", "."));
const LITRES_PAR_GALLON = 3.785;

/**
 * Facteur suggéré : combien d'unités du matériau dans une unité vendue. null = impossible à deviner (à saisir).
 * Ex. : peinture « 3,78 L » pour un matériau au gallon → 1 ; « 18,9 L » → 5 ; boîte « 20,5 pi² » pour un matériau au pi² → 20,5.
 */
export function facteurSuggere(uniteMateriau: string, nomProduit: string, uniteVente?: string | null): number | null {
  const u = normaliser(uniteMateriau);
  const t = normaliser(`${nomProduit} ${uniteVente ?? ""}`);
  if (u === "gallon") {
    const l = t.match(/(\d+(?:[.,]\d+)?)\s*l\b/);
    if (l) return Math.round((nombre(l[1]) / LITRES_PAR_GALLON) * 100) / 100 || null;
    const ml = t.match(/(\d+(?:[.,]\d+)?)\s*ml\b/);
    if (ml) return Math.round((nombre(ml[1]) / 1000 / LITRES_PAR_GALLON) * 100) / 100 || null;
    return null;
  }
  if (u === "pi2" || u === "pi²" || u.startsWith("pi2") || uniteMateriau.startsWith("pi²")) {
    const s = t.match(/(\d+(?:[.,]\d+)?)\s*(?:pi2|pi²|pi ca|pi\. ca|p2)/) ?? `${nomProduit} ${uniteVente ?? ""}`.match(/(\d+(?:[.,]\d+)?)\s*pi²/);
    return s ? nombre(s[1]) : null;
  }
  if (u.startsWith("pi lin")) {
    const s = t.match(/(\d+(?:[.,]\d+)?)\s*(?:pi|')\b(?!\s*ca)/);
    return s ? nombre(s[1]) : null;
  }
  if (u === "tonne") {
    const kg = t.match(/(\d+(?:[.,]\d+)?)\s*kg\b/);
    return kg ? Math.round((nombre(kg[1]) / 1000) * 10000) / 10000 : null;
  }
  // Unités « à la pièce » : une unité vendue = une unité du matériau. Toute autre unité (m³, vg³, pi² de face…) : à saisir.
  return /^(sac|feuille|seau|rouleau|tube|un\.?|unite|ensemble|caisson|boite|piece|paquet)$/.test(u) ? 1 : null;
}

export interface Candidat { id: string; nomProduit: string; categorie: string | null; uniteVente: string | null; prix: number | null }
/** Les meilleurs candidats (score ≥ 0,5), du plus ressemblant au moins cher. */
export function classer<T extends Candidat>(nomMateriau: string, candidats: T[], n = 8): (T & { score: number })[] {
  return candidats
    .map((c) => ({ ...c, score: score(nomMateriau, c.nomProduit, c.categorie ?? "") }))
    .filter((c) => c.score >= 0.5)
    .sort((a, b) => b.score - a.score || (a.prix ?? Infinity) - (b.prix ?? Infinity))
    .slice(0, n);
}
