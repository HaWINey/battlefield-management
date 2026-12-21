/**
 * Commandes À LA VOIX du relevé (plan § 5 : « fenêtre », « prise », « mur suivant », « annule », note dictée).
 * Texte transcrit par Whisper (poste local) → commande. Module PUR : ni React, ni Prisma, ni réseau.
 *
 * Règles :
 * - tolérance aux fautes de transcription (accents manquants, « mur suivent », « fenetres ») par distance
 *   d'édition sur un vocabulaire FERMÉ ;
 * - aucune commande qui défait quelque chose (annuler, refaire) sans le MOT EXACT (accents mis à part) :
 *   « annule », « annuler », « refais »… ; un mot approchant donne `inconnu` ;
 * - une mesure dictée est rendue en millimètres ENTIERS (lib/fiches/voix/nombres.ts) ;
 * - « note : … » garde le texte TEL QUE DICTÉ (accents compris).
 */
import { jetons, lireEntier, lireMesure, normaliser, type UniteDictee } from "./nombres";

/** Genres d'éléments qu'on pose à la voix (sous-ensemble de TypeElementPiece, lib/fiches/types.ts). */
export type GenreVoix =
  | "FENETRE" | "PORTE" | "OUVERTURE" | "PRISE" | "PRISE_240" | "INTERRUPTEUR" | "DRAIN" | "PLOMBERIE" | "GAZ"
  | "VENTILATION" | "RADIATEUR" | "COLONNE" | "POUTRE";

export type CibleVoix =
  | { genre: "mur"; numero: number }
  | { genre: "plafond" }
  | { genre: "plafondBas" }
  | { genre: "plancher" }
  | { genre: "diagonale"; numero: number | null }
  | { genre: "hauteurMur"; numero: number }
  | { genre: "epaisseurMur"; numero: number };

export type CommandeVoix =
  | { type: "suivant" }
  | { type: "precedent" }
  | { type: "annuler" }
  | { type: "refaire" }
  | { type: "cible"; cible: CibleVoix }
  | { type: "element"; genre: GenreVoix; murNumero: number | null }
  | { type: "mesure"; mm: number; unite: UniteDictee | null }
  | { type: "note"; texte: string }
  | { type: "inconnu"; texte: string };

/** Distance d'édition (Levenshtein) — petits mots seulement. */
export function distance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prec = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cour = [i];
    for (let j = 1; j <= n; j++) cour[j] = Math.min(prec[j] + 1, cour[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prec = cour;
  }
  return prec[n];
}

/** Écart toléré selon la longueur du mot attendu : exact sous 4 lettres, 1 faute jusqu'à 6, 2 au-delà. */
const tolerance = (mot: string) => (mot.length < 4 ? 0 : mot.length <= 6 ? 1 : 2);
export function proche(dit: string | undefined, attendus: readonly string[]): boolean {
  if (!dit) return false;
  return attendus.some((a) => distance(dit, a) <= tolerance(a));
}

/** Mots de remplissage retirés devant et entre les mots de commande (jamais dans une mesure). */
const REMPLISSAGE = new Set(["euh", "heu", "hum", "ok", "okay", "alors", "bon", "la", "le", "les", "du", "de", "des", "au", "aux", "numero", "no", "nu", "sur", "pour", "une", "a", "va", "on", "ca", "c", "est", "l", "d", "ajoute", "ajouter", "pose", "poser", "met", "mets", "mettre", "place", "placer"]);

const MOTS_ANNULER = new Set(["annule", "annuler", "annulez", "annulle", "defais", "defaire"]);
const MOTS_REFAIRE = new Set(["refais", "refaire", "refaites", "retablis", "retablir"]);
const MOTS_SUIVANT = ["suivant", "suivante", "prochain", "prochaine", "next", "avance", "avancer"];
const MOTS_PRECEDENT = ["precedent", "precedente", "recule", "reculer", "retour", "arriere"];

/** Vocabulaire des éléments : chaque mot (normalisé) → genre. Les plus longs d'abord. */
const ELEMENTS: { mots: string[]; genre: GenreVoix }[] = [
  { mots: ["fenetre", "fenetres", "vitre"], genre: "FENETRE" },
  { mots: ["porte", "portes"], genre: "PORTE" },
  { mots: ["ouverture", "arche", "passage"], genre: "OUVERTURE" },
  { mots: ["prise", "prises", "plug", "outlet"], genre: "PRISE" },
  { mots: ["interrupteur", "switch", "commutateur"], genre: "INTERRUPTEUR" },
  { mots: ["drain", "drains", "renvoi"], genre: "DRAIN" },
  { mots: ["eau", "entree", "alimentation", "plomberie", "robinet"], genre: "PLOMBERIE" },
  { mots: ["gaz"], genre: "GAZ" },
  { mots: ["ventilation", "ventilateur", "echangeur", "sortie"], genre: "VENTILATION" },
  { mots: ["calorifere", "radiateur", "plinthe"], genre: "RADIATEUR" },
  { mots: ["colonne", "poteau"], genre: "COLONNE" },
  { mots: ["poutre"], genre: "POUTRE" },
];
/** « eau » et « gaz » : trop courts pour une tolérance, comparés exactement (tolerance() = 0 sous 4 lettres). */

