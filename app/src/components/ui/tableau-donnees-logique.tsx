/** Socle de design (lot 2, L11-01) : logique pure du tableau commun (tri, recherche, totaux, CSV, filtres, sélection,
 *  état dans l'adresse), testée à part. */
import type { ReactNode } from "react";
import { formatCAD } from "@/lib/utils";

export type ValeurBrute = string | number | boolean | null | undefined;
/** Valeur brute, ou { v: valeur brute (tri, recherche, CSV), aff: affichage }. */
export type Cellule = ValeurBrute | { v: ValeurBrute; aff: ReactNode };
export type SensTri = "asc" | "desc";

export interface ColonneTableau {
  cle: string;
  titre: string;
  /** Format d'affichage de la valeur brute quand la cellule n'a pas d'« aff ». */
  type?: "texte" | "montant" | "nombre" | "pourcent" | "date" | "dateHeure";
  align?: "gauche" | "droite" | "centre";
  triable?: boolean;
  /** Cachée sous 768 px dans le tableau (toujours dans les cartes et le CSV). */
  secondaire?: boolean;
  /** Absente des cartes sur téléphone. */
  masquerMobile?: boolean;
  /** « somme » des valeurs numériques de la vue filtrée. */
  total?: "somme";
  /** Exclue de la recherche. */
  cherchable?: boolean;
  /** Exclue du CSV (colonne d'actions). */
  csv?: boolean;
  /** Unité ajoutée après un nombre (« h », « km »). */
  suffixe?: string;
  /** Classe de largeur (w-32…). */
  largeur?: string;
}

export interface LigneTableau {
  id: string;
  cellules: Record<string, Cellule>;
  /** Ligne cliquable : ouvre cette page. */
  href?: string;
  ton?: "success" | "warning" | "destructive" | "attenue";
  /** Clés des pastilles de filtre que la ligne satisfait (prop `filtres` du tableau). */
  filtres?: string[];
}

export function celluleValeur(c: Cellule): ValeurBrute {
  return c !== null && typeof c === "object" && "v" in c ? c.v : c;
}

const fmtNombre = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 2 });
const fmtArgent = new Intl.NumberFormat("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Toronto" });
const fmtDateHeure = new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" });

