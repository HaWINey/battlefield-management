/**
 * File d'attente GÉNÉRIQUE des envois faits sans réseau : relevé (fiche, mesures, photos, notes dictées) et terrain
 * (lot 5 : pointages, rapports, imprévus… — voir lib/hors-ligne/terrain.ts).
 * Logique PURE : ni React, ni IndexedDB, ni réseau. Le stockage est donné par un « dépôt » (idb.ts côté navigateur,
 * une simple variable dans les tests) ; l'envoi par une fonction `executer`.
 *
 * Garanties (testées dans file.test.ts) :
 * - ORDRE : les éléments partent dans l'ordre où ils ont été ajoutés (un élément remplacé garde sa place) ;
 * - DÉDOUBLONNAGE par clé : ajouter une clé déjà en file REMPLACE sa charge (ex. « fiche:<id> » = le dernier
 *   instantané de la fiche seulement) ; un envoi en cours d'une ancienne version ne retire PAS la nouvelle (jeton) ;
 * - RÉESSAIS avec recul croissant (2 s, 5 s, 15 s, 30 s, 1 min, 2 min, puis 5 min) ; « hors ligne » et « attendre »
 *   (condition pas encore remplie, ex. mur pas encore enregistré) ne comptent pas comme un échec ;
 * - PLAFOND : file pleine = ajout REFUSÉ et signalé (jamais une perte silencieuse d'un élément déjà en file) ;
 * - ABANDON signalé : refus définitif du serveur, ou trop d'échecs → liste `abandonnes`, gardée pour l'affichage.
 */

export interface ElementFile<T> {
  cle: string;
  /** « fiche », « mesure », « photo », « note »… (pour le décompte affiché). */
  genre: string;
  charge: T;
  /** Change à chaque remplacement : protège la version la plus récente contre un « réussi » d'une version plus ancienne. */
  jeton: number;
  ajouteLe: number;
  essais: number;
  prochainEssai: number;
  derniereErreur?: string;
}

export interface FileAttente<T> {
  elements: ElementFile<T>[];
  abandonnes: ElementFile<T>[];
  /** Compteur des jetons. */
  jeton: number;
}

export interface OptionsFile {
  plafond: number;
  maxEssais: number;
  /** Nombre maximal d'abandons gardés pour l'affichage. */
  maxAbandonnes: number;
}
export const OPTIONS_FILE: OptionsFile = { plafond: 500, maxEssais: 20, maxAbandonnes: 50 };
export const RECULS_MS = [2_000, 5_000, 15_000, 30_000, 60_000, 120_000, 300_000];
export const recul = (essais: number) => RECULS_MS[Math.min(Math.max(essais, 1), RECULS_MS.length) - 1];

export const fileVide = <T>(): FileAttente<T> => ({ elements: [], abandonnes: [], jeton: 0 });

export type ResultatAjout = "ajoute" | "remplace" | "pleine";

export function ajouter<T>(f: FileAttente<T>, x: { cle: string; genre: string; charge: T }, maintenant: number, o: OptionsFile = OPTIONS_FILE): { file: FileAttente<T>; resultat: ResultatAjout } {
  const jeton = f.jeton + 1;
  const i = f.elements.findIndex((e) => e.cle === x.cle);
  if (i >= 0) {
    const elements = f.elements.slice();
    elements[i] = { ...elements[i], genre: x.genre, charge: x.charge, jeton, essais: 0, prochainEssai: maintenant, derniereErreur: undefined };
    return { file: { ...f, elements, jeton }, resultat: "remplace" };
  }
  if (f.elements.length >= o.plafond) return { file: f, resultat: "pleine" };
  // Une clé abandonnée qu'on renvoie repart à neuf (nouvel essai volontaire).
  const abandonnes = f.abandonnes.filter((e) => e.cle !== x.cle);
  return {
    file: { elements: [...f.elements, { cle: x.cle, genre: x.genre, charge: x.charge, jeton, ajouteLe: maintenant, essais: 0, prochainEssai: maintenant }], abandonnes, jeton },
    resultat: "ajoute",
  };
}

