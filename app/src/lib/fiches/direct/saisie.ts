/**
 * Pont entre la saisie du croquis (FicheSaisie, lib/fiches/types.ts) et les opérations du direct (fusion.ts).
 * Module PUR.
 *
 * - `diffSaisies(avant, apres)` : ce qu'un changement LOCAL a modifié, en opérations fines (un champ, un ajout, un retrait).
 *   Branché dans `modifier()` du tableau blanc : on n'a pas à repérer chaque geste un par un.
 * - `appliquerEffets(fiche, effets)` : ce qu'il faut changer dans la saisie locale quand des opérations DISTANTES gagnent.
 *
 * Objets : « piece » (champs de premier niveau + « ordreMurs », la liste ordonnée des refs de murs), « mur:<ref> »,
 * « el:<ref> » (éléments), « ctl:<ref> » (diagonales). Un champ retiré (clé absente) voyage comme `ABSENT`.
 */
import type { ControleSaisie, ElementSaisie, FicheSaisie, MurSaisie } from "@/lib/fiches/types";
import type { Effet, Objet } from "./fusion";

/** Opération sans horloge ni id (le hook les ajoute). */
export type Changement =
  | { type: "champ"; objet: Objet; champ: string; valeur: unknown }
  | { type: "ajout"; objet: Objet; valeur: Record<string, unknown> }
  | { type: "retrait"; objet: Objet };

/** Champ retiré (propriété facultative supprimée), distinct de null. */
export const ABSENT = Object.freeze({ "~": "absent" });
export const estAbsent = (v: unknown): boolean => !!v && typeof v === "object" && (v as Record<string, unknown>)["~"] === "absent" && Object.keys(v as object).length === 1;

const COLLECTIONS = new Set(["murs", "elements", "controles"]);
const egal = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null) && (a === undefined) === (b === undefined);

type AvecRef = { ref: string };
function sansRef<T extends AvecRef>(x: T): Record<string, unknown> {
  const { ref: _ref, ...reste } = x;
  void _ref;
  return JSON.parse(JSON.stringify(reste)) as Record<string, unknown>;
}

function diffObjet(objet: Objet, avant: Record<string, unknown>, apres: Record<string, unknown>, sauf: Set<string>, out: Changement[]) {
  const cles = new Set([...Object.keys(avant), ...Object.keys(apres)]);
  for (const k of [...cles].sort()) {
    if (sauf.has(k)) continue;
    const a = avant[k], b = apres[k];
    if (egal(a, b)) continue;
    out.push({ type: "champ", objet, champ: k, valeur: b === undefined ? ABSENT : JSON.parse(JSON.stringify(b)) });
  }
}

function diffCollection<T extends AvecRef>(genre: "mur" | "el" | "ctl", avant: readonly T[], apres: readonly T[], out: Changement[]) {
  const ia = new Map(avant.map((x) => [x.ref, x]));
  const ib = new Map(apres.map((x) => [x.ref, x]));
  for (const x of avant) if (!ib.has(x.ref)) out.push({ type: "retrait", objet: `${genre}:${x.ref}` });
  for (const x of apres) {
    const a = ia.get(x.ref);
    if (!a) out.push({ type: "ajout", objet: `${genre}:${x.ref}`, valeur: sansRef(x) });
    else diffObjet(`${genre}:${x.ref}`, a as unknown as Record<string, unknown>, x as unknown as Record<string, unknown>, new Set(["ref"]), out);
  }
}

/** Changements fins entre deux saisies (locales). Ordre stable : retraits, ajouts, champs, puis l'ordre des murs. */
export function diffSaisies(avant: FicheSaisie, apres: FicheSaisie): Changement[] {
  const out: Changement[] = [];
  diffObjet("piece", avant as unknown as Record<string, unknown>, apres as unknown as Record<string, unknown>, COLLECTIONS, out);
  diffCollection("mur", avant.murs, apres.murs, out);
  diffCollection("el", avant.elements, apres.elements, out);
  diffCollection("ctl", avant.controles ?? [], apres.controles ?? [], out);
  const oa = avant.murs.map((m) => m.ref), ob = apres.murs.map((m) => m.ref);
  if (!egal(oa, ob)) out.push({ type: "champ", objet: "piece", champ: "ordreMurs", valeur: ob });
  return out;
}

/** Un changement porte-t-il sur un renommage de ref (le serveur attribue des ids aux murs neufs) ? Voir `renommerRefs`. */
export function renommerRefs(changements: Changement[], ids: Record<string, string>): Changement[] {
  const r = (o: Objet) => { const [g, ref] = o.split(":"); return ref && ids[ref] ? `${g}:${ids[ref]}` : o; };
  const v = (x: unknown): unknown => (typeof x === "string" && ids[x] ? ids[x] : Array.isArray(x) ? x.map(v) : x);
  return changements.map((c) => {
    if (c.type === "retrait") return { ...c, objet: r(c.objet) };
    if (c.type === "ajout") return { ...c, objet: r(c.objet), valeur: Object.fromEntries(Object.entries(c.valeur).map(([k, x]) => [k, k.endsWith("Ref") ? v(x) : x])) };
    return { ...c, objet: r(c.objet), valeur: c.champ === "ordreMurs" || c.champ.endsWith("Ref") ? v(c.valeur) : c.valeur };
  });
}

