/**
 * Progression du client gardée sur le serveur (A3) : brouillon de choix, combinaisons gardées (favoris), notes pas
 * encore envoyées et galerie « Mes images », liés au LIEN (ConfigurateurPartage.brouillon). Relu à l'ouverture sur un
 * autre appareil. Ce n'est PAS un envoi : rien ne part à l'équipe (ni activité, ni tâche, ni texto).
 *
 * Fusion simple et sûre : chaque élément (le choix en cours, chaque combinaison A/B/C, chaque note, chaque image) porte
 * sa date `le` (ms) ; le plus récent gagne, élément par élément. Une suppression laisse une pierre tombale datée
 * (`supprime`), sinon l'autre appareil ferait revenir l'élément. Module PUR (page client, route publique, tests).
 */

import type { Choix } from "./scene/schema";
import { MAX_IMAGES_GALERIE, MAX_TEXTE_NOTE_CLIENT } from "./notes-client";

/** Combinaisons gardées au plus (« Option A, B, C »). */
export const MAX_FAVORIS = 3;
/** Notes gardées au plus dans le brouillon (envoyées ou non, comme la page). */
export const MAX_NOTES_BROUILLON = 60;
/** Pierres tombales gardées au plus (les plus anciennes tombent). */
export const MAX_SUPPRIMES = 200;
/** Vignette d'une combinaison (data:image/jpeg;base64,…) : caractères au plus. */
export const MAX_VIGNETTE = 90_000;
/** Taille du brouillon (JSON) au plus, en caractères. */
export const MAX_BROUILLON = 350_000;
/** Délai entre deux sauvegardes automatiques de la page (ms). */
export const DELAI_SAUVEGARDE = 5_000;

const LIBELLES = ["Option A", "Option B", "Option C"] as const;
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const ID_LIBRE = /^[A-Za-z0-9_:.-]{1,80}$/;
const LIMITE_COORD = 100_000;

export interface ChoixDate { valeur: Choix; le: number }
export interface FavoriBrouillon { libelle: string; choix?: Choix; vignette?: string; le: number; supprime?: boolean }
export interface NoteBrouillon { point?: [number, number, number]; texte?: string; zoneId?: string | null; elementId?: string | null; envoyee?: boolean; le: number; supprime?: boolean }
export interface ImageBrouillon {
  source?: "vue" | "realiste";
  envoyee?: boolean;
  le: number;
  supprime?: boolean;
  /** Serveur seulement : clé de stockage de l'image (jamais envoyée à la page). */
  cle?: string;
  /** Page seulement : l'image est sur le serveur (téléchargeable par un autre appareil). */
  enLigne?: boolean;
}

export interface BrouillonClient {
  v: 1;
  choix?: ChoixDate | null;
  /** Par libellé (« Option A ») : une case par combinaison. */
  favoris: Record<string, FavoriBrouillon>;
  /** Par identifiant de note. */
  notes: Record<string, NoteBrouillon>;
  /** Par identifiant d'image de la galerie. */
  images: Record<string, ImageBrouillon>;
}

export const brouillonVide = (): BrouillonClient => ({ v: 1, choix: null, favoris: {}, notes: {}, images: {} });

const nombre = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Date d'un élément : entière, positive, jamais dans le futur (un appareil à l'heure avancée ne gagne pas toujours). */
function date(v: unknown, maintenant: number): number | null {
  const n = nombre(v);
  if (n === null || n < 0) return null;
  return Math.min(Math.round(n), maintenant);
}

/** Le plus récent des deux ; à égalité, la suppression gagne (sûr), puis `b`. */
function plusRecent<T extends { le: number; supprime?: boolean }>(a: T | undefined, b: T | undefined): T | undefined {
  if (!a) return b;
  if (!b) return a;
  if (a.le !== b.le) return a.le > b.le ? a : b;
  if (!!a.supprime !== !!b.supprime) return a.supprime ? a : b;
  return b;
}

function fusionnerTable<T extends { le: number; supprime?: boolean }>(a: Record<string, T>, b: Record<string, T>): Record<string, T> {
  const r: Record<string, T> = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = plusRecent(a[k], b[k]);
    if (x) r[k] = x;
  }
  return r;
}

