/**
 * Géométrie du Gantt maison (module PUR, testé par gantt-geometrie.test.ts) : jours, bornes de la frise, en-têtes,
 * position des barres, glissement aimanté au jour, tracé des flèches de dépendance, encre lisible sur une couleur.
 *
 * Les jours sont des ENTIERS (jours depuis le 1970-01-01, calendrier UTC) : les tâches sont des JOURS enregistrés à
 * minuit UTC (voir lib/jour-chantier.ts) ; on lit « AAAA-MM-JJ » tel quel, sans jamais passer par l'heure locale,
 * donc aucun décalage d'un jour possible. Le seul passage en date locale sert à `isBusinessDay` (jours fériés).
 */
import { businessDaysBetween, isBusinessDay, isHoliday } from "@/lib/planning";

export const JOUR_MS = 86_400_000;

export type Zoom = "jour" | "semaine" | "mois";
/** Largeur d'une journée (px) selon le zoom. */
export const LARGEUR_JOUR: Record<Zoom, number> = { jour: 40, semaine: 18, mois: 6 };
export const ZOOMS: { zoom: Zoom; libelle: string }[] = [
  { zoom: "jour", libelle: "Jour" },
  { zoom: "semaine", libelle: "Semaine" },
  { zoom: "mois", libelle: "Mois" },
];

export const HAUTEUR_LIGNE = 44;
export const HAUTEUR_BARRE = 26;
export const HAUTEUR_ENTETE_MOIS = 26;
export const HAUTEUR_ENTETE_JOURS = 30;
export const HAUTEUR_ENTETE = HAUTEUR_ENTETE_MOIS + HAUTEUR_ENTETE_JOURS;
/** Demi-diagonale du losange d'un jalon (px) : les flèches s'y accrochent. */
export const DEMI_JALON = 9;

/* ── Jours ─────────────────────────────────────────────────────────────────────────────────────────── */

/** « AAAA-MM-JJ… » (ou ISO complet) → numéro de jour. */
export function jourNum(iso: string): number {
  const [a, m, j] = iso.slice(0, 10).split("-").map(Number);
  return Math.round(Date.UTC(a, m - 1, j) / JOUR_MS);
}

/** Numéro de jour → « AAAA-MM-JJ ». */
export function jourStr(n: number): string {
  return new Date(n * JOUR_MS).toISOString().slice(0, 10);
}