function sansRemplissage(t: string[]): string[] {
  return t.filter((m) => !REMPLISSAGE.has(m));
}

/** Numéro dit après un mot : « trois », « 3 », « numéro 3 ». */
function numeroApres(t: string[], i: number): { n: number; fin: number } | null {
  let k = i;
  while (k < t.length && (t[k] === "numero" || t[k] === "no" || t[k] === "nu" || t[k] === "le")) k += 1;
  const e = lireEntier(t, k);
  return e && e.valeur >= 1 && e.valeur <= 99 ? { n: e.valeur, fin: e.fin } : null;
}

/** Note dictée : « note : … », « note … », « noter … », « nota … ». Texte d'origine gardé (accents compris). */
function lireNote(texte: string): string | null {
  const m = /^\s*(?:(?:euh|ok|bon|alors)[\s,]+)?(?:notes?|noter|nota|note-?moi)\b\s*[:,.\-–—]?\s*([\s\S]*)$/i.exec(texte);
  if (!m) return null;
  const reste = m[1].trim().replace(/[.!?…]+$/, "").trim();
  return reste ? reste.slice(0, 500) : null;
}

export interface OptionsVoix {
  /** Unité d'un nombre dicté sans unité (défaut : pouces, comme le ruban). */
  uniteNue?: UniteDictee;
}

/** Texte transcrit → UNE commande. */
export function interpreter(texte: string, options: OptionsVoix = {}): CommandeVoix {
  const brut = (texte ?? "").trim().slice(0, 500);
  if (!brut) return { type: "inconnu", texte: "" };

  const note = lireNote(brut);
  if (note !== null) return { type: "note", texte: note };

  const tout = jetons(brut);
  const t = sansRemplissage(tout);
  if (!t.length) return { type: "inconnu", texte: brut };

  // Commandes qui défont : mot EXACT, et rien d'autre de significatif dans la phrase.
  if (t.length <= 2 && MOTS_ANNULER.has(t[0]) && (t.length === 1 || t[1] === "ca" || t[1] === "ça" || t[1] === "tout" || t[1] === "derniere" || t[1] === "dernier")) return { type: "annuler" };
  if (t.length <= 2 && MOTS_REFAIRE.has(t[0]) && (t.length === 1 || t[1] === "ca")) return { type: "refaire" };

  // Navigation : « suivant », « mur suivant », « mur suivent », « précédent ».
  const nav = t[0] === "mur" || t[0] === "cible" || t[0] === "mesure" ? t.slice(1) : t;
  if (nav.length === 1 && proche(nav[0], MOTS_SUIVANT)) return { type: "suivant" };
  if (nav.length === 1 && proche(nav[0], MOTS_PRECEDENT)) return { type: "precedent" };

  // Élément à poser : « fenêtre », « prise deux quarante », « prise 240 », « entrée d'eau », « porte mur trois ».
  const el = ELEMENTS.find((e) => proche(t[0], e.mots));
  if (el) {
    let genre = el.genre;
    let k = 1;
    if (genre === "PRISE") {
      // « prise deux quarante », « prise 240 », « prise 220 », « prise de 240 volts ».
      const a = lireEntier(t, k);
      if (a) {
        const b = a.valeur < 10 ? lireEntier(t, a.fin) : null;
        const v = b && b.valeur < 100 ? a.valeur * 100 + b.valeur : a.valeur;
        if (v === 240 || v === 220 || v === 230 || v === 250) { genre = "PRISE_240"; k = b && b.valeur < 100 ? b.fin : a.fin; }
      }
      if (t[k] === "volts" || t[k] === "volt" || t[k] === "v") k += 1;
    }
    let murNumero: number | null = null;
    if (t[k] === "mur") murNumero = numeroApres(t, k + 1)?.n ?? null;
    return { type: "element", genre, murNumero };
  }

  // Cible : « mur trois », « hauteur du mur 2 », « épaisseur mur 4 », « plafond », « plafond bas », « diagonale 2 », « plancher ».
  if (proche(t[0], ["hauteur"]) && t[1] === "mur") { const n = numeroApres(t, 2); if (n) return { type: "cible", cible: { genre: "hauteurMur", numero: n.n } }; }
  if (proche(t[0], ["epaisseur"]) && t[1] === "mur") { const n = numeroApres(t, 2); if (n) return { type: "cible", cible: { genre: "epaisseurMur", numero: n.n } }; }
  if (t[0] === "mur" || t[0] === "murs" || t[0] === "mure") {
    const n = numeroApres(t, 1);
    if (n && n.fin === t.length) return { type: "cible", cible: { genre: "mur", numero: n.n } };
  }
  if (proche(t[0], ["plafond"])) {
    if (t.length === 1) return { type: "cible", cible: { genre: "plafond" } };
    if (t.some((m, i) => i > 0 && proche(m, ["bas", "basse"]))) return { type: "cible", cible: { genre: "plafondBas" } };
    if (t.length === 2 && proche(t[1], ["haut", "haute", "hauteur"])) return { type: "cible", cible: { genre: "plafond" } };
  }
  if (proche(t[0], ["plancher", "sol"]) && t.length <= 3) return { type: "cible", cible: { genre: "plancher" } };
  if (proche(t[0], ["diagonale", "diagonales", "diago"])) {
    const n = numeroApres(t, 1);
    return { type: "cible", cible: { genre: "diagonale", numero: n?.n ?? null } };
  }

  // Mesure dictée : on lit sur les jetons COMPLETS (les « et », « de » comptent dans « 42 et 3/8 »).
  const debut = tout.findIndex((m, i) => /^\d/.test(m) || lireEntier(tout, i) !== null || m === "demi" || m === "quart");
  if (debut >= 0) {
    const avant = tout.slice(0, debut).filter((m) => !REMPLISSAGE.has(m) && m !== "mesure" && m !== "fait" && m !== "ca" && m !== "egal");
    const m = lireMesure(tout, debut, options.uniteNue ?? "po");
    if (m && avant.length === 0) {
      const reste = tout.slice(m.fin).filter((x) => !REMPLISSAGE.has(x) && x !== "exactement" && x !== "environ" && x !== "pile");
      if (reste.length === 0) return { type: "mesure", mm: m.mm, unite: m.unite };
    }
  }
  return { type: "inconnu", texte: brut };
}

