/**
 * Liste des projets (/projets), lot 3 : logique PURE des vues (tri, filtre « cette semaine », préférences gardées,
 * cible d'un dépôt dans la vue par étape, positions de la frise, lignes du CSV, raccourcis clavier). Aucun accès à la
 * base ni au DOM : testée par logique.test.ts. Module neutre (importable par les composants client).
 *
 * Les jours sont des chaînes « AAAA-MM-JJ » (ou ISO à minuit UTC) : jamais relus par `new Date(iso)` (veille à 19 h
 * à Québec) ; les calculs passent par `jourLocal` (lib/jour-chantier.ts).
 */
import type { ProjectStatus } from "@prisma/client";
import { jourDe, jourLocal } from "@/lib/jour-chantier";
import { projectStatusLabel } from "@/lib/labels";

/** Copie de ETAPES / LIBELLE_ETAPE de lib/projects/tableau.ts (module serveur) ; égalité vérifiée par le test. */
export const ETAPES_LISTE = ["A_PLANIFIER", "DEPOT_ATTENDU", "DATE_A_CONFIRMER", "MATERIEL_A_COMMANDER", "PRET", "EN_CHANTIER", "A_CLOTURER", "A_FACTURER", "A_ENCAISSER", "PAYE", "EN_PAUSE", "ANNULE"] as const;
export type EtapeListe = (typeof ETAPES_LISTE)[number];
export const LIBELLE_ETAPE_LISTE: Record<EtapeListe, string> = {
  A_PLANIFIER: "À planifier", DEPOT_ATTENDU: "Dépôt attendu", DATE_A_CONFIRMER: "Date à confirmer", MATERIEL_A_COMMANDER: "Matériel à commander", PRET: "Prêt à démarrer",
  EN_CHANTIER: "En chantier", A_CLOTURER: "À clôturer", A_FACTURER: "À facturer", A_ENCAISSER: "À encaisser", PAYE: "Payé", EN_PAUSE: "En pause", ANNULE: "Annulé",
};

/** Ce dont la logique a besoin d'une ligne de la liste (sous-ensemble de ProjectRow). */
export interface LigneProjet {
  id: string;
  name: string;
  clientName: string;
  status: ProjectStatus;
  paye: boolean;
  updatedAt: string;
  dateDebut: string | null;
  dateFin: string | null;
  responsable: string | null;
  etape: string;
  libelleEtape: string;
  avancee: number;
  prochaine: { texte: string; echeance: string | null; urgent: boolean } | null;
  alertes: string[];
  revenuHT: number | null;
  coutPrevu: number | null;
  margePrevue: number | null;
  /** Santé (projets actifs seulement, lib/projects/sante.ts) ; absente = projet non suivi. */
  sante?: { niveau: "vert" | "jaune" | "rouge"; raisons: string[] } | null;
}

// ── Tri ─────────────────────────────────────────────────────────────────────────────────────────────────────

export const CLES_TRI = ["defaut", "nom", "etape", "debut", "fin", "vente", "sante"] as const;
export type CleTri = (typeof CLES_TRI)[number];
export interface Tri { cle: CleTri; sens: "asc" | "desc" }
export const TRI_DEFAUT: Tri = { cle: "defaut", sens: "asc" };

/** Les terminés/annulés descendent au bas de la liste (ordre par défaut). */
const ORDRE_STATUT: Record<ProjectStatus, number> = { EN_COURS: 0, PLANIFIE: 1, EN_PAUSE: 2, TERMINE: 3, ANNULE: 4 };
const rangEtape = (e: string) => { const i = (ETAPES_LISTE as readonly string[]).indexOf(e); return i < 0 ? ETAPES_LISTE.length : i; };
const jourOuNull = (v: string | null) => (v ? v.slice(0, 10) : null);
const RANG_SANTE = { rouge: 0, jaune: 1, vert: 2 } as const;
/**
 * « Les plus malades d'abord » (croissant) : rouge, puis jaune, puis vert ; à niveau égal, le plus de raisons d'abord.
 * Projet sans santé (non actif) : null, toujours en bas.
 */
export const gravite = (p: Pick<LigneProjet, "sante">): number | null => (p.sante ? RANG_SANTE[p.sante.niveau] * 100 - Math.min(p.sante.raisons.length, 99) : null);

