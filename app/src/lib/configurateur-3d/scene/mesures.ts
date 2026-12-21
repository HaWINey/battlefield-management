/**
 * Mesures dans l'éditeur (équipe seulement) : saisie souple en pieds-pouces, champs d'un élément (module, mur,
 * ouverture, îlot, plafond), opérations `configurateur_modifier` qui en découlent avec un résumé lisible,
 * aimantation du glisser-déposer et cotes dessinées par-dessus la 3D. Module PUR (aucun three.js).
 */

import { construireBoites, DEFAUTS, englobante, geometrieMur, modulesActifs, mursActifs, profondeurDefaut, type Boite } from "../build";
import { appliquerOperations, ErreurOperation, type Operation } from "./operations";
import { completerChoix, tousLesMurs, type Choix, type ConfigScene, type Module, type Mur } from "./schema";
import { validerScene, type CleCatalogue } from "./valider";
import { COIN, longueursDefaut, niveauDe, type ModuleCoin } from "./coins";

// ---------------------------------------------------------------- pieds-pouces

/**
 * Lit une longueur tapée par l'équipe, en pouces : « 36 », « 42.5 », « 42,5 », « 3' 6" », « 3'6 », « 3 pi 6 po »,
 * « 3 pieds », « 42 1/2 », « 3' 6 1/2" », « 36 po ». null = illisible ou négatif.
 */
