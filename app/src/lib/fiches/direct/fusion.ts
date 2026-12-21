/**
 * Relevé À DEUX en direct (plan § 11) : opérations horodatées et signées par appareil, et leur FUSION.
 * Module PUR : ni React, ni Prisma, ni réseau.
 *
 * Modèle : chaque « objet » du relevé (la pièce, un mur, un élément, une diagonale) a des CHAMPS ; chaque champ est un
 * registre « dernière écriture gagne » (LWW) avec son horloge. On ne remplace JAMAIS un objet ou la fiche entière :
 * deux personnes qui mesurent deux champs différents du même mur gardent toutes les deux leur mesure.
 *
 * Horloge : hybride (temps de l'appareil + compteur + appareil), ordre TOTAL et identique partout :
 *   a < b  ⇔  a.t < b.t, sinon a.n < b.n, sinon a.app < b.app (ordre des chaînes).
 *
 * Existence (objets créés par « ajout » : murs, éléments, diagonales) : l'objet est VIVANT si sa dernière horloge
 * d'ajout est plus grande que sa dernière horloge de retrait.
 *
 * RÈGLE « SUPPRESSION CONTRE MODIFICATION » (écrite ici, testée dans fusion.test.ts) :
 *   1. Un retrait l'emporte sur toute modification, qu'elle soit plus ancienne OU plus récente : modifier un objet ne le
 *      fait JAMAIS revivre (pas de résurrection accidentelle d'une fenêtre retirée par l'autre personne).
 *   2. La modification n'est pas perdue pour autant : son registre est gardé (fusion commutative), mais invisible, et
 *      elle est signalée dans `conflits` (« Jean a mesuré la fenêtre que vous avez retirée »).
 *   3. Seul un NOUVEL AJOUT, d'horloge plus récente que le retrait, fait revivre l'objet (geste volontaire : « rétablir »).
 *      Il revit avec la valeur la plus récente de chaque champ.
 *
 * Propriétés garanties (tests) : idempotence (une opération reçue deux fois = une fois), commutativité et associativité
 * (l'ordre d'arrivée ne change rien), déterminisme (deux appareils qui ont reçu les mêmes opérations ont le même état).
 */

export interface Horloge {
  /** Millisecondes (horloge de l'appareil, corrigée par ce qu'il a déjà vu). */
  t: number;
  /** Compteur à t égal. */
  n: number;
  /** Identifiant de l'appareil (court, stable pour une session). */
  app: string;
}

export function comparerHorloges(a: Horloge, b: Horloge): number {
  if (a.t !== b.t) return a.t < b.t ? -1 : 1;
  if (a.n !== b.n) return a.n < b.n ? -1 : 1;
  return a.app < b.app ? -1 : a.app > b.app ? 1 : 0;
}
const plusRecente = (a: Horloge | null | undefined, b: Horloge | null | undefined): Horloge | null =>
  !a ? b ?? null : !b ? a : comparerHorloges(a, b) >= 0 ? a : b;

/** Nouvelle horloge locale (envoi d'une opération). */
export function tic(derniere: Horloge | null, maintenant: number, app: string): Horloge {
  if (!derniere || maintenant > derniere.t) return { t: maintenant, n: 0, app };
  return { t: derniere.t, n: derniere.n + 1, app };
}
/** Horloge locale après réception d'une opération distante (elle ne recule jamais, même si l'autre appareil avance). */
export function recevoirHorloge(locale: Horloge | null, distante: Horloge, maintenant: number, app: string): Horloge {
  const t = Math.max(locale?.t ?? 0, distante.t, maintenant);
  const n = t === (locale?.t ?? -1) && t === distante.t ? Math.max(locale!.n, distante.n) + 1
    : t === (locale?.t ?? -1) ? locale!.n + 1
    : t === distante.t ? distante.n + 1
    : 0;
  return { t, n, app };
}

/** « piece » ou « <genre>:<ref> » (mur, el, ctl). */
export type Objet = string;

export type Operation =
  | { id: string; h: Horloge; auteur?: string; type: "champ"; objet: Objet; champ: string; valeur: unknown }
  | { id: string; h: Horloge; auteur?: string; type: "ajout"; objet: Objet; valeur: Record<string, unknown> }
  | { id: string; h: Horloge; auteur?: string; type: "retrait"; objet: Objet };

export interface Registre { v: unknown; h: Horloge; auteur?: string }

export interface EtatDirect {
  /** registres[objet][champ] */
  registres: Record<Objet, Record<string, Registre>>;
  /** Horloges d'existence des objets créés par ajout. */
  vie: Record<Objet, { ajout: Horloge | null; retrait: Horloge | null; retraitPar?: string }>;
  /** Dernière horloge vue (pour `recevoirHorloge`). */
  max: Horloge | null;
}

export const etatVide = (): EtatDirect => ({ registres: {}, vie: {}, max: null });

