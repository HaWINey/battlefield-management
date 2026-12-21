/**
 * Validation d'une scène : format (zod) + règles métier. Refus à l'enregistrement si :
 *  - un objet dépasse le plafond ou passe sous le plancher (sauf un escalier qui descend, une cage) ;
 *  - une ouverture déborde de son mur ;
 *  - deux modules se chevauchent ;
 *  - une variante référence un mur ou un module inexistant ;
 * et avertissement (pas un refus) si un dégagement est trop étroit (îlot < 36 po, passage < 32 po).
 *
 * Les combinaisons vérifiées : les choix par défaut, puis chaque variante de chaque zone avec les autres zones
 * à leur défaut. Module PUR.
 */

import { z, type ZodIssue } from "zod";
import { construireBoites, modulesActifs, mursActifs } from "../build";
import { geometrieMur } from "../build/modules";
import { ErreurScene, type Boite } from "../build/types";
import { choixParDefaut, configSceneSchema, ROLES_FINIS, tousLesMurs, type Choix, type ConfigScene } from "./schema";
import { problemesChoix, problemesDefauts } from "./regles";

export interface ResultatValidation {
  ok: boolean;
  erreurs: string[];
  avertissements: string[];
  scene?: ConfigScene;
}

export const DEGAGEMENT_ILOT = 36;
export const LARGEUR_PASSAGE = 32;
const TOL = 0.25;

/** Une entrée du catalogue, pour vérifier les clés de finis (facultatif). */
export interface CleCatalogue { famille: string; cle: string }

function cheminTexte(p: (string | number)[]): string {
  return p.map((x, i) => (typeof x === "number" ? `[${x}]` : i === 0 ? x : `.${x}`)).join("") || "(racine)";
}

/** Erreurs zod lisibles : dans une union de modules, garder la branche du bon type. */
function aplatir(issue: ZodIssue): ZodIssue[] {
  if (issue.code !== "invalid_union") return [issue];
  const branches = issue.unionErrors
    .map((e) => e.issues)
    .filter((iss) => !iss.some((i) => i.path[i.path.length - 1] === "type" && (i.code === "invalid_literal")));
  if (!branches.length) {
    return [{ ...issue, message: "type de module inconnu" } as ZodIssue];
  }
  branches.sort((a, b) => a.length - b.length);
  return branches[0].flatMap(aplatir);
}

export function messagesZod(err: z.ZodError): string[] {
  const out = new Set<string>();
  for (const i of err.issues.flatMap(aplatir)) {
    let msg = i.message;
    if (i.code === "unrecognized_keys") msg = `clé(s) inconnue(s) : ${i.keys.join(", ")}`;
    else if (i.code === "invalid_type") msg = i.received === "undefined" ? "champ obligatoire manquant" : `type attendu ${i.expected}, reçu ${i.received}`;
    out.add(`${cheminTexte(i.path)} : ${msg}`);
  }
  return [...out].slice(0, 30);
}

const GENRES_SOLIDES = new Set(["caisson", "haut", "colonne", "lv", "electro", "comptoir"]);

function chevauche(a: Boite, b: Boite): boolean {
  if (a.rot || b.rot) return false;
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.d, b.y + b.d) - Math.max(a.y, b.y);
  const oz = Math.min(a.z + a.h, b.z + b.h) - Math.max(a.z, b.z);
  return ox > TOL && oy > TOL && oz > TOL;
}

/** Combinaisons de choix à vérifier. */
export function combinaisons(scene: ConfigScene): Choix[] {
  const def = choixParDefaut(scene);
  const out: Choix[] = [def];
  for (const zne of scene.zones) {
    for (const v of zne.variantes ?? []) {
      if (v.id === def.variantes[zne.id]) continue;
      out.push({ variantes: { ...def.variantes, [zne.id]: v.id }, finis: def.finis });
    }
  }
  return out;
}

function nomModule(b: Boite): string {
  return b.module ?? "?";
}