export function lirePiPo(texte: string): number | null {
  const t = texte.trim().toLowerCase()
    .replace(/,/g, ".").replace(/[’′‘`]/g, "'").replace(/[”″“]/g, '"').replace(/''/g, '"').replace(/\s+/g, " ");
  if (!t || t.startsWith("-")) return null;
  let pieds = 0, reste = t;
  const mp = t.match(/^(\d+(?:\.\d+)?)\s*(?:'|pieds?|pi|ft)\s*(.*)$/);
  if (mp) { pieds = parseFloat(mp[1]); reste = mp[2]; }
  reste = reste.replace(/^(?:et|-)\s*/, "").replace(/\s*(?:"|pouces?|po|in|inches?)\s*$/, "").trim();
  let po = 0;
  if (reste) {
    const m = reste.match(/^(\d+(?:\.\d+)?)?(?:\s*-?\s*(\d+)\s*\/\s*(\d+))?$/);
    if (!m || (m[1] === undefined && m[2] === undefined)) return null;
    if (m[3] !== undefined && Number(m[3]) === 0) return null;
    po = (m[1] !== undefined ? parseFloat(m[1]) : 0) + (m[2] !== undefined ? Number(m[2]) / Number(m[3]) : 0);
  }
  const v = pieds * 12 + po;
  return Number.isFinite(v) && v >= 0 ? Math.round(v * 1000) / 1000 : null;
}

function pgcd(a: number, b: number): number { return b ? pgcd(b, a % b) : a; }

/** Partie entière et fraction (au 1/16 près) : 42.5 → « 42 1/2 », 0.25 → « 1/4 ». */
function entierFraction(v: number): string {
  const x = Math.round(Math.abs(v) * 16);
  const ent = Math.floor(x / 16), n = x % 16;
  const f = n ? `${n / pgcd(n, 16)}/${16 / pgcd(n, 16)}` : "";
  const s = ent && f ? `${ent} ${f}` : f || String(ent);
  return v < 0 && x ? `-${s}` : s;
}

/** 42 → « 3' 6" », 42.5 → « 3' 6 1/2" », 8.5 → « 8 1/2" ». */
export function piPo(v: number): string {
  const x = Math.round(Math.abs(v) * 16) / 16;
  const pieds = Math.floor(x / 12 + 1e-9);
  const po = x - pieds * 12;
  const s = pieds ? `${pieds}' ${entierFraction(po)}"` : `${entierFraction(po)}"`;
  return v < 0 && x ? `-${s}` : s;
}

/** « 30 1/2 po » (résumés de version, champ de saisie). */
export function poTexte(v: number): string { return `${entierFraction(v)} po`; }

// ---------------------------------------------------------------- cibles

export type Cible =
  | { genre: "module"; id: string }
  | { genre: "mur"; id: string }
  | { genre: "ouverture"; mur: string; index: number }
  /** Un seul tabouret ou un seul luminaire d'une rangée (`positions[index]` du module). */
  | { genre: "objet"; id: string; index: number }
  | { genre: "plafond" };

export function cleCible(c: Cible): string {
  return c.genre === "objet" ? `objet:${c.id}:${c.index}` : c.genre === "module" ? `module:${c.id}` : c.genre === "mur" ? `mur:${c.id}` : c.genre === "ouverture" ? `ouv:${c.mur}:${c.index}` : "plafond";
}

/** Inverse de cleCible : « module:bas-1 », « objet:tab-1:0 », « mur:m1 », « ouv:m1:0 », « plafond » (null si illisible). */
export function cibleDeCle(cle: string): Cible | null {
  const t = cle.trim();
  if (t === "plafond") return { genre: "plafond" };
  const i = t.indexOf(":");
  if (i < 0) return null;
  const genre = t.slice(0, i), reste = t.slice(i + 1);
  if (genre === "module" && reste) return { genre: "module", id: reste };
  if (genre === "mur" && reste) return { genre: "mur", id: reste };
  const j = reste.lastIndexOf(":");
  if (j <= 0) return null;
  const id = reste.slice(0, j), index = Number(reste.slice(j + 1));
  if (!Number.isInteger(index) || index < 0) return null;
  if (genre === "objet") return { genre: "objet", id, index };
  if (genre === "ouv") return { genre: "ouverture", mur: id, index };
  return null;
}

export const NOMS_MODULES: Partial<Record<Module["type"], string>> = {
  armoireBas: "Armoire du bas", armoireHaut: "Armoire du haut", armoireJusquauComptoir: "Armoire jusqu'au comptoir", colonne: "Colonne",
  garageElectros: "Garage à électros", cellier: "Cellier", tablettes: "Tablettes", frigoEncastre: "Frigo", plaqueEtFour: "Plaque et four",
  cuisiniere: "Cuisinière", hotteCheminee: "Hotte", hotteEncastree: "Hotte encastrée", microHotte: "Micro-ondes à hotte", evier: "Évier", laveVaisselle: "Lave-vaisselle", dosseret: "Dosseret", buffet: "Buffet",
  portesCoulissantes: "Portes coulissantes", toilette: "Toilette", vanite: "Vanité", ilot: "Îlot", peninsule: "Péninsule", table: "Table",
  armoireCoin: "Armoire de coin", douche: "Douche", bain: "Bain", accessoiresSdb: "Accessoires de salle de bain",
  refroidisseur: "Cellier sous le comptoir", tiroirElectro: "Tiroir micro-ondes / réchaud", stationCafe: "Station café",
};
const NOMS_OUVERTURES = { fenetre: "Fenêtre", passage: "Passage", porte: "Porte" } as const;

/** Types qu'on mesure ici (placés le long d'un mur ou dans le plan, sans géométrie libre). */
const MESURABLES = new Set(Object.keys(NOMS_MODULES));
/** Rangées dont chaque objet se mesure et se déplace seul (Cible « objet »). */
const RANGEES = { tabourets: "Tabouret", luminaires: "Luminaire" } as const;
type TypeRangee = keyof typeof RANGEES;
const estRangee = (t: string): t is TypeRangee => t in RANGEES;
/** Positions [x, y] d'une rangée (tabourets, luminaires), sinon null. */
/** Centre d'un objet de rangée : un tabouret est posé par son coin (siège de 12 po décalé d'1 po), un luminaire par son centre. */
function centreObjet(type: string, p: [number, number]): [number, number] {
  return type === "tabourets" ? [p[0] + 7, p[1] + 7] : p;
}
function positionsDe(m: Module | null): [number, number][] | null {
  if (!m || !estRangee(m.type)) return null;
  const p = (m as { positions?: unknown }).positions;
  return Array.isArray(p) ? (p as [number, number][]) : null;
}

type Obj = Record<string, unknown>;

/** Le module (premier trouvé : actif d'abord, sinon n'importe quelle variante). */
export function trouverModule(scene: ConfigScene, choix: Choix | null, id: string): Module | null {
  const c = completerChoix(scene, choix);
  const actif = modulesActifs(scene, c).find((m) => m.module.id === id);
  if (actif) return actif.module;
  for (const m of [...scene.elementsFixes, ...scene.zones.flatMap((z) => [...(z.base ?? []), ...(z.variantes ?? []).flatMap((v) => v.modules)])]) if (m.id === id) return m;
  return null;
}

function trouverMur(scene: ConfigScene, id: string): Mur | null { return tousLesMurs(scene).find((m) => m.id === id) ?? null; }

/** Libellé d'une cible (« Armoire du bas « bas-104 » », « Mur « m-evier » (Mur de l'évier) »). */
export function libelleCible(scene: ConfigScene, c: Cible): string {
  if (c.genre === "plafond") return "Plafond de la pièce";
  if (c.genre === "mur") { const m = trouverMur(scene, c.id); return `Mur « ${c.id} »${m?.nom ? ` (${m.nom})` : ""}`; }
  if (c.genre === "ouverture") {
    const o = trouverMur(scene, c.mur)?.ouvertures?.[c.index];
    return `${o ? NOMS_OUVERTURES[o.type] : "Ouverture"} ${c.index + 1} du mur « ${c.mur} »`;
  }
  const m = trouverModule(scene, null, c.id);
  if (c.genre === "objet") return `${m && estRangee(m.type) ? RANGEES[m.type] : "Objet"} ${c.index + 1} « ${c.id} »`;
  return `${(m && NOMS_MODULES[m.type]) ?? m?.type ?? "Élément"} « ${c.id} »`;
}

export interface EntreeListe { cible: Cible; libelle: string; groupe: "Pièce" | "Murs" | "Ouvertures" | "Armoires et électros" | "Îlot et meubles" }

/** Ce qu'on peut mesurer avec les choix courants (variantes affichées). */
export function listeCibles(scene: ConfigScene, choix: Choix | null): EntreeListe[] {
  const c = completerChoix(scene, choix);
  const out: EntreeListe[] = [{ cible: { genre: "plafond" }, libelle: `Plafond (${piPo(scene.plafond)})`, groupe: "Pièce" }];
  const murs = mursActifs(scene, c).map((x) => x.mur);
  for (const m of murs) {
    let L = 0;
    try { L = geometrieMur(m).L; } catch { /* mur nul : listé quand même */ }
    out.push({ cible: { genre: "mur", id: m.id }, libelle: `${m.nom ?? m.id} (${piPo(L)})`, groupe: "Murs" });
  }
  for (const m of murs) (m.ouvertures ?? []).forEach((o, i) =>
    out.push({ cible: { genre: "ouverture", mur: m.id, index: i }, libelle: `${NOMS_OUVERTURES[o.type]} ${i + 1}, ${m.nom ?? m.id} (${piPo(o.largeur)})`, groupe: "Ouvertures" }));
  const vus = new Set<string>();
  for (const { module: m } of modulesActifs(scene, c)) {
    const pos = positionsDe(m);
    if (m.id && pos && !vus.has(m.id)) {
      vus.add(m.id);
      pos.forEach((p, i) => out.push({ cible: { genre: "objet", id: m.id!, index: i }, libelle: `${RANGEES[m.type as TypeRangee]} ${i + 1} « ${m.id} » (x ${piPo(p[0])}, y ${piPo(p[1])})`, groupe: "Îlot et meubles" }));
      continue;
    }
    if (!m.id || vus.has(m.id) || !MESURABLES.has(m.type)) continue;
    vus.add(m.id);
    const libre = typeof (m as Obj).mur !== "string";
    const L = libre ? largeurLibre(m) : (m as { a: number }).a - (m as { de: number }).de;
    out.push({ cible: { genre: "module", id: m.id }, libelle: `${NOMS_MODULES[m.type]} « ${m.id} » (${piPo(L)})`, groupe: libre ? "Îlot et meubles" : "Armoires et électros" });
  }
  return out;
}

/** Ce que touche un clic dans la 3D (module, ouverture si le point tombe dedans, sinon le mur). */
export function cibleDePioche(scene: ConfigScene, p: { module?: string; point: [number, number, number] } | null): Cible | null {
  if (!p?.module) return null;
  if (p.module.startsWith("piece:")) return { genre: "plafond" };
  if (p.module.startsWith("mur:")) {
    const id = p.module.slice(4);
    const m = trouverMur(scene, id);
    if (!m) return null;
    try {
      const g = geometrieMur(m);
      const s = (p.point[0] - m.de[0]) * g.u[0] + (p.point[1] - m.de[1]) * g.u[1];
      const i = (m.ouvertures ?? []).findIndex((o) => s >= o.debut - 1 && s <= o.debut + o.largeur + 1 && p.point[2] >= (o.allege ?? 0) - 1 && p.point[2] <= (o.allege ?? 0) + o.hauteur + 1);
      if (i >= 0) return { genre: "ouverture", mur: id, index: i };
    } catch { /* mur nul */ }
    return { genre: "mur", id };
  }
  const mod = trouverModule(scene, null, p.module);
  const pos = positionsDe(mod);
  if (pos?.length) {
    // le plus proche du point touché
    let k = 0, d = Infinity;
    pos.forEach((q, i) => { const ct = centreObjet(mod!.type, q), e = Math.hypot(ct[0] - p.point[0], ct[1] - p.point[1]); if (e < d) { d = e; k = i; } });
    return { genre: "objet", id: p.module, index: k };
  }
  return mod && MESURABLES.has(mod.type) ? { genre: "module", id: p.module } : null;
}

// ---------------------------------------------------------------- champs

export type CleChamp = "plafond" | "longueur" | "largeur" | "hauteur" | "profondeur" | "position" | "z" | "x" | "y" | "debord" | "debordLateral";

export interface Champ {
  cle: CleChamp;
  libelle: string;
  /** Valeur actuelle (po). */
  valeur: number;
  aide?: string;
  /** Accepte « plafond » (hauteur jusqu'au plafond). */
  plafondPermis?: boolean;
}

const AVEC_HAUTEUR = new Set(["armoireBas", "armoireHaut", "armoireJusquauComptoir", "colonne", "cellier", "ilot", "peninsule", "table", "stationCafe"]);
const AVEC_Z = new Set(["armoireHaut", "armoireJusquauComptoir", "garageElectros", "cellier", "dosseret", "stationCafe"]);

/** Hauteur du bas d'un module (valeurs par défaut du moteur). */
export function zModule(m: Module): number {
  const z = (m as { z?: number }).z;
  if (z !== undefined) return z;
  if (m.type === "armoireHaut") return DEFAUTS.zHaut;
  if (m.type === "armoireJusquauComptoir" || m.type === "garageElectros" || m.type === "cellier" || m.type === "stationCafe") return 36;
  if (m.type === "dosseret") return DEFAUTS.zDosseret;
  return 0;
}

/** Hauteur effective d'un module qui en a une (« plafond » résolu). */
export function hauteurModule(m: Module, plafond: number): number | null {
  if (!AVEC_HAUTEUR.has(m.type)) return null;
  const h = (m as { hauteur?: number | "plafond" }).hauteur;
  const z = zModule(m);
  if (h === "plafond") return plafond - z;
  if (h !== undefined) return h;
  switch (m.type) {
    case "armoireBas": case "ilot": case "peninsule": return DEFAUTS.hauteurBas;
    case "armoireHaut": return DEFAUTS.hauteurHaut;
    case "colonne": return DEFAUTS.hauteurColonne;
    case "table": return 29.5;
    case "stationCafe": return Math.min(plafond, z + 60) - z;
    default: return plafond - z;
  }
}

/** Longueur d'un module libre (le long de sa face avant). */
function largeurLibre(m: Module): number {
  const r = m as { w: number; d: number; face?: string };
  return r.face === "x+" || r.face === "x-" ? r.d : r.w;
}
function profondeurLibre(m: Module): number {
  const r = m as { w: number; d: number; face?: string };
  return r.face === "x+" || r.face === "x-" ? r.w : r.d;
}

export function champsDe(scene: ConfigScene, choix: Choix | null, c: Cible): Champ[] {
  if (c.genre === "plafond") return [{ cle: "plafond", libelle: "Hauteur du plafond", valeur: scene.plafond }];
  if (c.genre === "mur") {
    const m = trouverMur(scene, c.id);
    if (!m) return [];
    const suivants = tousLesMurs(scene).filter((w) => w.id !== m.id && Math.abs(w.de[0] - m.a[0]) < 0.01 && Math.abs(w.de[1] - m.a[1]) < 0.01).map((w) => w.nom ?? w.id);
    return [{ cle: "longueur", libelle: "Longueur", valeur: geometrieMur(m).L, aide: suivants.length ? `Le début reste en place ; ${suivants.join(", ")} suit le bout du mur et le mur d'après s'ajuste.` : "Le début reste en place ; le bout bouge." }];
  }
  if (c.genre === "ouverture") {
    const o = trouverMur(scene, c.mur)?.ouvertures?.[c.index];
    if (!o) return [];
    return [
      { cle: "largeur", libelle: "Largeur", valeur: o.largeur },
      { cle: "hauteur", libelle: "Hauteur", valeur: o.hauteur },
      { cle: "position", libelle: "Position depuis le coin gauche", valeur: o.debut, aide: "Distance entre le début du mur (coin gauche vu de la pièce) et le côté gauche de l'ouverture." },
      { cle: "z", libelle: "Hauteur du bas (allège)", valeur: o.allege ?? 0 },
    ];
  }
  if (c.genre === "objet") {
    const mo = trouverModule(scene, choix, c.id);
    const p = positionsDe(mo)?.[c.index];
    if (!mo || !p) return [];
    const ch: Champ[] = [
      { cle: "x", libelle: "Position x (depuis la gauche du plan)", valeur: p[0] },
      { cle: "y", libelle: "Position y (depuis le haut du plan)", valeur: p[1] },
    ];
    const lum = mo.type === "luminaires";
    if (!lum) ch.forEach((x) => { x.aide = "Coin du tabouret (le siège de 12 po commence 1 po plus loin)."; });
    const z = lum ? (mo as { hauteurBas?: number }).hauteurBas ?? 66 : (mo as { hauteurAssise?: number }).hauteurAssise ?? 24;
    ch.push({ cle: "z", libelle: lum ? "Hauteur du bas (toute la rangée)" : "Hauteur d'assise (toute la rangée)", valeur: z, aide: "Change tous les objets de la rangée." });
    return ch;
  }
  const m = trouverModule(scene, choix, c.id);
  if (!m) return [];
  const out: Champ[] = [];
  const r = m as Obj;
  if (m.type === "armoireCoin") {
    // armoire de coin : ancrée au coin (pas de position) ; longueur sur chaque mur, profondeur, hauteur
    const k = m as unknown as ModuleCoin, niveau = niveauDe(k);
    const D = k.profondeur ?? (niveau === "bas" ? COIN.profondeurBas : COIN.profondeurHaut);
    const def = longueursDefaut(k.coin, niveau, D);
    const z = k.z ?? (niveau === "bas" ? 0 : COIN.zHaut);
    out.push({ cle: "largeur", libelle: `Longueur le long de « ${k.mur} » (depuis le coin)`, valeur: k.longueur ?? def.LA });
    out.push({ cle: "longueur", libelle: `Longueur le long de « ${k.murCoin} » (depuis le coin)`, valeur: k.longueurCoin ?? def.LB, aide: "Égale à la profondeur pour un coin aveugle posé seul." });
    out.push({ cle: "profondeur", libelle: "Profondeur", valeur: D });
    out.push({ cle: "hauteur", libelle: "Hauteur", valeur: k.hauteur === "plafond" ? scene.plafond - z : k.hauteur ?? (niveau === "bas" ? COIN.hauteurBas : COIN.hauteurHaut), plafondPermis: niveau === "haut" });
    if (niveau === "haut") out.push({ cle: "z", libelle: "Hauteur du bas", valeur: z });
    return out;
  }
  if (typeof r.mur === "string") {
    out.push({ cle: "largeur", libelle: "Largeur", valeur: (r.a as number) - (r.de as number) });
    out.push({ cle: "position", libelle: "Position depuis le coin gauche", valeur: r.de as number, aide: "Distance entre le début du mur (coin gauche vu de la pièce) et le côté gauche du module." });
    out.push({ cle: "profondeur", libelle: "Profondeur", valeur: (r.profondeur as number | undefined) ?? profondeurDefaut(m.type) });
  } else {
    out.push({ cle: "largeur", libelle: m.type === "ilot" || m.type === "peninsule" ? "Longueur" : "Largeur", valeur: largeurLibre(m) });
    out.push({ cle: "profondeur", libelle: m.type === "ilot" || m.type === "peninsule" ? "Profondeur des caissons" : "Profondeur", valeur: profondeurLibre(m) });
    out.push({ cle: "x", libelle: "Position x (depuis la gauche du plan)", valeur: r.x as number });
    out.push({ cle: "y", libelle: "Position y (depuis le haut du plan)", valeur: r.y as number });
  }
  const h = hauteurModule(m, scene.plafond);
  if (h !== null) out.push({ cle: "hauteur", libelle: "Hauteur", valeur: h, plafondPermis: m.type !== "ilot" && m.type !== "peninsule" && m.type !== "table" });
  if (AVEC_Z.has(m.type) || (r.z !== undefined && typeof r.mur === "string")) out.push({ cle: "z", libelle: "Hauteur du bas", valeur: zModule(m) });
  if (m.type === "ilot" || m.type === "peninsule") {
    out.push({ cle: "debord", libelle: "Porte-à-faux (côté tabourets)", valeur: (r.debord as number | undefined) ?? 17 });
    out.push({ cle: "debordLateral", libelle: "Débord du comptoir sur les côtés", valeur: (r.debordLateral as number | undefined) ?? 6 });
  }
  return out;
}

// ---------------------------------------------------------------- opérations

export type Saisies = Partial<Record<CleChamp, number | "plafond">>;

const differe = (a: number | "plafond" | undefined, b: number) => a !== undefined && (a === "plafond" || Math.abs(a - b) > 1e-6);
const LIBELLES_COURTS: Record<CleChamp, string> = {
  plafond: "plafond", longueur: "longueur", largeur: "largeur", hauteur: "hauteur", profondeur: "profondeur", position: "position",
  z: "hauteur du bas", x: "x", y: "y", debord: "porte-à-faux", debordLateral: "débord latéral",
};
const val = (v: number | "plafond") => (v === "plafond" ? "plafond" : poTexte(v).replace(/ po$/, ""));

/**
 * Saisies (po) → opérations configurateur_modifier + résumé lisible (« Armoire du bas « bas-104 » : largeur 15 → 18 po »).
 * Seules les valeurs changées produisent une opération. Rien n'est validé ici (voir apercuOperations).
 */
export function operationsDe(scene: ConfigScene, choix: Choix | null, c: Cible, saisies: Saisies): { operations: Operation[]; resume: string[] } {
  const champs = champsDe(scene, choix, c);
  const avant = Object.fromEntries(champs.map((x) => [x.cle, x.valeur])) as Record<CleChamp, number>;
  const changes = champs.filter((x) => differe(saisies[x.cle], x.valeur));
  if (!changes.length) return { operations: [], resume: [] };
  const n = (k: CleChamp): number => { const v = saisies[k]; return v === undefined || v === "plafond" ? avant[k] : v; };
  const resume = [`${libelleCible(scene, c)} : ${changes.map((x) => `${LIBELLES_COURTS[x.cle]} ${val(x.valeur)} → ${val(saisies[x.cle]!)} po`.replace(/plafond po$/, "plafond")).join(", ")}`];
  const ops: Operation[] = [];
  if (c.genre === "plafond") ops.push({ op: "plafond", valeur: n("plafond") });
  else if (c.genre === "mur") ops.push({ op: "mur.longueur", id: c.id, longueur: n("longueur") });
  else if (c.genre === "ouverture") {
    const ch: Obj = {};
    if (differe(saisies.largeur, avant.largeur)) ch.largeur = n("largeur");
    if (differe(saisies.hauteur, avant.hauteur)) ch.hauteur = n("hauteur");
    if (differe(saisies.position, avant.position)) ch.debut = n("position");
    if (differe(saisies.z, avant.z)) ch.allege = n("z");
    ops.push({ op: "ouverture.modifier", mur: c.mur, index: c.index, changements: ch });
  } else if (c.genre === "objet") {
    const mo = trouverModule(scene, choix, c.id)!;
    const ch: Obj = {};
    if (differe(saisies.x, avant.x) || differe(saisies.y, avant.y)) {
      ch.positions = positionsDe(mo)!.map((q, i) => (i === c.index ? [n("x"), n("y")] : [q[0], q[1]]));
    }
    if (differe(saisies.z, avant.z)) ch[mo.type === "luminaires" ? "hauteurBas" : "hauteurAssise"] = n("z");
    ops.push({ op: "element.modifier", id: c.id, changements: ch });
  } else {
    const m = trouverModule(scene, choix, c.id)!;
    const r = m as Obj;
    const ch: Obj = {};
    if (m.type === "armoireCoin") {
      if (differe(saisies.largeur, avant.largeur)) ch.longueur = n("largeur");
      if (differe(saisies.longueur, avant.longueur)) ch.longueurCoin = n("longueur");
      if (differe(saisies.profondeur, avant.profondeur)) ch.profondeur = n("profondeur");
    } else if (typeof r.mur === "string") {
      if (differe(saisies.position, avant.position) || differe(saisies.largeur, avant.largeur)) { ch.de = n("position"); ch.a = Math.round((n("position") + n("largeur")) * 1000) / 1000; }
      if (differe(saisies.profondeur, avant.profondeur)) ch.profondeur = n("profondeur");
    } else {
      const lx = r.face === "x+" || r.face === "x-";
      if (differe(saisies.largeur, avant.largeur)) ch[lx ? "d" : "w"] = n("largeur");
      if (differe(saisies.profondeur, avant.profondeur)) ch[lx ? "w" : "d"] = n("profondeur");
      if (differe(saisies.x, avant.x)) ch.x = n("x");
      if (differe(saisies.y, avant.y)) ch.y = n("y");
    }
    if (differe(saisies.hauteur, avant.hauteur)) ch.hauteur = saisies.hauteur === "plafond" ? "plafond" : n("hauteur");
    if (differe(saisies.z, avant.z)) ch.z = n("z");
    if (differe(saisies.debord, avant.debord)) ch.debord = n("debord");
    if (differe(saisies.debordLateral, avant.debordLateral)) ch.debordLateral = n("debordLateral");
    ops.push({ op: "element.modifier", id: c.id, changements: ch });
  }
  return { operations: ops, resume };
}

export interface Apercu { scene: ConfigScene | null; erreurs: string[]; avertissements: string[] }

/**
 * Modules touchés (element.modifier, ou posés sur un mur dont la longueur change) qui dépassent de leur mur : la
 * validation générale ne le refuse pas (scènes existantes), l'onglet Mesures si.
 */
export function horsDuMur(scene: ConfigScene, operations: Operation[]): string[] {
  const ids = new Set(operations.flatMap((o) => (o.op === "element.modifier" ? [o.id] : [])));
  const murs = new Set(operations.flatMap((o) => (o.op === "mur.longueur" ? [o.id] : [])));
  if (!ids.size && !murs.size) return [];
  const out = new Set<string>();
  const tous = [...scene.elementsFixes, ...scene.zones.flatMap((z) => [...(z.base ?? []), ...(z.variantes ?? []).flatMap((v) => v.modules)])];
  for (const m of tous) {
    const r = m as Obj;
    if (typeof r.mur !== "string" || typeof r.de !== "number" || typeof r.a !== "number") continue;
    if (!(m.id && ids.has(m.id)) && !murs.has(r.mur)) continue;
    const mur = trouverMur(scene, r.mur);
    if (!mur) continue;
    let L: number;
    try { L = geometrieMur(mur).L; } catch { continue; }
    if (r.de < -0.5 || r.a > L + 0.5) out.add(`« ${m.id ?? m.type} » dépasse du mur « ${r.mur} » (de ${poTexte(r.de)} à ${poTexte(r.a)} ; le mur fait ${poTexte(L)}).`);
  }
  return [...out];
}

/** Erreurs lisibles : une ligne par problème (sans la liste des combinaisons de choix), au plus `max`. */
export function resumerErreurs(erreurs: string[], max = 4): string[] {
  const u = [...new Set(erreurs.map((e) => e.replace(/\s*\(choix : [^)]*\)/, "")))];
  return u.length > max ? [...u.slice(0, max), `… et ${u.length - max} autre${u.length - max > 1 ? "s" : ""} problème${u.length - max > 1 ? "s" : ""}.`] : u;
}

/** Applique les opérations en mémoire et valide (mêmes règles qu'à l'enregistrement) : rien n'est enregistré. */
export function apercuOperations(scene: ConfigScene, operations: Operation[], catalogue?: CleCatalogue[]): Apercu {
  if (!operations.length) return { scene, erreurs: [], avertissements: [] };
  try {
    const r = appliquerOperations(scene, operations);
    const v = validerScene(r.scene, catalogue ? { catalogue } : {});
    const hors = v.scene ? horsDuMur(v.scene, operations) : [];
    // scène refusée : montrée quand même si elle se construit (on voit le chevauchement), sinon null (dernière bonne)
    let montree: ConfigScene | null = v.scene ?? null;
    if (!montree) { try { construireBoites(r.scene as ConfigScene); montree = r.scene as ConfigScene; } catch { montree = null; } }
    return { scene: montree, erreurs: [...hors, ...v.erreurs], avertissements: v.avertissements };
  } catch (e) {
    if (e instanceof ErreurOperation) return { scene: null, erreurs: [e.message], avertissements: [] };
    throw e;
  }
}

// ---------------------------------------------------------------- glisser-déposer

export interface Intervalle { id: string; de: number; a: number }

/** Bandes de hauteur des modules (boîtes construites), par id. */
function hauteursParModule(boites: Boite[]): Map<string, [number, number]> {
  const out = new Map<string, [number, number]>();
  for (const b of boites) {
    if (!b.module || b.estMur) continue;
    const x = out.get(b.module);
    out.set(b.module, x ? [Math.min(x[0], b.z), Math.max(x[1], b.z + b.h)] : [b.z, b.z + b.h]);
  }
  return out;
}

/** Voisins d'un module sur son mur (même bande de hauteur ; dosserets ignorés), triés. */
export function voisinsSurMur(scene: ConfigScene, choix: Choix | null, murId: string, sauf: string): Intervalle[] {
  const c = completerChoix(scene, choix);
  let h = new Map<string, [number, number]>();
  try { h = hauteursParModule(construireBoites(scene, c)); } catch { /* scène en cours de saisie : tous les voisins */ }
  const moi = h.get(sauf);
  const out: Intervalle[] = [];
  for (const { module: m } of modulesActifs(scene, c)) {
    const r = m as Obj;
    if (r.mur !== murId || m.id === sauf || m.type === "dosseret" || typeof r.de !== "number" || typeof r.a !== "number") continue;
    const hv = m.id ? h.get(m.id) : undefined;
    if (moi && hv && (hv[1] <= moi[0] + 0.5 || hv[0] >= moi[1] - 0.5)) continue;
    out.push({ id: m.id ?? "?", de: r.de, a: r.a as number });
  }
  return out.sort((x, y) => x.de - y.de);
}

/** Ouvertures voisines sur le même mur. */
export function voisinsOuverture(scene: ConfigScene, murId: string, index: number): Intervalle[] {
  return (trouverMur(scene, murId)?.ouvertures ?? []).map((o, i) => ({ id: String(i), de: o.debut, a: o.debut + o.largeur })).filter((_, i) => i !== index).sort((x, y) => x.de - y.de);
}

export interface Aimant { de: number; aimant: "coin" | "voisin" | "pouce" }

/**
 * Position aimantée d'un objet de `largeur` qui glisse le long d'un mur de longueur L : coins (0 et L), bords des
 * voisins (collé à gauche ou à droite) à `tol` po près, sinon au pouce.
 */
export function aimanter(de: number, largeur: number, L: number, voisins: Intervalle[], tol = 2): Aimant {
  const cands: { v: number; k: Aimant["aimant"] }[] = [{ v: 0, k: "coin" }, { v: L - largeur, k: "coin" }];
  for (const v of voisins) cands.push({ v: v.a, k: "voisin" }, { v: v.de - largeur, k: "voisin" });
  let best: { v: number; k: Aimant["aimant"] } | null = null;
  for (const c of cands) if (Math.abs(c.v - de) <= tol && (!best || Math.abs(c.v - de) < Math.abs(best.v - de))) best = c;
  return best ? { de: Math.round(best.v * 1000) / 1000, aimant: best.k } : { de: Math.round(de), aimant: "pouce" };
}

export interface Distances { coinGauche: number; coinDroit: number; voisinGauche: number | null; voisinDroit: number | null; chevauche: string | null }

/** Distances d'un objet [de, de + largeur] aux coins et aux voisins ; `chevauche` = id d'un voisin touché. */
export function distancesSurMur(de: number, largeur: number, L: number, voisins: Intervalle[]): Distances {
  const a = de + largeur;
  let vg: number | null = null, vd: number | null = null, chevauche: string | null = null;
  for (const v of voisins) {
    if (v.a <= de + 0.01) vg = vg === null ? de - v.a : Math.min(vg, de - v.a);
    else if (v.de >= a - 0.01) vd = vd === null ? v.de - a : Math.min(vd, v.de - a);
    else chevauche ??= v.id;
  }
  return { coinGauche: de, coinDroit: L - a, voisinGauche: vg, voisinDroit: vd, chevauche };
}

/** Texte de la cote en direct pendant un glisser. */
export function texteDistances(d: Distances): string {
  if (d.chevauche) return `Chevauche « ${d.chevauche} »`;
  if (d.coinGauche < -0.01 || d.coinDroit < -0.01) return "Hors du mur";
  const g = d.voisinGauche !== null ? `${piPo(d.voisinGauche)} du voisin` : `${piPo(d.coinGauche)} du coin`;
  const dr = d.voisinDroit !== null ? `${piPo(d.voisinDroit)} du voisin` : `${piPo(d.coinDroit)} du coin`;
  return `← ${g} · ${dr} →`;
}

// ---------------------------------------------------------------- cotes

export type Point3 = [number, number, number];
export interface Cote { a: Point3; b: Point3; texte: string; genre: "mur" | "module" | "ouverture" | "contour" | "glisse"; erreur?: boolean }
/** Caméra vue du plan : position [x, y, hauteur] et direction du regard dans le plan. */
export interface Regard { pos: Point3; dir: [number, number] }

/** Le mur le plus en face de la caméra (du côté de la pièce), parmi ceux qui portent des modules ou des ouvertures. */
export function murRegarde(scene: ConfigScene, choix: Choix | null, regard: Regard): string | null {
  const c = completerChoix(scene, choix);
  const porteurs = new Set(modulesActifs(scene, c).map((m) => (m.module as Obj).mur).filter((x): x is string => typeof x === "string"));
  const dl = Math.hypot(regard.dir[0], regard.dir[1]) || 1;
  const d = [regard.dir[0] / dl, regard.dir[1] / dl];
  let best: { id: string; s: number } | null = null;
  for (const { mur: m } of mursActifs(scene, c)) {
    if (!porteurs.has(m.id) && !m.ouvertures?.length) continue;
    let g;
    try { g = geometrieMur(m); } catch { continue; }
    const cote = (regard.pos[0] - m.de[0]) * g.n[0] + (regard.pos[1] - m.de[1]) * g.n[1];
    if (cote <= 0) continue;
    const s = -(d[0] * g.n[0] + d[1] * g.n[1]);
    if (s > 0.25 && (!best || s > best.s)) best = { id: m.id, s };
  }
  return best?.id ?? null;
}

/**
 * Cotes à dessiner par-dessus la 3D : longueur de chaque mur (près du plafond, contre la face intérieure) et,
 * sur le mur regardé, largeur de chaque module (au-dessus du comptoir pour le bas, sous les armoires du haut) et
 * de chaque ouverture. Les étiquettes sont en pieds-pouces.
 */
export function cotesScene(scene: ConfigScene, choix: Choix | null, regard: Regard): Cote[] {
  const c = completerChoix(scene, choix);
  const out: Cote[] = [];
  const P = scene.plafond;
  const regarde = murRegarde(scene, c, regard);
  let hauteurs = new Map<string, [number, number]>();
  try { hauteurs = hauteursParModule(construireBoites(scene, c)); } catch { /* cotes des murs seulement */ }
  for (const { mur: m } of mursActifs(scene, c)) {
    let g;
    try { g = geometrieMur(m); } catch { continue; }
    if ((m.z1 ?? P) <= 1) continue;
    const z = Math.min(P, m.z1 ?? P) - 5;
    const pt = (s: number, t: number, zz: number): Point3 => [m.de[0] + g.u[0] * s + g.n[0] * t, m.de[1] + g.u[1] * s + g.n[1] * t, zz];
    out.push({ a: pt(0, 1.5, z), b: pt(g.L, 1.5, z), texte: piPo(g.L), genre: "mur" });
    if (m.id !== regarde) continue;
    for (const o of m.ouvertures ?? []) {
      const zz = Math.min(z - 6, (o.allege ?? 0) + o.hauteur + 3);
      out.push({ a: pt(o.debut, 2, zz), b: pt(o.debut + o.largeur, 2, zz), texte: piPo(o.largeur), genre: "ouverture" });
    }
  }
  if (regarde) {
    const m = mursActifs(scene, c).find((x) => x.mur.id === regarde)!.mur;
    const g = geometrieMur(m);
    for (const { module: mod } of modulesActifs(scene, c)) {
      const r = mod as Obj;
      if (r.mur !== regarde || mod.type === "dosseret" || typeof r.de !== "number" || typeof r.a !== "number") continue;
      const h = mod.id ? hauteurs.get(mod.id) : undefined;
      const t = ((r.decalage as number | undefined) ?? 0) + ((r.profondeur as number | undefined) ?? profondeurDefaut(mod.type)) + 1;
      // bas : au-dessus du comptoir ; haut (bas de la boîte au-dessus de 40 po) : sous l'armoire
      const zz = h ? (h[0] > 40 ? h[0] - 3 : h[1] + 3) : 40;
      const pt = (s: number): Point3 => [m.de[0] + g.u[0] * s + g.n[0] * t, m.de[1] + g.u[1] * s + g.n[1] * t, zz];
      out.push({ a: pt(r.de), b: pt(r.a as number), texte: piPo((r.a as number) - r.de), genre: "module" });
    }
  }
  return out;
}

/** Contour (12 arêtes) de l'élément choisi, pour le montrer dans la 3D. */
export function contourCible(scene: ConfigScene, choix: Choix | null, cible: Cible | null): Cote[] {
  if (!cible || cible.genre === "plafond") return [];
  const c = completerChoix(scene, choix);
  let eb: ReturnType<typeof englobante> = null;
  if (cible.genre === "module") {
    try { eb = englobante(construireBoites(scene, c).filter((b) => b.module === cible.id)); } catch { return []; }
  } else if (cible.genre === "objet") {
    const mo = trouverModule(scene, c, cible.id);
    const q = positionsDe(mo)?.[cible.index];
    if (!mo || !q) return [];
    const p = centreObjet(mo.type, q);
    try {
      eb = englobante(construireBoites(scene, c).filter((b) => b.module === cible.id && Math.hypot(b.x + b.w / 2 - p[0], b.y + b.d / 2 - p[1]) < 3));
    } catch { return []; }
  } else {
    const m = mursActifs(scene, c).find((x) => x.mur.id === (cible.genre === "mur" ? cible.id : cible.mur))?.mur;
    if (!m) return [];
    let g;
    try { g = geometrieMur(m); } catch { return []; }
    const ep = m.epaisseur ?? DEFAUTS.epaisseurMur;
    let s0 = 0, s1 = g.L, z0 = m.z0 ?? 0, z1 = m.z1 ?? scene.plafond;
    if (cible.genre === "ouverture") {
      const o = m.ouvertures?.[cible.index];
      if (!o) return [];
      s0 = o.debut; s1 = o.debut + o.largeur; z0 = o.allege ?? 0; z1 = z0 + o.hauteur;
    }
    const pts = [[s0, 0], [s1, 0], [s0, -ep], [s1, -ep]].map(([s, t]) => [m.de[0] + g.u[0] * s + g.n[0] * t, m.de[1] + g.u[1] * s + g.n[1] * t]);
    eb = { x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), y1: Math.max(...pts.map((p) => p[1])), z0, z1 };
  }
  if (!eb) return [];
  const { x0, x1, y0, y1, z0, z1 } = eb;
  const coins: Point3[] = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const aretes = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  return aretes.map(([i, j]) => ({ a: coins[i], b: coins[j], texte: "", genre: "contour" as const }));
}

