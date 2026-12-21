/**
 * Ruban numérique Bluetooth en MODE CLAVIER (REEKON T1R et semblables) — module PUR (client et serveur).
 *
 * Le ruban se présente comme un clavier : à chaque pression de son bouton, il TAPE la mesure affichée
 * à son écran, puis une touche de fin (Entrée, Tab, espace, point-virgule, virgule ou rien). Le format
 * exact n'est pas documenté par le fabricant : ce lecteur accepte donc tout ce qu'un tel appareil peut
 * raisonnablement envoyer, et répare les caractères altérés par un clavier d'appareil réglé en français.
 */

import { lireMesure, type MesureLue, type UniteSaisie } from "./mesure-libre";

/** Unité d'un nombre reçu SANS symbole (doit suivre le réglage du ruban). */
export type UniteNue = "po" | "pi" | "mm" | "cm" | "m";
export const UNITES_NUES: { v: UniteNue; libelle: string }[] = [
  { v: "po", libelle: "pouces" }, { v: "pi", libelle: "pieds décimaux" }, { v: "mm", libelle: "millimètres" }, { v: "cm", libelle: "centimètres" }, { v: "m", libelle: "mètres" },
];

/** D'où vient une mesure. LASER est réservé à la connexion Bluetooth directe (le mode clavier ne le dit pas). */
export type SourceMesurePrise = "RUBAN" | "LASER" | "DOIGT";

/** Rangée des chiffres d'un clavier AZERTY tapée sans la touche majuscule. */
const AZERTY: Record<string, string> = { "&": "1", "é": "2", '"': "3", "'": "4", "(": "5", "-": "6", "è": "7", "_": "8", "ç": "9", "à": "0" };
/** Clavier français du Canada : les touches « / », « ' » et « " » du clavier américain y donnent é, è et È. */
const FR_CA: Record<string, string> = { "é": "/", "É": "/", "è": "'", "È": '"', "à": "\\", "ù": "'" };