function dateDe(v: string): Date {
  // Date seule (AAAA-MM-JJ) = journée civile : midi UTC pour ne jamais glisser d'un jour à Québec.
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00Z`) : new Date(v);
}

export function formater(col: ColonneTableau, v: ValeurBrute): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Oui" : "Non";
  switch (col.type) {
    case "montant": return formatCAD(Number(v));
    case "nombre": return col.suffixe ? `${(col.suffixe.includes("$") ? fmtArgent : fmtNombre).format(Number(v))} ${col.suffixe}` : fmtNombre.format(Number(v));
    case "pourcent": return `${fmtNombre.format(Number(v))} %`;
    case "date": return fmtDate.format(dateDe(String(v)));
    case "dateHeure": return fmtDateHeure.format(dateDe(String(v)));
    default: return String(v);
  }
}

export function afficherValeur(col: ColonneTableau, c: Cellule): ReactNode {
  if (c !== null && typeof c === "object" && "v" in c) return c.aff;
  const t = formater(col, c);
  return t === "—" ? <span className="text-muted-foreground">—</span> : t;
}

const coll = new Intl.Collator("fr-CA", { numeric: true, sensitivity: "base" });

/** Vides toujours en bas, quel que soit le sens. */
export function comparer(a: ValeurBrute, b: ValeurBrute, sens: SensTri): number {
  const videA = a === null || a === undefined || a === "", videB = b === null || b === undefined || b === "";
  if (videA || videB) return videA === videB ? 0 : videA ? 1 : -1;
  const r = typeof a === "number" && typeof b === "number" ? a - b : coll.compare(String(a), String(b));
  return sens === "asc" ? r : -r;
}

export function sansAccents(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function filtrerLignes(lignes: LigneTableau[], colonnes: ColonneTableau[], q: string): LigneTableau[] {
  const mots = sansAccents(q.trim()).split(/\s+/).filter(Boolean);
  if (!mots.length) return lignes;
  const cols = colonnes.filter((c) => c.cherchable !== false);
  return lignes.filter((l) => {
    const texte = sansAccents(cols.map((c) => { const v = celluleValeur(l.cellules[c.cle]); return v === null || v === undefined ? "" : `${v} ${formater(c, v)}`; }).join(" "));
    return mots.every((m) => texte.includes(m));
  });
}

export function sommeColonne(col: ColonneTableau, lignes: LigneTableau[]): number {
  return lignes.reduce((s, l) => { const v = Number(celluleValeur(l.cellules[col.cle])); return Number.isFinite(v) ? s + v : s; }, 0);
}

export function totalColonne(col: ColonneTableau, lignes: LigneTableau[]): string {
  return formater({ ...col, type: col.type ?? "nombre" }, Math.round(sommeColonne(col, lignes) * 100) / 100);
}

/** CSV pour Excel en français : séparateur « ; », virgule décimale, dates AAAA-MM-JJ. */
export function versCsv(colonnes: ColonneTableau[], lignes: LigneTableau[]): string {
  const cols = colonnes.filter((c) => c.csv !== false);
  const champ = (s: string) => (/[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const valeur = (c: ColonneTableau, v: ValeurBrute): string => {
    if (v === null || v === undefined) return "";
    if (typeof v === "boolean") return v ? "Oui" : "Non";
    if (typeof v === "number") return String(Math.round(v * 100) / 100).replace(".", ",");
    if ((c.type === "date" || c.type === "dateHeure") && v) return c.type === "date" ? String(v).slice(0, 10) : String(v).replace("T", " ").slice(0, 16);
    return String(v);
  };
  return [cols.map((c) => champ(c.titre)).join(";"), ...lignes.map((l) => cols.map((c) => champ(valeur(c, celluleValeur(l.cellules[c.cle])))).join(";"))].join("\r\n");
}

/* ── L11-01 : filtres en pastilles, sélection de lignes, état dans l'adresse ─────────────────────────────────── */

/** Pastille de filtre. Même `groupe` = « ou » (statuts) ; groupes différents = « et ». Sans groupe : son propre groupe. */
export interface FiltreTableau {
  cle: string;
  libelle: string;
  groupe?: string;
}

/** Lignes qui passent les filtres actifs (la ligne porte les clés des filtres qu'elle satisfait : `filtres`). */
export function appliquerFiltres(lignes: LigneTableau[], filtres: FiltreTableau[], actifs: ReadonlySet<string> | readonly string[]): LigneTableau[] {
  const on = new Set(actifs);
  const groupes = new Map<string, string[]>();
  for (const f of filtres) {
    if (!on.has(f.cle)) continue;
    const g = f.groupe ?? `:${f.cle}`;
    groupes.set(g, [...(groupes.get(g) ?? []), f.cle]);
  }
  if (!groupes.size) return lignes;
  return lignes.filter((l) => {
    const a = new Set(l.filtres ?? []);
    return [...groupes.values()].every((cles) => cles.some((c) => a.has(c)));
  });
}

/** Nombre de lignes de chaque pastille (sur toute la liste). */
export function compterFiltres(lignes: LigneTableau[], filtres: FiltreTableau[]): Record<string, number> {
  const n: Record<string, number> = Object.fromEntries(filtres.map((f) => [f.cle, 0]));
  for (const l of lignes) for (const c of l.filtres ?? []) if (c in n) n[c]++;
  return n;
}

/** Sélection ramenée aux lignes visibles (une ligne cachée par la recherche ou un filtre n'est jamais visée). */
export function selectionVisible(selection: ReadonlySet<string>, lignes: LigneTableau[]): string[] {
  return lignes.filter((l) => selection.has(l.id)).map((l) => l.id);
}

/** État de la case « tout sélectionner » pour les lignes visibles. */
export function etatCaseTout(selection: ReadonlySet<string>, lignes: LigneTableau[]): "aucune" | "partielle" | "toutes" {
  const n = selectionVisible(selection, lignes).length;
  return n === 0 ? "aucune" : n === lignes.length ? "toutes" : "partielle";
}

/** Clic sur la case « tout » : toutes les lignes visibles cochées, ou (si elles l'étaient toutes) décochées. */
export function basculerTout(selection: ReadonlySet<string>, lignes: LigneTableau[]): Set<string> {
  const s = new Set(selection);
  if (etatCaseTout(selection, lignes) === "toutes") for (const l of lignes) s.delete(l.id);
  else for (const l of lignes) s.add(l.id);
  return s;
}

export function basculerLigne(selection: ReadonlySet<string>, id: string): Set<string> {
  const s = new Set(selection);
  if (s.has(id)) s.delete(id); else s.add(id);
  return s;
}

/** Adresse d'une action groupée qui ouvre une page : `?ids=a,b` ajouté (ou `&ids=`). */
export function hrefAvecIds(href: string, ids: string[]): string {
  return `${href}${href.includes("?") ? "&" : "?"}ids=${ids.map(encodeURIComponent).join(",")}`;
}

export interface EtatUrlTableau {
  tri: { cle: string; sens: SensTri } | null;
  q: string;
  filtres: string[];
}

/** Lit `?tri=cle` ou `?tri=cle.desc`, `?q=` et `?f=a,b` (clés inconnues ignorées si `colonnes` / `filtres` sont fournis). */
export function lireEtatUrl(search: string, colonnes?: ColonneTableau[], filtres?: FiltreTableau[]): EtatUrlTableau {
  const p = new URLSearchParams(search);
  const brut = p.get("tri");
  let tri: EtatUrlTableau["tri"] = null;
  if (brut) {
    const desc = brut.endsWith(".desc");
    const cle = brut.replace(/\.(asc|desc)$/, "");
    if (cle && (!colonnes || colonnes.some((c) => c.cle === cle && c.triable !== false))) tri = { cle, sens: desc ? "desc" : "asc" };
  }
  const f = (p.get("f") ?? "").split(",").filter(Boolean).filter((c) => !filtres || filtres.some((x) => x.cle === c));
  return { tri, q: (p.get("q") ?? "").slice(0, 200), filtres: [...new Set(f)] };
}

/** Réécrit `tri`, `q` et `f` dans la chaîne de recherche (les autres paramètres de la page restent). Retourne « ?… » ou « ». */
export function ecrireEtatUrl(search: string, etat: EtatUrlTableau): string {
  const p = new URLSearchParams(search);
  const poser = (k: string, v: string) => (v ? p.set(k, v) : p.delete(k));
  poser("tri", etat.tri ? (etat.tri.sens === "desc" ? `${etat.tri.cle}.desc` : etat.tri.cle) : "");
  poser("q", etat.q.trim() ? etat.q : "");
  poser("f", etat.filtres.join(","));
  const s = p.toString();
  return s ? `?${s}` : "";
}