/** Ce que l'opération change dans la vue (ce que l'écran doit faire). */
export type Effet =
  | { t: "rien" } // déjà vue, ou plus ancienne que ce qu'on a
  | { t: "champ"; objet: Objet; champ: string; valeur: unknown }
  | { t: "masque"; objet: Objet; champ: string } // modification d'un objet retiré : gardée, invisible (règle 1-2)
  | { t: "ajoute"; objet: Objet; valeur: Record<string, unknown> } // l'objet (re)devient vivant : valeur complète à jour
  | { t: "retire"; objet: Objet };

/** Objets dont l'existence se gère par ajout / retrait (la pièce existe toujours). */
export const aUneVie = (objet: Objet) => objet !== "piece";
export function estVivant(e: EtatDirect, objet: Objet): boolean {
  if (!aUneVie(objet)) return true;
  const v = e.vie[objet];
  if (!v) return true; // objet déjà là avant le direct (jamais vu ajouté ni retiré)
  if (!v.retrait) return true;
  return !!v.ajout && comparerHorloges(v.ajout, v.retrait) > 0;
}

/** Valeur courante d'un objet (registres les plus récents de chacun de ses champs). */
export function valeurObjet(e: EtatDirect, objet: Objet): Record<string, unknown> {
  const r = e.registres[objet] ?? {};
  return Object.fromEntries(Object.entries(r).map(([k, x]) => [k, x.v]));
}

function cloner(e: EtatDirect): EtatDirect {
  return {
    registres: Object.fromEntries(Object.entries(e.registres).map(([o, r]) => [o, { ...r }])),
    vie: Object.fromEntries(Object.entries(e.vie).map(([o, v]) => [o, { ...v }])),
    max: e.max,
  };
}

function ecrire(e: EtatDirect, objet: Objet, champ: string, v: unknown, h: Horloge, auteur?: string): boolean {
  const r = (e.registres[objet] ??= {});
  const avant = r[champ];
  if (avant && comparerHorloges(avant.h, h) >= 0) return false;
  r[champ] = { v, h, ...(auteur ? { auteur } : {}) };
  return true;
}

/** Applique UNE opération. Ne modifie pas `etat` : renvoie le nouvel état et l'effet sur la vue. */
export function appliquer(etat: EtatDirect, op: Operation): { etat: EtatDirect; effet: Effet } {
  const e = cloner(etat);
  e.max = plusRecente(e.max, op.h);
  if (op.type === "champ") {
    const change = ecrire(e, op.objet, op.champ, op.valeur, op.h, op.auteur);
    if (!change) return { etat: e, effet: { t: "rien" } };
    if (!estVivant(e, op.objet)) return { etat: e, effet: { t: "masque", objet: op.objet, champ: op.champ } };
    return { etat: e, effet: { t: "champ", objet: op.objet, champ: op.champ, valeur: op.valeur } };
  }
  const avantVivant = estVivant(e, op.objet);
  const vie = (e.vie[op.objet] ??= { ajout: null, retrait: null });
  if (op.type === "ajout") {
    if (vie.ajout && comparerHorloges(vie.ajout, op.h) === 0) return { etat: e, effet: { t: "rien" } }; // déjà reçu
    for (const [k, v] of Object.entries(op.valeur)) ecrire(e, op.objet, k, v, op.h, op.auteur);
    vie.ajout = plusRecente(vie.ajout, op.h);
    // Vivant après : l'écran pose (ou remet à jour) l'objet avec la valeur la plus récente de chaque champ.
    return estVivant(e, op.objet) ? { etat: e, effet: { t: "ajoute", objet: op.objet, valeur: valeurObjet(e, op.objet) } } : { etat: e, effet: { t: "rien" } };
  }
  // retrait
  if (vie.retrait && comparerHorloges(vie.retrait, op.h) >= 0) return { etat: e, effet: { t: "rien" } };
  vie.retrait = op.h;
  vie.retraitPar = op.auteur;
  return { etat: e, effet: avantVivant && !estVivant(e, op.objet) ? { t: "retire", objet: op.objet } : { t: "rien" } };
}

/** Applique une suite d'opérations (ordre indifférent pour l'état final). */
export function appliquerTout(etat: EtatDirect, ops: readonly Operation[]): { etat: EtatDirect; effets: Effet[] } {
  let e = etat;
  const effets: Effet[] = [];
  for (const op of ops) {
    const r = appliquer(e, op);
    e = r.etat;
    if (r.effet.t !== "rien") effets.push(r.effet);
  }
  return { etat: e, effets };
}