/** Valide une scène (objet JSON quelconque). */
export function validerScene(entree: unknown, opts: { catalogue?: CleCatalogue[] } = {}): ResultatValidation {
  const parse = configSceneSchema.safeParse(entree);
  if (!parse.success) return { ok: false, erreurs: messagesZod(parse.error), avertissements: [] };
  const scene = parse.data;
  const erreurs = new Set<string>();
  const avert = new Set<string>();

  // ---- identifiants
  const doublons = (noms: string[], quoi: string) => {
    const vus = new Set<string>();
    for (const n of noms) { if (vus.has(n)) erreurs.add(`${quoi} en double : « ${n} ».`); vus.add(n); }
  };
  doublons(scene.murs.map((m) => m.id), "Identifiant de mur");
  doublons(scene.zones.map((z) => z.id), "Identifiant de zone");
  doublons(scene.pieces.map((p) => p.id), "Identifiant de pièce");
  doublons(scene.vues.map((v) => v.id), "Identifiant de vue");
  // page client : vue de départ et menu
  if (scene.client.vueDepart) {
    const v = scene.vues.find((x) => x.id === scene.client.vueDepart);
    if (!v) erreurs.add(`Vue de départ du client « ${scene.client.vueDepart} » introuvable (vues : ${scene.vues.map((x) => x.id).join(", ") || "aucune"}).`);
    else if (v.visibleClient === false) erreurs.add(`Vue de départ du client « ${v.id} » : cette vue est cachée au client.`);
  }
  doublons((scene.client.sections ?? []).map((x) => x.id), "Section du menu client");
  if (scene.client.sections?.length && scene.client.sections.every((x) => x.masquee)) avert.add("Toutes les sections du menu client sont masquées : le client ne peut rien choisir.");
  const idsModules: string[] = [];
  const collecter = (mods: { id?: string }[]) => mods.forEach((m) => m.id && idsModules.push(m.id));
  collecter(scene.elementsFixes);
  for (const zne of scene.zones) {
    doublons((zne.variantes ?? []).map((v) => v.id), `Variante de la zone « ${zne.id} »`);
    collecter(zne.base ?? []);
    if (zne.defaut && !(zne.variantes ?? []).some((v) => v.id === zne.defaut)) erreurs.add(`Zone « ${zne.id} » : la variante par défaut « ${zne.defaut} » n'existe pas.`);
    if ((zne.variantes ?? []).filter(() => zne.visibleClient).length > 9) avert.add(`Zone « ${zne.id} » : plus de 9 variantes offertes au client, c'est beaucoup.`);
    // les modules d'une variante peuvent reprendre les mêmes id d'une variante à l'autre ; pas avec la base
    const base = new Set((zne.base ?? []).map((m) => m.id).filter(Boolean));
    for (const v of zne.variantes ?? []) {
      const ids = v.modules.map((m) => m.id).filter((x): x is string => !!x);
      doublons(ids, `Module de la variante « ${zne.id}/${v.id} »`);
      for (const i of ids) if (base.has(i)) erreurs.add(`Module « ${i} » : présent dans la base ET dans la variante « ${zne.id}/${v.id} ».`);
    }
  }
  doublons(idsModules, "Identifiant de module");

  // ---- finis
  if (opts.catalogue) {
    const peintures = new Set(opts.catalogue.filter((c) => c.famille === "peinture").map((c) => c.cle));
    for (const m of tousLesMurs(scene)) if (m.couleur && !peintures.has(m.couleur)) erreurs.add(`Mur « ${m.id} » : la couleur « ${m.couleur} » n'existe pas dans le catalogue « peinture ».`);
  }
  const accents = [...scene.murs, ...scene.zones.flatMap((z) => (z.variantes ?? []).flatMap((v) => v.murs ?? []))].filter((m) => m.accent);
  if (accents.length && !scene.finis.mursAccent) avert.add(`Mur(s) d'accent (${accents.map((m) => m.id).join(", ")}) sans rôle « mursAccent » : ils prennent la couleur des murs (ajouter fini.role mursAccent).`);
  for (const [role, f] of Object.entries(scene.finis)) {
    if (!(ROLES_FINIS as readonly string[]).includes(role)) continue;
    if (f.offerts && !f.offerts.includes(f.defaut)) erreurs.add(`Fini « ${role} » : la valeur par défaut « ${f.defaut} » n'est pas dans les finis offerts.`);
    if (opts.catalogue) {
      const cles = new Set(opts.catalogue.filter((c) => c.famille === f.catalogue).map((c) => c.cle));
      for (const c of [f.defaut, ...(f.offerts ?? [])]) if (!cles.has(c)) erreurs.add(`Fini « ${role} » : « ${c} » n'existe pas dans le catalogue « ${f.catalogue} ».`);
    }
  }

  // ---- règles (scene/regles.ts) sur les valeurs par défaut : format × pose de céramique…
  for (const p of problemesDefauts(scene)) (p.niveau === "erreur" ? erreurs : avert).add(p.message);

  // ---- combinaisons
  for (const choix of combinaisons(scene)) {
    const libelle = Object.entries(choix.variantes).map(([z, v]) => `${z}=${v}`).join(", ");
    // ouvertures
    for (const { mur } of mursActifs(scene, choix)) {
      let L: number;
      try { L = geometrieMur(mur).L; } catch (e) { erreurs.add((e as Error).message); continue; }
      const z1 = mur.z1 ?? scene.plafond;
      (mur.ouvertures ?? []).forEach((o, i) => {
        if (o.debut + o.largeur > L + 0.01) erreurs.add(`Mur « ${mur.id} », ouverture ${i + 1} : elle déborde du mur (${o.debut} + ${o.largeur} > ${round(L)} po).`);
        if ((o.allege ?? 0) + o.hauteur > z1 + 0.01) erreurs.add(`Mur « ${mur.id} », ouverture ${i + 1} : elle dépasse le haut du mur (${(o.allege ?? 0) + o.hauteur} > ${z1} po).`);
        if ((o.type === "passage" || o.type === "porte") && o.largeur < LARGEUR_PASSAGE) avert.add(`Mur « ${mur.id} » : passage étroit (${o.largeur} po, moins de ${LARGEUR_PASSAGE} po).`);
      });
      if (z1 > scene.plafond + 0.01) erreurs.add(`Mur « ${mur.id} » : il dépasse le plafond (${z1} > ${scene.plafond} po).`);
    }
    let boites: Boite[];
    try {
      boites = construireBoites(scene, choix);
      // règles (scene/regles.ts) : porte vitrée en bas, carrousel trop peu profond, coin mal résolu, cuisson sans hotte…
      for (const p of problemesChoix(scene, choix)) (p.niveau === "erreur" ? erreurs : avert).add(p.message);
    } catch (e) {
      if (e instanceof ErreurScene) { erreurs.add(e.message); continue; }
      throw e;
    }
    for (const b of boites) {
      if (b.z + b.h > scene.plafond + 0.01 && !b.marcheMonte) erreurs.add(`« ${nomModule(b)} »${b.zone ? ` (zone ${b.zone})` : ""} dépasse le plafond : haut à ${round(b.z + b.h)} po, plafond à ${scene.plafond} po.`);
      if (b.z < -1.01 && !b.sousPlancher) erreurs.add(`« ${nomModule(b)} » passe sous le plancher (bas à ${round(b.z)} po).`);
    }
    // chevauchements entre modules différents
    const solides = boites.filter((b) => GENRES_SOLIDES.has(b.k) && b.module !== undefined);
    const actifs = modulesActifs(scene, choix);
    for (let i = 0; i < solides.length; i++) {
      for (let j = i + 1; j < solides.length; j++) {
        const a = solides[i], b = solides[j];
        if (a.module === b.module) continue;
        if (chevauche(a, b)) erreurs.add(`Les modules « ${a.module} » et « ${b.module} » se chevauchent (choix : ${libelle || "par défaut"}).`);
      }
    }
    // dégagements autour des îlots
    for (const a of actifs) {
      if (a.module.type !== "ilot" && a.module.type !== "peninsule") continue;
      const idI = a.module.id ?? a.chemin;
      const bi = boites.filter((b) => b.module === idI);
      if (!bi.length) continue;
      const e = emprise(bi);
      for (const b of boites) {
        if (b.module === idI || !GENRES_SOLIDES.has(b.k) || b.rot || b.z >= 40) continue; // on passe sous les armoires du haut
        const ex = Math.max(e.x0 - (b.x + b.w), b.x - e.x1);
        const ey = Math.max(e.y0 - (b.y + b.d), b.y - e.y1);
        let gap: number | null = null;
        if (ex > 0 && ey < 0) gap = ex;
        else if (ey > 0 && ex < 0) gap = ey;
        if (gap !== null && gap < DEGAGEMENT_ILOT - 0.01) avert.add(`Dégagement de ${round(gap)} po entre « ${idI} » et « ${b.module} » (moins de ${DEGAGEMENT_ILOT} po).`);
      }
    }
  }

  const e = [...erreurs];
  return { ok: e.length === 0, erreurs: e.slice(0, 40), avertissements: [...avert].slice(0, 40), scene: e.length ? undefined : scene };
}

function emprise(bs: Boite[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of bs) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.d); }
  return { x0, y0, x1, y1 };
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}
