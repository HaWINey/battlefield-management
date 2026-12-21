/**
 * Rafale libre / BOÎTE DE RÉCEPTION des mesures — module PUR. Plan mesures-reekon, § 4.5 et § 1.1.
 *
 * On mesure sans regarder l'écran (ruban en rafale) ou on vide la mémoire de l'outil : les mesures
 * arrivent SANS cible et tombent dans une file. On les place ensuite d'un toucher (une mesure, puis un
 * mur du plan ou la cible en cours), on écarte les mauvaises, on annule. Tout est gardé sur l'appareil
 * (`serialiser` → localStorage) : rien ne se perd si la page se ferme.
 *
 * Les opérations sont PURES : chacune rend une nouvelle boîte, et ce que l'écran doit appliquer à la
 * fiche (placer = poser la mesure sur sa cible ; annuler un placement = remettre l'ancienne valeur).
 */

import { cibleSuivante, lireRuban, type FrappeFinie, type UniteNue } from "../ruban";

export type SourceRecue = "RUBAN" | "LASER" | "DOIGT" | "MEMOIRE";

export interface MesureRecue {
  /** Identifiant unique (UUID créé sur l'appareil, ou identifiant de la mémoire de l'outil). */
  id: string;
  /** Valeur en mm entiers. */
  mm: number;
  source: SourceRecue;
  /** Instant de la prise (ISO). */
  recueLe: string;
  /** Groupe et lettre de la mémoire de l'outil (ex. groupe « 3 », lettre « B »), s'il y en a. */
  groupe?: string | null;
  lettre?: string | null;
  /** Ce que l'appareil a tapé, tel quel. */
  texteBrut?: string | null;
}

export type Operation =
  | { genre: "placee"; mesure: MesureRecue; rang: number; cible: string; avantMm: number | null }
  | { genre: "ecartee"; mesure: MesureRecue; rang: number }
  | { genre: "ajout"; ids: string[] };

export interface BoiteReception {
  version: 1;
  file: MesureRecue[];
  /** Pour « Annuler » (les plus récentes à la fin). */
  historique: Operation[];
}

export const BOITE_VIDE: BoiteReception = { version: 1, file: [], historique: [] };
export const FILE_MAX = 300;
export const HISTORIQUE_MAX = 50;
/** Deux mesures de même valeur, même source, même groupe et lettre, à moins de ceci l'une de l'autre = la même (mémoire relue deux fois). */
export const FENETRE_DOUBLON_MS = 1500;

export const cleStockageBoite = (ficheId: string) => `croquis:boite:v1:${ficheId}`;

const SOURCES: readonly SourceRecue[] = ["RUBAN", "LASER", "DOIGT", "MEMOIRE"];

/** Mesure bien formée (sinon null) : mm entier de 1 à 100 000, date lisible, identifiant court. */
export function nettoyerMesure(m: unknown): MesureRecue | null {
  if (!m || typeof m !== "object") return null;
  const x = m as Record<string, unknown>;
  const mm = Number(x.mm);
  const t = typeof x.recueLe === "string" ? new Date(x.recueLe) : null;
  if (typeof x.id !== "string" || !x.id || x.id.length > 80) return null;
  if (!Number.isInteger(mm) || mm <= 0 || mm > 100_000) return null;
  if (!SOURCES.includes(x.source as SourceRecue)) return null;
  if (!t || Number.isNaN(t.getTime())) return null;
  const court = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
  return { id: x.id, mm, source: x.source as SourceRecue, recueLe: t.toISOString(), groupe: court(x.groupe, 20), lettre: court(x.lettre, 4), texteBrut: court(x.texteBrut, 80) };
}

function estDoublon(a: MesureRecue, b: MesureRecue): boolean {
  if (a.id === b.id) return true;
  return a.mm === b.mm && a.source === b.source && (a.groupe ?? null) === (b.groupe ?? null) && (a.lettre ?? null) === (b.lettre ?? null)
    && Math.abs(new Date(a.recueLe).getTime() - new Date(b.recueLe).getTime()) <= FENETRE_DOUBLON_MS;
}

const garderHistorique = (h: Operation[]) => h.slice(-HISTORIQUE_MAX);