function poser<T extends object>(o: T, champ: string, valeur: unknown): T {
  const n = { ...o } as Record<string, unknown>;
  if (estAbsent(valeur)) delete n[champ];
  else n[champ] = valeur;
  return n as T;
}
function nettoyer(valeur: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(valeur).filter(([, v]) => !estAbsent(v)));
}

/** Murs remis dans l'ordre voulu ; ceux que l'ordre ne connaît pas (ajout local pas encore vu ailleurs) gardent leur place relative, à la fin. */
export function ordonnerMurs(murs: MurSaisie[], ordre: readonly string[]): MurSaisie[] {
  const par = new Map(murs.map((m) => [m.ref, m]));
  const dans = ordre.filter((r) => par.has(r)).map((r) => par.get(r)!);
  const vus = new Set(dans.map((m) => m.ref));
  return [...dans, ...murs.filter((m) => !vus.has(m.ref))];
}

/**
 * Saisie locale après des effets distants (ceux que `appliquer` de fusion.ts a déclarés gagnants).
 * `ordreMurs` : dernier ordre connu (registre piece.ordreMurs), pour placer un mur ajouté au bon endroit.
 */
export function appliquerEffets(fiche: FicheSaisie, effets: readonly Effet[], ordreMurs?: readonly string[] | null): FicheSaisie {
  let f: FicheSaisie = fiche;
  let ordre = ordreMurs ?? null;
  for (const e of effets) {
    if (e.t === "rien" || e.t === "masque") continue;
    const [genre, ref] = e.objet === "piece" ? ["piece", ""] : (e.objet.split(":") as [string, string]);
    if (e.t === "champ" && genre === "piece") {
      if (e.champ === "ordreMurs") { if (Array.isArray(e.valeur)) { ordre = e.valeur as string[]; f = { ...f, murs: ordonnerMurs(f.murs, ordre) }; } continue; }
      if (COLLECTIONS.has(e.champ)) continue;
      f = poser(f, e.champ, e.valeur);
      continue;
    }
    if (genre === "mur") {
      if (e.t === "retire") f = { ...f, murs: f.murs.filter((m) => m.ref !== ref) };
      else if (e.t === "ajoute") {
        const m = { ...(nettoyer(e.valeur) as unknown as MurSaisie), ref };
        const murs = f.murs.some((x) => x.ref === ref) ? f.murs.map((x) => (x.ref === ref ? m : x)) : [...f.murs, m];
        f = { ...f, murs: ordre ? ordonnerMurs(murs, ordre) : murs };
      } else f = { ...f, murs: f.murs.map((m) => (m.ref === ref ? poser(m, e.champ, e.valeur) : m)) };
    } else if (genre === "el") {
      if (e.t === "retire") f = { ...f, elements: f.elements.filter((x) => x.ref !== ref) };
      else if (e.t === "ajoute") {
        const x = { ...(nettoyer(e.valeur) as unknown as ElementSaisie), ref };
        f = { ...f, elements: f.elements.some((y) => y.ref === ref) ? f.elements.map((y) => (y.ref === ref ? x : y)) : [...f.elements, x] };
      } else f = { ...f, elements: f.elements.map((x) => (x.ref === ref ? poser(x, e.champ, e.valeur) : x)) };
    } else if (genre === "ctl") {
      const ctl = f.controles ?? [];
      if (e.t === "retire") f = { ...f, controles: ctl.filter((x) => x.ref !== ref) };
      else if (e.t === "ajoute") {
        const x = { ...(nettoyer(e.valeur) as unknown as ControleSaisie), ref };
        f = { ...f, controles: ctl.some((y) => y.ref === ref) ? ctl.map((y) => (y.ref === ref ? x : y)) : [...ctl, x] };
      } else f = { ...f, controles: ctl.map((x) => (x.ref === ref ? poser(x, e.champ, e.valeur) : x)) };
    }
  }
  // Un élément ou une diagonale qui vise un mur retiré par l'autre appareil : détaché (jamais un mur fantôme).
  const murs = new Set(f.murs.map((m) => m.ref));
  if (f.elements.some((x) => x.murRef && !murs.has(x.murRef))) {
    f = { ...f, elements: f.elements.map((x) => (x.murRef && !murs.has(x.murRef) ? { ...x, murRef: null, position: { mm: null, etat: "NON_MESUREE" }, coin: null, relation: null, referenceRef: null } : x)) };
  }
  if ((f.controles ?? []).some((c) => !murs.has(c.deMurRef) || !murs.has(c.aMurRef))) f = { ...f, controles: (f.controles ?? []).filter((c) => murs.has(c.deMurRef) && murs.has(c.aMurRef)) };
  return f;
}