/** Éléments prêts à partir maintenant, dans l'ordre. */
export function prets<T>(f: FileAttente<T>, maintenant: number): ElementFile<T>[] {
  return f.elements.filter((e) => e.prochainEssai <= maintenant);
}

/** Envoi réussi : retiré, SAUF si une version plus récente l'a remplacé entre-temps (jeton différent). */
export function reussi<T>(f: FileAttente<T>, cle: string, jeton: number): FileAttente<T> {
  return { ...f, elements: f.elements.filter((e) => !(e.cle === cle && e.jeton === jeton)) };
}

/** Pas d'échec compté : on réessaiera plus tard (hors ligne, condition pas remplie). */
export function reporter<T>(f: FileAttente<T>, cle: string, jeton: number, maintenant: number, delaiMs: number): FileAttente<T> {
  return { ...f, elements: f.elements.map((e) => (e.cle === cle && e.jeton === jeton ? { ...e, prochainEssai: maintenant + delaiMs } : e)) };
}

export function echec<T>(f: FileAttente<T>, cle: string, jeton: number, erreur: string, maintenant: number, definitif = false, o: OptionsFile = OPTIONS_FILE): FileAttente<T> {
  const e = f.elements.find((x) => x.cle === cle && x.jeton === jeton);
  if (!e) return f;
  const essais = e.essais + 1;
  const maj: ElementFile<T> = { ...e, essais, derniereErreur: erreur.slice(0, 300), prochainEssai: maintenant + recul(essais) };
  if (definitif || essais >= o.maxEssais) {
    return { ...f, elements: f.elements.filter((x) => x !== e), abandonnes: [...f.abandonnes, maj].slice(-o.maxAbandonnes) };
  }
  return { ...f, elements: f.elements.map((x) => (x === e ? maj : x)) };
}

/** L'utilisateur a pris connaissance d'un abandon (ou le renvoie par `ajouter`). */
export function oublierAbandon<T>(f: FileAttente<T>, cle: string): FileAttente<T> {
  return { ...f, abandonnes: f.abandonnes.filter((e) => e.cle !== cle) };
}

/** Transforme la charge d'éléments en file (ex. un mur renommé par le serveur : les photos en attente suivent). */
export function transformer<T>(f: FileAttente<T>, fn: (e: ElementFile<T>) => T | null): FileAttente<T> {
  return {
    ...f,
    elements: f.elements.map((e) => {
      const c = fn(e);
      return c === null || c === e.charge ? e : { ...e, charge: c };
    }),
  };
}

export interface Resume {
  total: number;
  parGenre: Record<string, number>;
  abandonnes: number;
  /** Prochain essai (ms) parmi les éléments en recul ; null = rien en attente. */
  prochainEssai: number | null;
}
export function resume<T>(f: FileAttente<T>): Resume {
  const parGenre: Record<string, number> = {};
  for (const e of f.elements) parGenre[e.genre] = (parGenre[e.genre] ?? 0) + 1;
  return {
    total: f.elements.length,
    parGenre,
    abandonnes: f.abandonnes.length,
    prochainEssai: f.elements.length ? Math.min(...f.elements.map((e) => e.prochainEssai)) : null,
  };
}