/** Fusion de deux ÉTATS (chacun issu de ses opérations) : commutative, associative, idempotente. */
export function fusionnerEtats(a: EtatDirect, b: EtatDirect): EtatDirect {
  const e = cloner(a);
  for (const [o, r] of Object.entries(b.registres)) for (const [k, x] of Object.entries(r)) ecrire(e, o, k, x.v, x.h, x.auteur);
  for (const [o, v] of Object.entries(b.vie)) {
    const c = (e.vie[o] ??= { ajout: null, retrait: null });
    c.ajout = plusRecente(c.ajout, v.ajout);
    const retrait = plusRecente(c.retrait, v.retrait);
    if (retrait && retrait !== c.retrait) c.retraitPar = v.retraitPar;
    c.retrait = retrait;
  }
  e.max = plusRecente(e.max, b.max);
  return e;
}

/** Fusion de deux SUITES d'opérations : union sans doublon (par id), triée par horloge. Déterministe. */
export function fusionnerSuites(a: readonly Operation[], b: readonly Operation[]): Operation[] {
  const parId = new Map<string, Operation>();
  for (const op of [...a, ...b]) if (!parId.has(op.id)) parId.set(op.id, op);
  return [...parId.values()].sort((x, y) => comparerHorloges(x.h, y.h) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

export interface Conflit {
  objet: Objet;
  champ: string;
  /** Qui a modifié l'objet après (ou en même temps que) son retrait. */
  auteur?: string;
  retirePar?: string;
}
/** Modifications gardées mais invisibles parce que l'objet a été retiré (règle 2). */
export function conflits(e: EtatDirect): Conflit[] {
  const out: Conflit[] = [];
  for (const [o, v] of Object.entries(e.vie)) {
    if (estVivant(e, o) || !v.retrait) continue;
    for (const [k, r] of Object.entries(e.registres[o] ?? {})) {
      if (comparerHorloges(r.h, v.retrait) > 0 && (!v.ajout || comparerHorloges(r.h, v.ajout) !== 0)) out.push({ objet: o, champ: k, auteur: r.auteur, retirePar: v.retraitPar });
    }
  }
  return out.sort((a, b) => (a.objet + a.champ < b.objet + b.champ ? -1 : 1));
}

// ── Validation (opérations reçues du réseau) ────────────────────────────────────────────────────
const RE_OBJET = /^(piece|(mur|el|ctl):[\w-]{1,64})$/;
const RE_CHAMP = /^[a-zA-Z][a-zA-Z0-9]{0,39}$/;
const RE_ID = /^[\w-]{8,64}$/;
const RE_APP = /^[\w-]{1,40}$/;
/** Taille maximale d'une valeur sérialisée (un élément complet tient en 2 Ko). */
export const TAILLE_MAX_VALEUR = 16_000;
const CHAMPS_INTERDITS = new Set(["__proto__", "constructor", "prototype"]);

/** Opération bien formée, ou null. `maintenant` borne l'horloge (pas plus d'un jour d'avance). */
export function validerOperation(x: unknown, maintenant: number): Operation | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const h = o.h as Record<string, unknown> | undefined;
  if (typeof o.id !== "string" || !RE_ID.test(o.id)) return null;
  if (!h || typeof h !== "object" || typeof h.t !== "number" || typeof h.n !== "number" || typeof h.app !== "string") return null;
  if (!Number.isInteger(h.t) || h.t <= 0 || h.t > maintenant + 86_400_000 || !Number.isInteger(h.n) || h.n < 0 || h.n > 1e6 || !RE_APP.test(h.app)) return null;
  if (typeof o.objet !== "string" || !RE_OBJET.test(o.objet)) return null;
  const hor: Horloge = { t: h.t, n: h.n, app: h.app };
  const auteur = typeof o.auteur === "string" ? o.auteur.slice(0, 60) : undefined;
  const taille = (v: unknown) => { try { return JSON.stringify(v ?? null).length; } catch { return Infinity; } };
  if (o.type === "champ") {
    if (typeof o.champ !== "string" || !RE_CHAMP.test(o.champ) || CHAMPS_INTERDITS.has(o.champ)) return null;
    if (taille(o.valeur) > TAILLE_MAX_VALEUR) return null;
    return { id: o.id, h: hor, ...(auteur ? { auteur } : {}), type: "champ", objet: o.objet, champ: o.champ, valeur: o.valeur ?? null };
  }
  if (o.type === "ajout") {
    if (o.objet === "piece" || !o.valeur || typeof o.valeur !== "object" || Array.isArray(o.valeur)) return null;
    if (taille(o.valeur) > TAILLE_MAX_VALEUR) return null;
    if (Object.keys(o.valeur).some((k) => !RE_CHAMP.test(k) || CHAMPS_INTERDITS.has(k))) return null;
    return { id: o.id, h: hor, ...(auteur ? { auteur } : {}), type: "ajout", objet: o.objet, valeur: o.valeur as Record<string, unknown> };
  }
  if (o.type === "retrait") {
    if (o.objet === "piece") return null;
    return { id: o.id, h: hor, ...(auteur ? { auteur } : {}), type: "retrait", objet: o.objet };
  }
  return null;
}
