/**
 * Regroupement des lignes validées en POSTES normalisés (plan §2.4.2, lot H4) — module PUR.
 *
 * Clé de poste = nature + unité normalisée + catégorie + description normalisée (minuscules, sans accents, sans chiffres ni
 * dimensions, sans mots vides, mots triés). Regroupement en deux temps :
 *   1. déterministe : même clé exacte, puis fusion des groupes très semblables (mêmes nature et unité, catégories
 *      compatibles, similarité des mots ≥ SEUIL_FUSION) ;
 *   2. les paires AMBIGUËS (similarité entre SEUIL_AMBIGU et SEUIL_FUSION) sont rendues à part : une seule passe IA
 *      économique par analyse peut les fusionner (fusion-ia.ts), sur les libellés seulement, jamais les montants.
 * Statistiques par poste : médiane, quartiles (pondérés par la récence), prix ramenés en dollars d'aujourd'hui.
 */
import type { NatureLigneHistorique } from "@prisma/client";
import { AGE_MAX_MOIS, REPERE_ANCIEN_MOIS, facteurInflation, moisEntre, poidsRecence, type IndiceMensuel } from "./inflation";

export const SEUIL_FUSION = 0.6;
export const SEUIL_AMBIGU = 0.3;

const sansAccents = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const MOTS_VIDES = new Set([
  "de", "du", "des", "la", "le", "les", "un", "une", "et", "ou", "en", "a", "au", "aux", "pour", "par", "sur", "avec", "sans", "dans", "d", "l",
  "incluant", "inclus", "inclut", "compris", "fourni", "fournir", "fourniture", "the", "and", "of", "x", "po", "pi", "pied", "pieds", "mm", "cm", "m",
  "ft", "in", "lin", "ca", "car", "carre", "carres", "total", "selon", "plan", "client", "etc",
]);

/** Normalise un mot : pluriel simple retiré (« bordures » → « bordure »), formes de « poser » ramenées à « pose ». */
function racine(m: string): string {
  if (/^pos(e|es|ee|ees|er|age)$/.test(m)) return "pose";
  if (/^install(e|es|ee|ees|er|ation|ations)$/.test(m)) return "pose";
  if (m.length > 3 && /[^s]s$/.test(m)) return m.slice(0, -1);
  if (m.length > 4 && m.endsWith("x") && !m.endsWith("ux")) return m.slice(0, -1);
  return m;
}

/** Mots-clés d'une description : sans accents, chiffres, dimensions (4x8, 12po, 1/2") ni mots vides ; triés, uniques. */
export function motsCles(description: string): string[] {
  const t = sansAccents(description)
    .replace(/\d+([.,]\d+)?\s*(x|×)\s*\d+([.,]\d+)?/g, " ")
    .replace(/[0-9]+/g, " ")
    .replace(/[^a-z]+/g, " ");
  const mots = t.split(" ").filter((m) => m.length >= 3 && !MOTS_VIDES.has(m)).map(racine);
  return [...new Set(mots)].sort();
}

export const libelleNormalise = (description: string) => motsCles(description).join(" ");

/** Similarité de Jaccard entre deux ensembles de mots (0 à 1). */
export function similarite(a: string[], b: string[]): number {
  if (!a.length && !b.length) return 1;
  const sa = new Set(a);
  const inter = b.filter((x) => sa.has(x)).length;
  const union = new Set([...a, ...b]).size;
  return union ? inter / union : 0;
}

/** Similarité de trigrammes (noms du catalogue : « Pavé uni Holland » ~ « pave holland ») — 0 à 1. */
export function similariteTexte(a: string, b: string): number {
  const tri = (s: string) => {
    const t = `  ${sansAccents(s).replace(/[^a-z0-9]+/g, " ").trim()} `;
    const r = new Set<string>();
    for (let i = 0; i < t.length - 2; i++) r.add(t.slice(i, i + 3));
    return r;
  };
  const x = tri(a), y = tri(b);
  if (!x.size || !y.size) return 0;
  let inter = 0;
  for (const g of x) if (y.has(g)) inter++;
  return inter / (x.size + y.size - inter);
}

/** Natures regroupables en postes (taxes et escomptes n'en font pas). */
export const NATURES_POSTES: NatureLigneHistorique[] = ["INCONNUE", "MATERIAU", "MAIN_OEUVRE", "EQUIPEMENT", "SOUS_TRAITANCE", "FORFAIT", "FRAIS"];

export type OrigineLigne = "SOUMISSION" | "FACTURE" | "LISTE";

/** Ligne validée prête au regroupement (venue de donneesValidees, ramenée en nombres). */
export interface LignePoste {
  id: string;
  documentId: string;
  origine: OrigineLigne;
  description: string;
  unite: string | null;
  nature: NatureLigneHistorique;
  categorie: string | null;
  quantite: number | null;
  prixUnitaire: number | null;
  montant: number | null;
  heures: number | null;
  taux: number | null;
  date: Date | null;
  issue: "INCONNUE" | "GAGNEE" | "PERDUE";
  typeSoumission: string | null;
  sku: string | null;
}