/** Trie sans modifier l'entrée. Valeurs absentes (dates, vente) : toujours en bas, quel que soit le sens. */
export function trierProjets<T extends LigneProjet>(rows: readonly T[], tri: Tri): T[] {
  const s = tri.sens === "desc" ? -1 : 1;
  const parDefaut = (a: T, b: T) => ORDRE_STATUT[a.status] - ORDRE_STATUT[b.status] || b.updatedAt.localeCompare(a.updatedAt);
  const avecVides = <V>(va: V | null, vb: V | null, cmp: (x: V, y: V) => number) => (va == null && vb == null ? 0 : va == null ? 1 : vb == null ? -1 : s * cmp(va, vb));
  const cmp = (a: T, b: T): number => {
    switch (tri.cle) {
      case "nom": return s * a.name.localeCompare(b.name, "fr", { sensitivity: "base" });
      case "etape": return s * (rangEtape(a.etape) - rangEtape(b.etape));
      case "debut": return avecVides(jourOuNull(a.dateDebut), jourOuNull(b.dateDebut), (x, y) => x.localeCompare(y));
      case "fin": return avecVides(jourOuNull(a.dateFin), jourOuNull(b.dateFin), (x, y) => x.localeCompare(y));
      case "vente": return avecVides(a.revenuHT || null, b.revenuHT || null, (x, y) => x - y);
      case "sante": return avecVides(gravite(a), gravite(b), (x, y) => x - y);
      default: return 0;
    }
  };
  return [...rows].sort((a, b) => cmp(a, b) || parDefaut(a, b));
}

/** Clic sur un en-tête : même colonne = sens inversé ; nouvelle colonne = croissant ; 3e clic = ordre par défaut. */
export function triSuivant(actuel: Tri, cle: CleTri): Tri {
  if (actuel.cle !== cle) return { cle, sens: "asc" };
  return actuel.sens === "asc" ? { cle, sens: "desc" } : TRI_DEFAUT;
}

// ── Filtre « Cette semaine » ────────────────────────────────────────────────────────────────────────────────

/** Début OU fin dans les 7 prochains jours (aujourd'hui compris). `aujourdhui` : AAAA-MM-JJ du navigateur. */
export function cetteSemaine(p: Pick<LigneProjet, "dateDebut" | "dateFin">, aujourdhui: string): boolean {
  const fin = jourDe(jourLocal(aujourdhui, 7));
  const dans = (v: string | null) => { const j = jourOuNull(v); return !!j && j >= aujourdhui && j <= fin; };
  return dans(p.dateDebut) || dans(p.dateFin);
}

// ── Préférences gardées (localStorage) ──────────────────────────────────────────────────────────────────────

export const VUES = ["tableau", "etapes", "frise"] as const;
export type Vue = (typeof VUES)[number];
export interface Prefs { vue: Vue; filtre: string; tri: Tri }
export const CLE_PREFS = "projets:liste:v1";

/** Relit des préférences (JSON venu du navigateur) : toute valeur inconnue retombe sur le défaut. */
export function lirePrefs(brut: string | null | undefined, filtres: readonly string[]): Prefs {
  const defaut: Prefs = { vue: "tableau", filtre: "tous", tri: TRI_DEFAUT };
  if (!brut) return defaut;
  try {
    const o = JSON.parse(brut) as Record<string, unknown>;
    const t = (o.tri ?? {}) as Record<string, unknown>;
    return {
      vue: (VUES as readonly string[]).includes(o.vue as string) ? (o.vue as Vue) : defaut.vue,
      filtre: filtres.includes(o.filtre as string) ? (o.filtre as string) : defaut.filtre,
      tri: (CLES_TRI as readonly string[]).includes(t.cle as string) ? { cle: t.cle as CleTri, sens: t.sens === "desc" ? "desc" : "asc" } : TRI_DEFAUT,
    };
  } catch {
    return defaut;
  }
}

// ── Filtre et tri dans l'adresse (?filtre=rouge&tri=sante) ──────────────────────────────────────────────────

/**
 * Filtre et tri lus de l'adresse (lien du tableau de bord, favori) : priment sur les préférences gardées. Valeur inconnue
 * = ignorée. Tri : « cle » (croissant) ou « cle-desc ».
 */