/** Ajoute des mesures à la file (sans doublon, déjà placées comprises dans l'historique récent). */
export function ajouter(b: BoiteReception, mesures: unknown[]): { boite: BoiteReception; ajoutees: number; doublons: number; refusees: number } {
  const connues: MesureRecue[] = [...b.file, ...b.historique.flatMap((o) => (o.genre === "ajout" ? [] : [o.mesure]))];
  const neuves: MesureRecue[] = [];
  let doublons = 0, refusees = 0;
  for (const brut of mesures) {
    const m = nettoyerMesure(brut);
    if (!m) { refusees++; continue; }
    if ([...connues, ...neuves].some((k) => estDoublon(k, m))) { doublons++; continue; }
    neuves.push(m);
  }
  if (!neuves.length) return { boite: b, ajoutees: 0, doublons, refusees };
  const file = [...b.file, ...neuves].slice(-FILE_MAX);
  return { boite: { ...b, file, historique: garderHistorique([...b.historique, { genre: "ajout", ids: neuves.map((m) => m.id) }]) }, ajoutees: neuves.length, doublons, refusees };
}

/** Frappe du ruban (mode rafale) → mesure reçue ; null si illisible. */
export function depuisFrappe(f: FrappeFinie, uniteNue: UniteNue, id: string, maintenant: Date): MesureRecue | null {
  const l = lireRuban(f.brut, uniteNue);
  if (!l) return null;
  return { id, mm: l.mm, source: f.appareil ? "RUBAN" : "DOIGT", recueLe: maintenant.toISOString(), texteBrut: f.brut.slice(0, 80) };
}

export interface ActionPlacement {
  /** Cible du tableau blanc (référence d'un mur, « plafond », « diag:<ref> »…). */
  cible: string;
  mm: number;
  mesure: MesureRecue;
}

/**
 * Place une mesure de la file sur une cible : elle quitte la file. `avantMm` = valeur actuelle de la cible
 * (pour pouvoir l'y remettre en annulant). null si la mesure n'est plus dans la file.
 */
export function placer(b: BoiteReception, id: string, cible: string, avantMm: number | null): { boite: BoiteReception; action: ActionPlacement } | null {
  const rang = b.file.findIndex((m) => m.id === id);
  if (rang < 0 || !cible) return null;
  const mesure = b.file[rang];
  return {
    boite: { ...b, file: b.file.filter((_, i) => i !== rang), historique: garderHistorique([...b.historique, { genre: "placee", mesure, rang, cible, avantMm }]) },
    action: { cible, mm: mesure.mm, mesure },
  };
}

/** Écarte une mesure (mauvaise prise) ; null si elle n'est plus dans la file. */
export function ecarter(b: BoiteReception, id: string): BoiteReception | null {
  const rang = b.file.findIndex((m) => m.id === id);
  if (rang < 0) return null;
  return { ...b, file: b.file.filter((_, i) => i !== rang), historique: garderHistorique([...b.historique, { genre: "ecartee", mesure: b.file[rang], rang }]) };
}

/** Écarte tout ce qui reste dans la file (une seule opération à annuler par mesure). */
export function viderFile(b: BoiteReception): BoiteReception {
  return b.file.reduce((x, m) => ecarter(x, m.id) ?? x, b);
}

export type Defaire =
  | { genre: "placee"; cible: string; avantMm: number | null; mesure: MesureRecue }
  | { genre: "ecartee"; mesure: MesureRecue }
  | { genre: "ajout"; retirees: number };

/**
 * Annule la dernière opération. Un placement annulé remet la mesure dans la file ET rend
 * `{ cible, avantMm }` : l'écran remet l'ancienne valeur de la cible. null s'il n'y a rien à annuler.
 */
export function annuler(b: BoiteReception): { boite: BoiteReception; defaire: Defaire } | null {
  const op = b.historique[b.historique.length - 1];
  if (!op) return null;
  const historique = b.historique.slice(0, -1);
  if (op.genre === "ajout") {
    const ids = new Set(op.ids);
    const file = b.file.filter((m) => !ids.has(m.id));
    return { boite: { ...b, file, historique }, defaire: { genre: "ajout", retirees: b.file.length - file.length } };
  }
  const file = b.file.slice();
  file.splice(Math.min(op.rang, file.length), 0, op.mesure);
  return {
    boite: { ...b, file, historique },
    defaire: op.genre === "placee" ? { genre: "placee", cible: op.cible, avantMm: op.avantMm, mesure: op.mesure } : { genre: "ecartee", mesure: op.mesure },
  };
}

export type OrdreFile = "recent" | "ancien" | "groupe";