/** Repère d'un module le long de son mur (glisser-déposer) : début du mur, direction, longueur du mur. */
export function axeDuMur(scene: ConfigScene, murId: string): { de: [number, number]; u: [number, number]; n: [number, number]; L: number } | null {
  const m = trouverMur(scene, murId);
  if (!m) return null;
  try { const g = geometrieMur(m); return { de: m.de, u: g.u, n: g.n, L: g.L }; } catch { return null; }
}

/** Description lisible d'un élément (étiquette de l'app MCP, demande à Claude) : nom, mur, dimensions et position. */
export function descriptionCible(scene: ConfigScene, choix: Choix | null, c: Cible): string {
  const champs = champsDe(scene, choix, c);
  let ou = "";
  if (c.genre === "objet") ou = " (une seule pièce de la rangée)";
  if (c.genre === "module") { const r = trouverModule(scene, choix, c.id) as Obj | null; if (typeof r?.mur === "string") ou = ` sur le mur « ${r.mur} »`; }
  return `${libelleCible(scene, c)}${ou} : ${champs.map((x) => `${x.libelle.toLowerCase()} ${poTexte(x.valeur)}`).join(", ")}`;
}

/**
 * Message envoyé dans la conversation par l'app MCP (« Demander à Claude ») : configurateur, élément visé (id,
 * dimensions, position), la demande en mots et, après un glisser, les opérations proposées. Claude applique avec
 * configurateur_modifier puis vérifie avec configurateur_apercu.
 */