export function lireAdresse(params: { filtre?: string | string[] | null; tri?: string | string[] | null }, filtres: readonly string[]): { filtre?: string; tri?: Tri } {
  const un = (v: string | string[] | null | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const out: { filtre?: string; tri?: Tri } = {};
  const f = un(params.filtre);
  if (filtres.includes(f)) out.filtre = f;
  const [cle, sens] = un(params.tri).split("-");
  if ((CLES_TRI as readonly string[]).includes(cle) && cle !== "defaut") out.tri = { cle: cle as CleTri, sens: sens === "desc" ? "desc" : "asc" };
  return out;
}

/** Adresse de la liste pour un filtre et un tri ; les autres paramètres de `actuels` sont gardés. Défauts = absents. */
export function versAdresse(actuels: string, filtre: string, tri: Tri): string {
  const u = new URLSearchParams(actuels);
  if (filtre && filtre !== "tous") u.set("filtre", filtre);
  else u.delete("filtre");
  if (tri.cle !== "defaut") u.set("tri", tri.sens === "desc" ? `${tri.cle}-desc` : tri.cle);
  else u.delete("tri");
  return u.toString();
}

// ── Vue par étape (kanban) ──────────────────────────────────────────────────────────────────────────────────

/**
 * Colonnes où l'on PEUT déposer une carte : leur étape découle directement d'un statut ou du « payé ». Les autres
 * (dépôt attendu, matériel à commander…) sont calculées depuis les données et ne sont pas des cibles.
 */
export const COLONNES_DEPOSABLES: ReadonlySet<EtapeListe> = new Set(["EN_CHANTIER", "A_FACTURER", "EN_PAUSE", "ANNULE", "PAYE"]);

export type Depot =
  | { type: "statut"; statut: ProjectStatus; confirmer: boolean; message: string }
  | { type: "paye"; terminerAussi: boolean; message: string };

/** Ce que fait le dépôt d'une carte dans une colonne ; null = rien (colonne calculée, ou déjà là). */
export function cibleDepot(p: Pick<LigneProjet, "status" | "paye" | "etape" | "name">, colonne: string): Depot | null {
  if (p.etape === colonne) return null;
  switch (colonne) {
    case "EN_CHANTIER": return p.status === "EN_COURS" ? null : { type: "statut", statut: "EN_COURS", confirmer: false, message: `${p.name} : en cours` };
    case "A_FACTURER": return p.status === "TERMINE" ? null : { type: "statut", statut: "TERMINE", confirmer: false, message: `${p.name} : terminé, à facturer` };
    case "EN_PAUSE": return p.status === "EN_PAUSE" ? null : { type: "statut", statut: "EN_PAUSE", confirmer: false, message: `${p.name} : en pause` };
    case "ANNULE": return p.status === "ANNULE" ? null : { type: "statut", statut: "ANNULE", confirmer: true, message: `${p.name} : annulé` };
    case "PAYE": return p.paye && p.status === "TERMINE" ? null : { type: "paye", terminerAussi: p.status !== "TERMINE", message: `${p.name} : payé` };
    default: return null;
  }
}

/** Colonnes de la vue par étape, dans l'ordre de ETAPES, avec leurs cartes ; `vide` = colonne repliée. */
export function colonnesKanban<T extends LigneProjet>(rows: readonly T[]): { etape: EtapeListe; libelle: string; cartes: T[]; deposable: boolean; vide: boolean }[] {
  return ETAPES_LISTE.map((etape) => {
    const cartes = rows.filter((r) => r.etape === etape);
    return { etape, libelle: LIBELLE_ETAPE_LISTE[etape], cartes, deposable: COLONNES_DEPOSABLES.has(etape), vide: cartes.length === 0 };
  });
}

// ── Frise ───────────────────────────────────────────────────────────────────────────────────────────────────

export const JOURS_FRISE = 56; // 8 semaines

/** Écart en jours entre deux jours (b - a). */
export function ecartJours(a: string, b: string): number {
  return Math.round((jourLocal(b).getTime() - jourLocal(a).getTime()) / 86_400_000);
}
export const plusJoursLocal = (j: string, n: number) => jourDe(jourLocal(j, n));

/** Lundi de la semaine du jour. */
export function lundiDe(j: string): string {
  const d = jourLocal(j);
  return jourDe(jourLocal(j, -((d.getDay() + 6) % 7)));
}

/** Début de la fenêtre par défaut : le lundi de la semaine précédant aujourd'hui (un peu de passé visible). */
export const debutFriseDefaut = (aujourdhui: string) => plusJoursLocal(lundiDe(aujourdhui), -7);

export interface BarreFrise {
  /** Premier jour visible de la barre (index dans la fenêtre, 0 = 1er jour). */
  debut: number;
  /** Nombre de jours visibles (≥ 1). */
  jours: number;
  /** Le projet commence avant la fenêtre / finit après. */
  coupeAvant: boolean;
  coupeApres: boolean;
}

/**
 * Position de la barre d'un projet dans la fenêtre [debut, debut + nbJours[. Fin absente = un seul jour. null = pas de
 * date de début, ou projet entièrement hors de la fenêtre.
 */
export function barreFrise(p: Pick<LigneProjet, "dateDebut" | "dateFin">, fenetre: string, nbJours: number = JOURS_FRISE): BarreFrise | null {
  const d = jourOuNull(p.dateDebut);
  if (!d) return null;
  const f0 = jourOuNull(p.dateFin);
  const f = f0 && f0 >= d ? f0 : d;
  const i = ecartJours(fenetre, d);
  const j = ecartJours(fenetre, f);
  if (j < 0 || i >= nbJours) return null;
  const debut = Math.max(0, i);
  const fin = Math.min(nbJours - 1, j);
  return { debut, jours: fin - debut + 1, coupeAvant: i < 0, coupeApres: j >= nbJours };
}

/** Nombre de chantiers par jour de la fenêtre (chevauchements) : sert à la rangée « charge ». */
export function chargeParJour(rows: readonly Pick<LigneProjet, "dateDebut" | "dateFin">[], fenetre: string, nbJours: number = JOURS_FRISE): number[] {
  const n = new Array<number>(nbJours).fill(0);
  for (const r of rows) {
    const b = barreFrise(r, fenetre, nbJours);
    if (b) for (let k = b.debut; k < b.debut + b.jours; k++) n[k]++;
  }
  return n;
}

/** Projets montrés sur la frise : actifs (ni terminés, ni annulés). Triés par date de début ; sans date à part. */
export function projetsFrise<T extends LigneProjet>(rows: readonly T[]): { dates: T[]; sansDate: T[] } {
  const actifs = rows.filter((r) => r.status !== "TERMINE" && r.status !== "ANNULE");
  const dates = actifs.filter((r) => r.dateDebut).sort((a, b) => a.dateDebut!.slice(0, 10).localeCompare(b.dateDebut!.slice(0, 10)) || a.name.localeCompare(b.name, "fr"));
  return { dates, sansDate: actifs.filter((r) => !r.dateDebut) };
}

// ── Export CSV ──────────────────────────────────────────────────────────────────────────────────────────────

const montant = (v: number | null) => (v == null ? "" : v.toFixed(2).replace(".", ","));

/** Lignes du CSV (en-tête compris). Vente / coût prévu / marge seulement pour les rôles des finances. */
export function lignesCsv(rows: readonly LigneProjet[], finance: boolean): string[][] {
  const tete = ["Projet", "Client", "Statut", "Étape", "Avancée (%)", "Début", "Fin", "Responsable", "Prochaine action", "Échéance", "Alertes"];
  if (finance) tete.push("Vente HT", "Coût prévu", "Marge prévue");
  return [
    tete,
    ...rows.map((p) => {
      const l = [
        p.name, p.clientName, projectStatusLabel[p.status] ?? p.status, p.libelleEtape, String(p.avancee), jourOuNull(p.dateDebut) ?? "", jourOuNull(p.dateFin) ?? "",
        p.responsable ?? "", p.prochaine?.texte ?? "", p.prochaine?.echeance?.slice(0, 10) ?? "", p.alertes.join(" | "),
      ];
      if (finance) l.push(montant(p.revenuHT || null), montant(p.coutPrevu), montant(p.margePrevue));
      return l;
    }),
  ];
}

/** Texte CSV : séparateur « ; » (Excel en français), guillemets au besoin, fin de ligne CRLF, BOM UTF-8 en tête. */
export function versCsv(lignes: readonly (readonly string[])[]): string {
  const champ = (v: string) => (/[";\r\n]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  // Une valeur qui commence par = + - @ serait lue comme une formule par Excel : neutralisée.
  const sur = (v: string) => (/^[=+\-@]/.test(v) && !/^-?\d/.test(v) ? `'${v}` : v);
  return "﻿" + lignes.map((l) => l.map((v) => champ(sur(v))).join(";")).join("\r\n") + "\r\n";
}

// ── Raccourcis clavier ──────────────────────────────────────────────────────────────────────────────────────

export type Raccourci = "recherche" | "nouveau" | "echap" | "supprimer" | "aide" | null;

/**
 * Touche → raccourci de /projets. Jamais quand on écrit dans un champ (sauf Échap, laissé au champ lui-même), ni avec
 * Ctrl / ⌘ / Alt (raccourcis du navigateur et du CRM).
 */
export function raccourciPour(e: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }, dansChamp: boolean): Raccourci {
  if (dansChamp || e.ctrlKey || e.metaKey || e.altKey) return null;
  switch (e.key) {
    case "/": return "recherche";
    case "n": case "N": return "nouveau";
    case "Escape": return "echap";
    case "Delete": return "supprimer";
    case "?": return "aide";
    default: return null;
  }
}