export const cleDePoste = (l: Pick<LignePoste, "nature" | "unite" | "categorie" | "description">) =>
  [l.nature, l.unite ?? "?", l.categorie ?? "-", libelleNormalise(l.description) || "?"].join("|");

/** Prix unitaire d'une ligne (prix écrit, sinon montant ÷ quantité ; forfait sans quantité = montant). */
export function prixUnitaireDe(l: Pick<LignePoste, "prixUnitaire" | "montant" | "quantite">): number | null {
  if (l.prixUnitaire !== null && l.prixUnitaire > 0) return l.prixUnitaire;
  if (l.montant !== null && l.montant > 0) {
    if (l.quantite !== null && l.quantite > 0) return l.montant / l.quantite;
    return l.montant;
  }
  return null;
}

export interface GroupePoste {
  cle: string;
  libelle: string;
  mots: string[];
  nature: NatureLigneHistorique;
  unite: string | null;
  categorie: string | null;
  lignes: LignePoste[];
}

export interface PaireAmbigue { a: string; b: string; similarite: number }

class Ensembles {
  private parent = new Map<string, string>();
  trouver(x: string): string {
    let p = this.parent.get(x) ?? x;
    while (p !== (this.parent.get(p) ?? p)) p = this.parent.get(p) ?? p;
    this.parent.set(x, p);
    return p;
  }
  unir(a: string, b: string) {
    const ra = this.trouver(a), rb = this.trouver(b);
    if (ra !== rb) this.parent.set(rb < ra ? ra : rb, rb < ra ? rb : ra);
  }
}

const categoriesCompatibles = (a: string | null, b: string | null) => !a || !b || a === b;

/** Description la plus fréquente d'un groupe (libellé affiché), à égalité la plus courte. */
function libelleDe(lignes: LignePoste[]): string {
  const n = new Map<string, number>();
  for (const l of lignes) { const d = l.description.trim().replace(/\s+/g, " "); n.set(d, (n.get(d) ?? 0) + 1); }
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || a[0].localeCompare(b[0]))[0]?.[0] ?? "";
}

/**
 * Regroupe les lignes en postes. `fusionsImposees` : paires de clés à fusionner (décision IA ou humaine). Renvoie les
 * postes (triés par nombre de lignes) et les paires ambiguës restantes (non fusionnées).
 */
export function regrouperLignes(lignes: LignePoste[], fusionsImposees: [string, string][] = []): { postes: GroupePoste[]; ambigues: PaireAmbigue[]; libelles: Map<string, string> } {
  const parCle = new Map<string, LignePoste[]>();
  for (const l of lignes) {
    if (!NATURES_POSTES.includes(l.nature) || !l.description.trim()) continue;
    const c = cleDePoste(l);
    parCle.set(c, [...(parCle.get(c) ?? []), l]);
  }
  const infos = [...parCle.entries()].map(([cle, ls]) => {
    const [nature, unite, categorie, mots] = cle.split("|");
    return { cle, nature: nature as NatureLigneHistorique, unite: unite === "?" ? null : unite, categorie: categorie === "-" ? null : categorie, mots: mots === "?" ? [] : mots.split(" "), n: ls.length };
  }).sort((a, b) => a.cle.localeCompare(b.cle));
  const ens = new Ensembles();
  const ambigues: PaireAmbigue[] = [];
  const imposees = new Set(fusionsImposees.map(([a, b]) => [a, b].sort().join("§")));
  for (let i = 0; i < infos.length; i++) {
    for (let j = i + 1; j < infos.length; j++) {
      const a = infos[i], b = infos[j];
      if (a.nature !== b.nature || a.unite !== b.unite || !categoriesCompatibles(a.categorie, b.categorie)) continue;
      const s = similarite(a.mots, b.mots);
      if (s >= SEUIL_FUSION || imposees.has([a.cle, b.cle].sort().join("§"))) ens.unir(a.cle, b.cle);
      else if (s >= SEUIL_AMBIGU) ambigues.push({ a: a.cle, b: b.cle, similarite: Math.round(s * 100) / 100 });
    }
  }
  const groupes = new Map<string, LignePoste[]>();
  for (const i of infos) {
    const r = ens.trouver(i.cle);
    groupes.set(r, [...(groupes.get(r) ?? []), ...parCle.get(i.cle)!]);
  }
  const postes: GroupePoste[] = [...groupes.entries()].map(([racineCle, ls]) => {
    // Clé du poste = celle du sous-groupe le plus nombreux (stable d'une analyse à l'autre).
    const membres = infos.filter((i) => ens.trouver(i.cle) === racineCle).sort((a, b) => b.n - a.n || a.cle.localeCompare(b.cle));
    const tete = membres[0];
    const categorie = membres.map((m) => m.categorie).find((c) => c) ?? null;
    return { cle: tete.cle, libelle: libelleDe(ls), mots: tete.mots, nature: tete.nature, unite: tete.unite, categorie, lignes: ls };
  }).sort((a, b) => b.lignes.length - a.lignes.length || a.cle.localeCompare(b.cle));
  const libelles = new Map([...parCle.entries()].map(([c, ls]) => [c, libelleDe(ls)]));
  return { postes, ambigues: ambigues.filter((p) => ens.trouver(p.a) !== ens.trouver(p.b)), libelles };
}