/** Phrase courte pour l'écran : ce que la commande va faire. */
export function libelleCommande(c: CommandeVoix): string {
  switch (c.type) {
    case "suivant": return "Cible suivante";
    case "precedent": return "Cible précédente";
    case "annuler": return "Annuler";
    case "refaire": return "Refaire";
    case "note": return `Note : ${c.texte}`;
    case "mesure": return `Mesure : ${c.mm} mm`;
    case "element": return `${LIBELLE_GENRE_VOIX[c.genre]}${c.murNumero ? ` sur le mur ${c.murNumero}` : ""}`;
    case "cible": {
      const x = c.cible;
      return x.genre === "mur" ? `Mur ${x.numero}` : x.genre === "plafond" ? "Plafond" : x.genre === "plafondBas" ? "Plafond, hauteur la plus basse"
        : x.genre === "plancher" ? "Plancher hors niveau" : x.genre === "diagonale" ? `Diagonale${x.numero ? ` ${x.numero}` : ""}`
        : x.genre === "hauteurMur" ? `Hauteur du mur ${x.numero}` : `Épaisseur du mur ${x.numero}`;
    }
    default: return c.texte ? `Pas compris : « ${c.texte} »` : "Rien entendu";
  }
}

export const LIBELLE_GENRE_VOIX: Record<GenreVoix, string> = {
  FENETRE: "Fenêtre", PORTE: "Porte", OUVERTURE: "Ouverture libre", PRISE: "Prise", PRISE_240: "Prise 240 V",
  INTERRUPTEUR: "Interrupteur", DRAIN: "Drain", PLOMBERIE: "Alimentation d'eau", GAZ: "Gaz", VENTILATION: "Sortie de ventilation",
  RADIATEUR: "Calorifère", COLONNE: "Colonne", POUTRE: "Poutre",
};

/** Validation d'une commande reçue d'ailleurs (réponse de la route, MCP) : vraie seulement si la forme est correcte. */
export function estCommandeVoix(x: unknown): x is CommandeVoix {
  if (!x || typeof x !== "object") return false;
  const c = x as { type?: unknown };
  return typeof c.type === "string" && ["suivant", "precedent", "annuler", "refaire", "cible", "element", "mesure", "note", "inconnu"].includes(c.type);
}

export { normaliser };