/** File triée (copie) : plus récentes d'abord, plus anciennes d'abord, ou par groupe puis lettre de la mémoire. */
export function trier(file: MesureRecue[], ordre: OrdreFile): MesureRecue[] {
  const t = (m: MesureRecue) => new Date(m.recueLe).getTime();
  const l = file.slice();
  if (ordre === "recent") return l.sort((a, b) => t(b) - t(a));
  if (ordre === "ancien") return l.sort((a, b) => t(a) - t(b));
  const num = (s: string | null | undefined) => (s && /^\d+$/.test(s) ? Number(s) : Number.POSITIVE_INFINITY);
  return l.sort((a, b) => {
    const ga = a.groupe ?? "", gb = b.groupe ?? "";
    if (ga !== gb) return num(ga) - num(gb) || ga.localeCompare(gb, "fr");
    const la = a.lettre ?? "", lb = b.lettre ?? "";
    return la.localeCompare(lb, "fr") || t(a) - t(b);
  });
}

export interface CibleEstimee {
  cle: string;
  mesuree: boolean;
  /** Valeur attendue (cote du plan importé, longueur déduite par le moteur…), mm ; null = inconnue. */
  estimeMm?: number | null;
}

export interface Suggestion {
  cle: string;
  /** « proche » = la valeur attendue de cette cible ressemble à la mesure ; « prochaine » = la prochaine cible non mesurée. */
  raison: "proche" | "prochaine";
  ecartMm?: number;
}

/** Au-delà de cet écart relatif, une cible estimée n'est pas « proche » de la mesure. */
export const ECART_RELATIF_PROCHE = 0.15;

/**
 * Où placer cette mesure ? D'abord les cibles non mesurées dont la valeur attendue est la plus proche
 * (à 15 % près), puis la prochaine cible non mesurée après `courante`. Au plus `max` suggestions.
 */
export function suggestions(m: Pick<MesureRecue, "mm">, cibles: CibleEstimee[], courante: string | null, max = 3): Suggestion[] {
  const proches = cibles
    .filter((c) => !c.mesuree && c.estimeMm != null && c.estimeMm > 0 && Math.abs(m.mm - c.estimeMm) <= ECART_RELATIF_PROCHE * c.estimeMm)
    .map((c) => ({ cle: c.cle, raison: "proche" as const, ecartMm: Math.round(m.mm - c.estimeMm!) }))
    .sort((a, b) => Math.abs(a.ecartMm) - Math.abs(b.ecartMm));
  const r: Suggestion[] = proches.slice(0, max);
  const suivante = cibleSuivante(cibles.map((c) => ({ cle: c.cle, mesuree: c.mesuree })), courante);
  if (suivante && !r.some((s) => s.cle === suivante)) r.push({ cle: suivante, raison: "prochaine" });
  return r.slice(0, max);
}

/** Texte pour localStorage. */
export function serialiser(b: BoiteReception): string {
  return JSON.stringify({ version: 1, file: b.file, historique: b.historique });
}

/** Relit la boîte gardée ; tout ce qui est illisible est laissé de côté (jamais d'erreur). */
export function deserialiser(texte: string | null | undefined): BoiteReception {
  if (!texte) return BOITE_VIDE;
  try {
    const x = JSON.parse(texte) as { version?: unknown; file?: unknown; historique?: unknown };
    if (x.version !== 1) return BOITE_VIDE;
    const file = (Array.isArray(x.file) ? x.file : []).map(nettoyerMesure).filter((m): m is MesureRecue => m !== null).slice(-FILE_MAX);
    const historique: Operation[] = [];
    for (const o of Array.isArray(x.historique) ? x.historique : []) {
      if (!o || typeof o !== "object") continue;
      const op = o as Record<string, unknown>;
      if (op.genre === "ajout" && Array.isArray(op.ids)) historique.push({ genre: "ajout", ids: op.ids.filter((i): i is string => typeof i === "string") });
      else if (op.genre === "placee" || op.genre === "ecartee") {
        const mesure = nettoyerMesure(op.mesure);
        const rang = Number(op.rang);
        if (!mesure || !Number.isInteger(rang) || rang < 0) continue;
        if (op.genre === "ecartee") historique.push({ genre: "ecartee", mesure, rang });
        else if (typeof op.cible === "string" && op.cible) {
          const avant = op.avantMm === null ? null : Number(op.avantMm);
          historique.push({ genre: "placee", mesure, rang, cible: op.cible, avantMm: avant !== null && Number.isFinite(avant) ? avant : null });
        }
      }
    }
    return { version: 1, file, historique: garderHistorique(historique) };
  } catch {
    return BOITE_VIDE;
  }
}