/**
 * Fusionne deux brouillons (ex. ce téléphone et la tablette) : le plus récent par élément. Pour les images, la clé de
 * stockage (serveur) et `enLigne` (page) sont gardés quel que soit le gagnant, sauf suppression.
 */
export function fusionnerBrouillons(a: BrouillonClient, b: BrouillonClient): BrouillonClient {
  const choix = plusRecent(a.choix ?? undefined, b.choix ?? undefined) ?? null;
  const images = fusionnerTable(a.images, b.images);
  for (const [id, im] of Object.entries(images)) {
    if (im.supprime) { images[id] = { le: im.le, supprime: true }; continue; }
    const cle = a.images[id]?.cle ?? b.images[id]?.cle;
    const enLigne = !!(a.images[id]?.enLigne || b.images[id]?.enLigne);
    images[id] = { ...im, ...(cle ? { cle } : {}), ...(enLigne ? { enLigne } : {}) };
    if (!cle) delete images[id].cle;
    if (!enLigne) delete images[id].enLigne;
  }
  return limiter({ v: 1, choix, favoris: fusionnerTable(a.favoris, b.favoris), notes: fusionnerTable(a.notes, b.notes), images });
}

/** Garde les limites : éléments actifs les plus récents, pierres tombales les plus récentes. */
function limiter(b: BrouillonClient): BrouillonClient {
  const garder = <T extends { le: number; supprime?: boolean }>(t: Record<string, T>, max: number): Record<string, T> => {
    const e = Object.entries(t);
    const actifs = e.filter(([, x]) => !x.supprime).sort((p, q) => q[1].le - p[1].le).slice(0, max);
    const tombes = e.filter(([, x]) => x.supprime).sort((p, q) => q[1].le - p[1].le);
    return Object.fromEntries([...actifs, ...tombes]);
  };
  const r: BrouillonClient = { v: 1, choix: b.choix ?? null, favoris: garder(b.favoris, MAX_FAVORIS), notes: garder(b.notes, MAX_NOTES_BROUILLON), images: garder(b.images, MAX_IMAGES_GALERIE) };
  // pierres tombales : MAX_SUPPRIMES au plus, toutes tables confondues
  const tombes = (["favoris", "notes", "images"] as const).flatMap((t) => Object.entries(r[t]).filter(([, x]) => x.supprime).map(([k, x]) => ({ t, k, le: x.le })));
  if (tombes.length > MAX_SUPPRIMES) {
    for (const x of tombes.sort((p, q) => q.le - p.le).slice(MAX_SUPPRIMES)) delete (r[x.t] as Record<string, unknown>)[x.k];
  }
  return r;
}

/**
 * Lit un brouillon venu de la page (ou de la base) : tout ce qui est inattendu est ignoré, jamais d'exception.
 * `verifierChoix` (serveur : verifierChoixClient de la version figée) écarte un choix qui ne colle pas à la scène.
 * Les clés de stockage ne sont lues que si `garderCles` (lecture de la base) : la page ne peut pas en poser.
 */