// ─── Statistiques ────────────────────────────────────────────────────────────

export interface PointPrix { valeur: number; poids: number }

/** Quantile pondéré (q entre 0 et 1) ; interpolation entre les points, poids nuls ignorés. */
export function quantilePondere(points: PointPrix[], q: number): number | null {
  const p = points.filter((x) => x.poids > 0 && Number.isFinite(x.valeur)).sort((a, b) => a.valeur - b.valeur);
  if (!p.length) return null;
  if (p.length === 1) return p[0].valeur;
  const total = p.reduce((s, x) => s + x.poids, 0);
  // Position de chaque point au centre de son poids (médiane d'un nombre pair de poids égaux = moyenne des deux du milieu).
  let cumul = 0;
  const pos = p.map((x) => { const c = (cumul + x.poids / 2) / total; cumul += x.poids; return c; });
  if (q <= pos[0]) return p[0].valeur;
  if (q >= pos[pos.length - 1]) return p[p.length - 1].valeur;
  for (let i = 1; i < p.length; i++) {
    if (q <= pos[i]) {
      const t = (q - pos[i - 1]) / (pos[i] - pos[i - 1]);
      return p[i - 1].valeur + t * (p[i].valeur - p[i - 1].valeur);
    }
  }
  return p[p.length - 1].valeur;
}

export interface StatPrix {
  n: number;
  documents: number;
  mediane: number;
  p25: number;
  p75: number;
  min: number;
  max: number;
  /** AAAA-MM-JJ */
  du: string | null;
  au: string | null;
  medianeGagnees: number | null;
  medianePerdues: number | null;
  /** Source la plus récente de plus de 2 ans. */
  ancien: boolean;
  /** Indice par défaut (4 %/an) utilisé pour au moins une source. */
  indiceParDefaut: boolean;
}

export interface StatistiquesPoste {
  vendu: StatPrix | null;
  cout: StatPrix | null;
  quantiteMediane: number | null;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;
const jour = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Statistiques d'un ensemble de lignes (prix unitaires ramenés en dollars d'aujourd'hui, pondérés par la récence). */
export function statPrix(lignes: LignePoste[], maintenant: Date, indices: IndiceMensuel[], ageMaxMois = AGE_MAX_MOIS): StatPrix | null {
  const pts: (PointPrix & { l: LignePoste })[] = [];
  let parDefaut = false;
  for (const l of lignes) {
    const pu = prixUnitaireDe(l);
    if (pu === null) continue;
    const poids = poidsRecence(l.date, maintenant, ageMaxMois);
    if (poids <= 0) continue;
    const f = facteurInflation(l.date, maintenant, indices);
    parDefaut ||= f.parDefaut;
    pts.push({ valeur: pu * f.facteur, poids, l });
  }
  if (!pts.length) return null;
  const q = (p: PointPrix[], x: number) => quantilePondere(p, x);
  const dates = pts.map((p) => p.l.date).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime());
  const g = pts.filter((p) => p.l.issue === "GAGNEE"), pe = pts.filter((p) => p.l.issue === "PERDUE");
  const au = dates.length ? dates[dates.length - 1] : null;
  return {
    n: pts.length,
    documents: new Set(pts.map((p) => p.l.documentId)).size,
    mediane: r4(q(pts, 0.5)!), p25: r4(q(pts, 0.25)!), p75: r4(q(pts, 0.75)!),
    min: r4(Math.min(...pts.map((p) => p.valeur))), max: r4(Math.max(...pts.map((p) => p.valeur))),
    du: jour(dates[0] ?? null), au: jour(au),
    medianeGagnees: g.length ? r4(q(g, 0.5)!) : null, medianePerdues: pe.length ? r4(q(pe, 0.5)!) : null,
    ancien: au ? moisEntre(au, maintenant) > REPERE_ANCIEN_MOIS : false,
    indiceParDefaut: parDefaut,
  };
}

/** Statistiques d'un poste : prix VENDUS (soumissions) et COÛTS (factures, listes de prix) séparés, jamais mélangés. */
export function statistiquesPoste(p: GroupePoste, maintenant: Date, indices: IndiceMensuel[], exclureDocument?: string): StatistiquesPoste {
  const ls = exclureDocument ? p.lignes.filter((l) => l.documentId !== exclureDocument) : p.lignes;
  const ventes = ls.filter((l) => l.origine === "SOUMISSION");
  const couts = ls.filter((l) => l.origine !== "SOUMISSION");
  const qtes = ventes.map((l) => l.quantite).filter((x): x is number => x !== null && x > 0);
  return {
    vendu: statPrix(ventes, maintenant, indices),
    cout: statPrix(couts, maintenant, indices),
    quantiteMediane: qtes.length ? r2(quantilePondere(qtes.map((v) => ({ valeur: v, poids: 1 })), 0.5)!) : null,
  };
}