const GENRES_LIBELLES: Record<string, [string, string]> = {
  fiche: ["enregistrement de la fiche", "enregistrements de la fiche"],
  mesure: ["mesure", "mesures"],
  photo: ["photo", "photos"],
  note: ["note", "notes"],
  // Terrain (lot 5) : APRÈS ceux du relevé, dont la phrase ne change pas.
  pointage: ["pointage", "pointages"],
  rapport: ["rapport", "rapports"],
  imprevu: ["imprévu", "imprévus"],
  deficience: ["déficience", "déficiences"],
  inspection: ["inspection", "inspections"],
  billet: ["billet", "billets"],
};
/** Ordre d'affichage des genres connus (relevé d'abord, puis terrain). */
const ORDRE_GENRES = ["mesure", "photo", "note", "fiche", "pointage", "rapport", "imprevu", "deficience", "inspection", "billet"];
/** « 4 mesures et 2 photos » (genres connus d'abord, dans cet ordre). */
export function phraseAttente(parGenre: Record<string, number>): string {
  const ordre = [...ORDRE_GENRES, ...Object.keys(parGenre).filter((g) => !(g in GENRES_LIBELLES)).sort()];
  const morceaux = ordre.filter((g) => (parGenre[g] ?? 0) > 0).map((g) => {
    const n = parGenre[g];
    const [un, plusieurs] = GENRES_LIBELLES[g] ?? ["envoi", "envois"];
    return g === "fiche" ? "la fiche à enregistrer" : `${n} ${n > 1 ? plusieurs : un}`;
  });
  if (!morceaux.length) return "";
  return morceaux.length === 1 ? morceaux[0] : `${morceaux.slice(0, -1).join(", ")} et ${morceaux[morceaux.length - 1]}`;
}

// ── Vidage (ordre, réessais) avec stockage et envoi injectés ────────────────────────────────────

/** Ce que l'envoi d'un élément a donné. */
export type ResultatEnvoi = "ok" | "hors_ligne" | "attendre" | { erreur: string; definitif?: boolean };

/** Stockage de la file. `maj` doit être SÉRIALISÉ (un seul à la fois) : idb.ts le garantit. */
export interface Depot<T> {
  maj(fn: (f: FileAttente<T>) => FileAttente<T>): Promise<FileAttente<T>>;
}

export interface RapportVidage { envoyes: number; reportes: number; echecs: number; abandons: string[]; horsLigne: boolean }

/** Délai avant de reprendre un élément « attendre » (condition pas remplie). */
export const DELAI_ATTENDRE_MS = 5_000;

/**
 * Envoie les éléments prêts, UN À LA FOIS et dans l'ordre. S'arrête au premier « hors ligne » (inutile d'essayer
 * les suivants). Un élément remplacé pendant son envoi garde sa nouvelle version (jeton).
 * `garde` : élément qu'on ne doit pas encore envoyer (ex. photo d'un mur pas encore enregistré) → sauté sans échec.
 */
export async function vider<T>(depot: Depot<T>, executer: (e: ElementFile<T>) => Promise<ResultatEnvoi>, maintenant: () => number, o: OptionsFile = OPTIONS_FILE): Promise<RapportVidage> {
  const rapport: RapportVidage = { envoyes: 0, reportes: 0, echecs: 0, abandons: [], horsLigne: false };
  const essayes = new Set<string>();
  for (;;) {
    const f = await depot.maj((x) => x);
    const e = prets(f, maintenant()).find((x) => !essayes.has(`${x.cle}#${x.jeton}`));
    if (!e) break;
    essayes.add(`${e.cle}#${e.jeton}`);
    let r: ResultatEnvoi;
    try {
      r = await executer(e);
    } catch {
      r = "hors_ligne";
    }
    if (r === "ok") {
      await depot.maj((x) => reussi(x, e.cle, e.jeton));
      rapport.envoyes += 1;
    } else if (r === "hors_ligne") {
      await depot.maj((x) => reporter(x, e.cle, e.jeton, maintenant(), RECULS_MS[0]));
      rapport.horsLigne = true;
      break;
    } else if (r === "attendre") {
      await depot.maj((x) => reporter(x, e.cle, e.jeton, maintenant(), DELAI_ATTENDRE_MS));
      rapport.reportes += 1;
    } else {
      const apres = await depot.maj((x) => echec(x, e.cle, e.jeton, r.erreur, maintenant(), r.definitif, o));
      rapport.echecs += 1;
      if (apres.abandonnes.some((a) => a.cle === e.cle && a.jeton === e.jeton)) rapport.abandons.push(e.cle);
    }
  }
  return rapport;
}