export function demandeClaude(o: { id: string; titre: string; version: number; scene: ConfigScene; choix: Choix | null; cible: Cible; texte: string; proposition?: { operations: Operation[]; resume: string[] } | null }): string {
  const ref = o.cible.genre === "objet" ? `objet ${o.cible.index} (positions[${o.cible.index}]) du module « ${o.cible.id} »` : o.cible.genre === "module" ? `module id « ${o.cible.id} »` : o.cible.genre === "mur" ? `mur id « ${o.cible.id} »` : o.cible.genre === "ouverture" ? `ouverture index ${o.cible.index} du mur « ${o.cible.mur} »` : "plafond";
  const lignes = [
    `Demande sur le configurateur « ${o.titre} » (id ${o.id}, version ${o.version}).`,
    `Élément : ${ref}. ${descriptionCible(o.scene, o.choix, o.cible)}.`,
  ];
  if (o.proposition?.operations.length) {
    lignes.push(`Déplacé à la main dans la 3D : ${o.proposition.resume.join(" ; ")}.`);
    lignes.push(`Opérations proposées : ${JSON.stringify(o.proposition.operations)}`);
  }
  if (o.texte.trim()) lignes.push(`Demande : ${o.texte.trim()}`);
  lignes.push("Fais la modification avec configurateur_modifier (positions en po depuis le début du mur), vérifie avec configurateur_apercu, puis montre-moi le résultat.");
  return lignes.join("\n");
}