/** Numéro de jour → minuit LOCAL du même jour (pour lib/planning). */
export function dateLocale(n: number): Date {
  const d = new Date(n * JOUR_MS);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** 0 = dimanche … 6 = samedi. */
export function jourSemaine(n: number): number {
  return new Date(n * JOUR_MS).getUTCDay();
}

export function estOuvrable(n: number): boolean {
  return isBusinessDay(dateLocale(n));
}

export function estFerie(n: number): boolean {
  return isHoliday(dateLocale(n));
}

/** Jours ouvrables entre deux jours (bornes incluses). */
export function joursOuvrables(debut: number, fin: number): number {
  return businessDaysBetween(dateLocale(debut), dateLocale(fin));
}

const format = (n: number, o: Intl.DateTimeFormatOptions) =>
  new Date(n * JOUR_MS).toLocaleDateString("fr-CA", { ...o, timeZone: "UTC" });

/** « 3 déc. » */
export const jourCourt = (n: number) => format(n, { day: "numeric", month: "short" });
/** « jeudi 3 décembre 2026 » */
export const jourLong = (n: number) => format(n, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

/* ── Bornes et en-têtes ────────────────────────────────────────────────────────────────────────────── */

export interface Bornes {
  /** Premier jour affiché (toujours un lundi). */
  origine: number;
  nbJours: number;
  /** Début de la première tâche et fin de la dernière (pour ouvrir la frise au bon endroit). */
  premier: number;
  dernier: number;
}

/**
 * Étendue de la frise : une semaine avant la première tâche (reculée au lundi), trois semaines après la dernière,
 * six semaines au minimum. Aujourd'hui est inclus s'il est à moins de 180 jours du projet.
 */
export function bornes(taches: { debut: number; fin: number }[], aujourdhui: number): Bornes {
  let min = Infinity;
  let max = -Infinity;
  for (const t of taches) {
    min = Math.min(min, t.debut);
    max = Math.max(max, t.fin, t.debut);
  }
  if (!Number.isFinite(min)) min = max = aujourdhui;
  const premier = min;
  const dernier = max;
  if (aujourdhui >= min - 180 && aujourdhui <= max + 180) {
    min = Math.min(min, aujourdhui);
    max = Math.max(max, aujourdhui);
  }
  let origine = min - 7;
  origine -= (jourSemaine(origine) + 6) % 7; // recule au lundi
  const nbJours = Math.max(max + 21 - origine + 1, 42);
  return { origine, nbJours, premier, dernier };
}

export interface CaseMois {
  cle: string;
  libelle: string;
  x: number;
  largeur: number;
}
export interface Graduation {
  n: number;
  x: number;
  largeur: number;
  libelle: string;
  /** Initiale du jour (zoom Jour seulement). */
  lettre: string | null;
  nonOuvrable: boolean;
}

/** En-tête à deux niveaux : mois, puis jours (Jour, Semaine) ou semaines (Mois, étiquette = lundi). */
export function entetes(origine: number, nbJours: number, zoom: Zoom): { mois: CaseMois[]; graduations: Graduation[] } {
  const lj = LARGEUR_JOUR[zoom];
  const mois: CaseMois[] = [];
  const graduations: Graduation[] = [];
  for (let i = 0; i < nbJours; i++) {
    const n = origine + i;
    const d = new Date(n * JOUR_MS);
    const cle = `${d.getUTCFullYear()}-${d.getUTCMonth()}`;
    const der = mois[mois.length - 1];
    if (!der || der.cle !== cle) mois.push({ cle, libelle: "", x: i * lj, largeur: lj });
    else der.largeur += lj;

    if (zoom === "mois") {
      if (jourSemaine(n) === 1) {
        graduations.push({ n, x: i * lj, largeur: 7 * lj, libelle: String(d.getUTCDate()), lettre: null, nonOuvrable: false });
      }
    } else {
      graduations.push({
        n,
        x: i * lj,
        largeur: lj,
        libelle: String(d.getUTCDate()),
        lettre: zoom === "jour" ? format(n, { weekday: "narrow" }).toUpperCase() : null,
        nonOuvrable: !estOuvrable(n),
      });
    }
  }
  for (const m of mois) {
    const [a, mo] = m.cle.split("-").map(Number);
    const n = Math.round(Date.UTC(a, mo, 1) / JOUR_MS);
    m.libelle = m.largeur >= 110 ? format(n, { month: "long", year: "numeric" }) : m.largeur >= 44 ? format(n, { month: "short" }) : "";
  }
  return { mois, graduations };
}

export interface PlageGrise {
  x: number;
  largeur: number;
  ferie: boolean;
}

/** Fins de semaine et jours fériés du Québec, fusionnés en plages contiguës (moins d'éléments à dessiner). */
export function plagesNonOuvrables(origine: number, nbJours: number, largeurJour: number): PlageGrise[] {
  const out: PlageGrise[] = [];
  for (let i = 0; i < nbJours; i++) {
    const n = origine + i;
    if (estOuvrable(n)) continue;
    const ferie = estFerie(n);
    const der = out[out.length - 1];
    if (der && Math.round((der.x + der.largeur) / largeurJour) === i) {
      der.largeur += largeurJour;
      der.ferie ||= ferie;
    } else out.push({ x: i * largeurJour, largeur: largeurJour, ferie });
  }
  return out;
}

/* ── Barres ────────────────────────────────────────────────────────────────────────────────────────── */

export interface Position {
  /** Bord gauche (tâche) ou centre (jalon). */
  x: number;
  largeur: number;
  /** Où sort une flèche (fin) et où elle entre (début). */
  sortie: number;
  entree: number;
}

export function positionBarre(debut: number, fin: number, jalon: boolean, origine: number, largeurJour: number): Position {
  if (jalon) {
    const c = (debut - origine) * largeurJour + largeurJour / 2;
    return { x: c, largeur: 0, sortie: c + DEMI_JALON, entree: c - DEMI_JALON };
  }
  const x = (debut - origine) * largeurJour;
  const largeur = (Math.max(fin, debut) - debut + 1) * largeurJour;
  return { x, largeur, sortie: x + largeur, entree: x };
}

/** Le nom tient-il dans la barre ? (≈ 6,6 px par caractère en 12 px, plus le rembourrage et l'icône). */
export function etiquetteDedans(nom: string, largeur: number): boolean {
  return largeur >= nom.length * 6.6 + 22;
}

export function enRetard(fin: number, progression: number, aujourdhui: number): boolean {
  return fin < aujourdhui && progression < 100;
}

/** Encre lisible sur une couleur « #rrggbb » (ou « #rgb ») : texte sombre sur couleur claire, blanc sinon. */
export function encreSur(couleur: string | null): "sombre" | "clair" {
  const m = couleur?.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return "clair";
  const h = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  const lin = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const L = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  // Contraste contre le blanc (1,05/(L+0,05)) vs contre le noir ((L+0,05)/0,05) : on garde le meilleur.
  return (L + 0.05) / 0.05 > 1.05 / (L + 0.05) ? "sombre" : "clair";
}

/* ── Glissement ────────────────────────────────────────────────────────────────────────────────────── */

export type ModeGlisse = "deplacer" | "debut" | "fin" | "progres";

/** Déplacement en pixels → jours entiers (aimanté au jour). */
export function deltaJours(dx: number, largeurJour: number): number {
  return Math.round(dx / largeurJour) || 0;
}

/** Nouvelles dates après un glissement de `delta` jours. Jamais fin < début ; un jalon ne fait que se déplacer. */
export function appliquerGlisse(
  base: { debut: number; fin: number },
  mode: Exclude<ModeGlisse, "progres">,
  delta: number,
  jalon: boolean,
): { debut: number; fin: number } {
  if (jalon || mode === "deplacer") {
    const debut = base.debut + delta;
    return { debut, fin: jalon ? debut : base.fin + delta };
  }
  if (mode === "debut") return { debut: Math.min(base.debut + delta, base.fin), fin: base.fin };
  return { debut: base.debut, fin: Math.max(base.fin + delta, base.debut) };
}

/** Progression après avoir tiré la poignée de `dx` px sur une barre de `largeur` px : 0 à 100, par pas de 5. */
export function progressionDepuis(depart: number, dx: number, largeur: number): number {
  if (largeur <= 0) return depart;
  const p = Math.round((depart + (dx / largeur) * 100) / 5) * 5;
  return Math.max(0, Math.min(100, p));
}

/* ── Flèches de dépendance (fin → début) ───────────────────────────────────────────────────────────── */

export type Point = [number, number];

/**
 * Tracé orthogonal d'une flèche de la fin du prédécesseur (sx, sy) au début du successeur (ex, ey).
 * Assez de place : sortie, descente, entrée. Sinon (successeur qui commence avant la fin) : on contourne par
 * l'interligne, entre les deux rangées.
 */
export function pointsFleche(sx: number, sy: number, ex: number, ey: number, hauteurLigne = HAUTEUR_LIGNE, ecart = 8): Point[] {
  if (ex - sx >= 2 * ecart) {
    const mx = sx + ecart;
    return [[sx, sy], [mx, sy], [mx, ey], [ex, ey]];
  }
  const ym = sy + (ey >= sy ? hauteurLigne / 2 : -hauteurLigne / 2);
  return [[sx, sy], [sx + ecart, sy], [sx + ecart, ym], [ex - ecart, ym], [ex - ecart, ey], [ex, ey]];
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Chemin SVG passant par les points, coins arrondis (rayon `rayon`, réduit si un segment est court). */
export function cheminArrondi(points: Point[], rayon = 5): string {
  const pts = points.filter((p, i) => i === 0 || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]);
  if (pts.length < 2) return "";
  let d = `M${r1(pts[0][0])},${r1(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1];
    const [cx, cy] = pts[i];
    const [nx, ny] = pts[i + 1];
    const l1 = Math.hypot(cx - px, cy - py);
    const l2 = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(rayon, l1 / 2, l2 / 2);
    if (r <= 0) {
      d += ` L${r1(cx)},${r1(cy)}`;
      continue;
    }
    const ax = cx + ((px - cx) / l1) * r;
    const ay = cy + ((py - cy) / l1) * r;
    const bx = cx + ((nx - cx) / l2) * r;
    const by = cy + ((ny - cy) / l2) * r;
    d += ` L${r1(ax)},${r1(ay)} Q${r1(cx)},${r1(cy)} ${r1(bx)},${r1(by)}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L${r1(last[0])},${r1(last[1])}`;
}

/** Pluriel simple : « 1 jour ouvrable », « 5 jours ouvrables ». */
export function dureeTexte(n: number): string {
  return `${n} jour${n > 1 ? "s" : ""} ouvrable${n > 1 ? "s" : ""}`;
}