/** Remet en clair un texte tapé par un ruban réglé « US » sur un appareil réglé en français. */
export function reparerDisposition(brut: string): string {
  if (!/\d/.test(brut) && /[&é"'(\-è_çà]/.test(brut)) {
    // Aucun chiffre du tout : rangée AZERTY. Le point y est « ; » sans majuscule, la virgule « m ».
    return [...brut].map((c) => AZERTY[c] ?? (c === ";" ? "." : c)).join("");
  }
  return [...brut].map((c) => FR_CA[c] ?? c).join("");
}

/** Nettoie ce que le ruban a tapé : fins de ligne, séparateurs de fin, guillemets typographiques, unités anglaises. */
export function normaliserRuban(brut: string): string {
  let t = reparerDisposition(brut)
    .replace(/[\r\n\t]/g, " ")
    .replace(/[’′‘`´]/g, "'")
    .replace(/[″“”]|''/g, '"')
    .trim()
    .replace(/[;,]+$/, "")
    .trim()
    .toLowerCase();
  t = t
    .replace(/\s*\b(inches|inch|in)\b\.?/g, '"')
    .replace(/\s*\b(feet|foot|ft)\b\.?/g, "'")
    .replace(/'\s*-\s*/g, "' ") // « 4'-0 3/16" » : le tiret après les pieds n'est qu'un séparateur
    .replace(/\s+/g, " ")
    .trim();
  return t;
}

export interface LectureRuban extends MesureLue {
  /** Le texte une fois nettoyé (ce qui a vraiment été lu). */
  texte: string;
  /** Vrai = aucun symbole d'unité reçu : l'unité vient du réglage « nombre sans unité ». */
  uniteSupposee: boolean;
}

/** Texte tapé par le ruban → mesure en mm entiers, ou null si illisible. */
export function lireRuban(brut: string, uniteNue: UniteNue = "po"): LectureRuban | null {
  const texte = normaliserRuban(brut);
  if (!texte) return null;
  const nu = /^\d+(?:[.,]\d+)?$/.test(texte);
  if (nu && uniteNue !== "po") {
    const v = Number(texte.replace(",", "."));
    if (uniteNue === "pi") {
      const mm = Math.round(v * 304.8);
      return mm > 0 && mm <= 100_000 ? { mm, unite: "pi-po", texte, uniteSupposee: true } : null;
    }
    const l = lireMesure(`${texte} ${uniteNue}`);
    return l && { ...l, texte, uniteSupposee: true };
  }
  const l = lireMesure(texte);
  // Un nombre seul, ou une fraction seule (« 12 3/16 »), est lu en pouces par convention.
  return l && { ...l, texte, uniteSupposee: nu || /^[\d\s./-]+$/.test(texte) };
}

// ── Frappes ─────────────────────────────────────────────────────────────────────────────────────

/** Touches de fin possibles du ruban (réglage « KBD ENDING »). L'espace n'en est pas une : il sépare les fractions. */
const FINS = new Set(["Enter", "Tab", ";"]);
/** Sous ce délai moyen entre deux touches, ce n'est pas un doigt : c'est l'appareil. */
export const DELAI_APPAREIL_MS = 45;

export interface FrappeFinie {
  brut: string;
  /** Vrai = tapé à la vitesse d'un appareil (pas d'un humain). */
  appareil: boolean;
}

/**
 * Tampon des touches reçues. `pousser` renvoie la frappe complète quand une touche de fin arrive,
 * `vider` quand le silence dure (réglage de fin « aucune »).
 */
export class TamponRuban {
  private texte = "";
  private instants: number[] = [];

  get enCours(): string { return this.texte; }

  pousser(touche: string, t: number): FrappeFinie | "garde" | "ignore" {
    if (FINS.has(touche)) return this.texte.trim() ? this.vider() ?? "ignore" : "ignore";
    if (touche === "Backspace") { this.texte = this.texte.slice(0, -1); return "garde"; }
    if (touche === "Escape") { this.effacer(); return "garde"; }
    if (touche.length !== 1) return "ignore";
    // Une longue pause = une nouvelle mesure : ce qui traînait n'était pas fini, on repart à neuf.
    if (this.instants.length && t - this.instants[this.instants.length - 1] > 4000) this.effacer();
    this.texte = (this.texte + touche).slice(0, 40);
    this.instants.push(t);
    return "garde";
  }

  /** Vrai = ce qui est dans le tampon a été tapé à la vitesse d'un appareil. */
  get appareil(): boolean {
    const n = this.instants.length;
    return n >= 2 && (this.instants[n - 1] - this.instants[0]) / (n - 1) <= DELAI_APPAREIL_MS;
  }

  vider(): FrappeFinie | null {
    const brut = this.texte.trim();
    const appareil = this.appareil;
    this.effacer();
    return brut ? { brut, appareil } : null;
  }

  effacer() { this.texte = ""; this.instants = []; }
}

// ── Relevé guidé ────────────────────────────────────────────────────────────────────────────────

/** Écart sous lequel deux prises de la même cote sont la même mesure (précision ruban + laser). */
export const ECART_MEME_MESURE_MM = 3;

export type Remesure =
  | { cas: "premiere"; mm: number }
  | { cas: "concorde"; mm: number; ecartMm: number }
  | { cas: "differe"; mm: number; ecartMm: number };

/** Une cote déjà prise est reprise : concordante → moyenne des deux ; sinon la nouvelle remplace, écart signalé. */
export function comparerRemesure(ancienMm: number | null, nouveauMm: number): Remesure {
  if (ancienMm === null) return { cas: "premiere", mm: nouveauMm };
  const ecartMm = Math.abs(ancienMm - nouveauMm);
  return ecartMm <= ECART_MEME_MESURE_MM
    ? { cas: "concorde", mm: Math.round((ancienMm + nouveauMm) / 2), ecartMm }
    : { cas: "differe", mm: nouveauMm, ecartMm };
}

/** Valeur qui sent la faute (mauvaise unité, mauvais bouton) : un message, ou null si elle est plausible. */
export function valeurEtonnante(cible: "mur" | "plafond", mm: number): string | null {
  if (cible === "plafond") {
    if (mm < 1800) return "Plafond sous 6 pi : bonne cible, bonne unité ?";
    if (mm > 6100) return "Plafond de plus de 20 pi : bonne unité ?";
    return null;
  }
  if (mm < 50) return "Mur de moins de 2 po : bonne unité ?";
  if (mm > 18_300) return "Mur de plus de 60 pi : bonne unité ?";
  return null;
}

export interface CibleRuban { cle: string; mesuree: boolean }

/**
 * Prochaine cible du relevé après `courante` : la première NON mesurée en avançant (en boucle) ;
 * null quand tout est mesuré. `courante` absente = on part du début.
 */
export function cibleSuivante(cibles: CibleRuban[], courante: string | null): string | null {
  if (!cibles.length) return null;
  const depart = courante ? cibles.findIndex((c) => c.cle === courante) : -1;
  for (let k = 1; k <= cibles.length; k++) {
    const c = cibles[(depart + k + cibles.length) % cibles.length];
    if (!c.mesuree && c.cle !== courante) return c.cle;
  }
  return null;
}

/** Cible voisine (flèches Précédent / Suivant), mesurée ou non, en boucle. */
export function cibleVoisine(cibles: CibleRuban[], courante: string | null, pas: 1 | -1): string | null {
  if (!cibles.length) return null;
  const i = courante ? cibles.findIndex((c) => c.cle === courante) : -1;
  if (i < 0) return cibles[pas === 1 ? 0 : cibles.length - 1].cle;
  return cibles[(i + pas + cibles.length) % cibles.length].cle;
}

export const UNITE_AFFICHAGE: Record<UniteNue, UniteSaisie> = { po: "po", pi: "pi-po", mm: "cm", cm: "cm", m: "m" };