export function lireBrouillon(brut: unknown, opts: { verifierChoix?: (c: unknown) => Choix | null; maintenant?: number; garderCles?: boolean } = {}): BrouillonClient {
  const maintenant = opts.maintenant ?? Date.now();
  const verif = opts.verifierChoix ?? ((c: unknown) => (c && typeof c === "object" ? (c as Choix) : null));
  const o = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const r = brouillonVide();
  const c = o.choix as { valeur?: unknown; le?: unknown } | null | undefined;
  if (c && typeof c === "object") {
    const le = date(c.le, maintenant);
    const valeur = verif(c.valeur);
    if (le !== null && valeur) r.choix = { valeur, le };
  }
  const table = (v: unknown): [string, Record<string, unknown>][] =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.entries(v as Record<string, unknown>).slice(0, 400).filter((e): e is [string, Record<string, unknown>] => !!e[1] && typeof e[1] === "object") : [];
  for (const [k, f] of table(o.favoris)) {
    const le = date(f.le, maintenant);
    if (le === null || !(LIBELLES as readonly string[]).includes(k)) continue;
    if (f.supprime === true) { r.favoris[k] = { libelle: k, le, supprime: true }; continue; }
    const choix = verif(f.choix);
    if (!choix) continue;
    const vignette = typeof f.vignette === "string" && f.vignette.length <= MAX_VIGNETTE && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]*$/.test(f.vignette) ? f.vignette : "";
    r.favoris[k] = { libelle: k, choix, vignette, le };
  }
  for (const [k, n] of table(o.notes)) {
    const le = date(n.le, maintenant);
    if (le === null || !ID.test(k)) continue;
    if (n.supprime === true) { r.notes[k] = { le, supprime: true }; continue; }
    const texte = typeof n.texte === "string" ? n.texte.trim().slice(0, MAX_TEXTE_NOTE_CLIENT) : "";
    const p = Array.isArray(n.point) ? n.point.map(nombre) : [];
    if (!texte || p.length !== 3 || !p.every((x) => x !== null && Math.abs(x) < LIMITE_COORD)) continue;
    const id = (v: unknown) => (typeof v === "string" && ID_LIBRE.test(v) ? v : null);
    r.notes[k] = { point: p as [number, number, number], texte, zoneId: id(n.zoneId), elementId: id(n.elementId), ...(n.envoyee === true ? { envoyee: true } : {}), le };
  }
  for (const [k, im] of table(o.images)) {
    const le = date(im.le, maintenant);
    if (le === null || !ID.test(k)) continue;
    if (im.supprime === true) { r.images[k] = { le, supprime: true }; continue; }
    const cle = opts.garderCles && typeof im.cle === "string" && im.cle.length < 300 ? im.cle : undefined;
    r.images[k] = { source: im.source === "realiste" ? "realiste" : "vue", le, ...(im.envoyee === true ? { envoyee: true } : {}), ...(cle ? { cle } : {}), ...(!opts.garderCles && im.enLigne === true ? { enLigne: true } : {}) };
  }
  return limiter(r);
}

/** Version montrée à la page : sans clé de stockage, `enLigne` pour chaque image gardée sur le serveur. */
export function brouillonPublic(b: BrouillonClient): BrouillonClient {
  const images: Record<string, ImageBrouillon> = {};
  for (const [k, im] of Object.entries(b.images)) {
    const { cle, ...reste } = im;
    images[k] = { ...reste, ...(cle ? { enLigne: true } : {}) };
    if (!cle) delete images[k].enLigne;
  }
  return { ...b, images };
}

/** Comparaison stable (ordre des clés ignoré) : pour savoir s'il y a quelque chose à sauvegarder. */
export function memeBrouillon(a: BrouillonClient, b: BrouillonClient): boolean {
  return canonique(a) === canonique(b);
}

function canonique(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonique).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object).filter((k) => (v as Record<string, unknown>)[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonique((v as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/** Le brouillon contient-il quelque chose ? */
export function brouillonVideDeContenu(b: BrouillonClient): boolean {
  return !b.choix && ![...Object.values(b.favoris), ...Object.values(b.notes), ...Object.values(b.images)].some((x) => !x.supprime);
}

/** Résumé pour l'équipe (éditeur, MCP) : ce qui est en cours, sans rien du contenu. */
export function resumeBrouillon(b: BrouillonClient): { favoris: number; notesNonEnvoyees: number; imagesNonEnvoyees: number; choixEnCours: boolean } {
  return {
    favoris: Object.values(b.favoris).filter((x) => !x.supprime).length,
    notesNonEnvoyees: Object.values(b.notes).filter((x) => !x.supprime && !x.envoyee).length,
    imagesNonEnvoyees: Object.values(b.images).filter((x) => !x.supprime && !x.envoyee).length,
    choixEnCours: !!b.choix,
  };
}

/** Images actives (non supprimées) du brouillon. */
export const imagesActives = (b: BrouillonClient) => Object.entries(b.images).filter(([, x]) => !x.supprime);
