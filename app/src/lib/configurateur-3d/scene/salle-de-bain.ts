/**
 * Salle de bain (C7) : choix résolus (douche, bain, vanité, toilette, accessoires, robinetterie), pertinence des
 * options selon les modules présents, largeur de la vanité choisie. Module PUR (aucun three.js).
 *
 * - Une scène est une « salle de bain » si elle a une douche, un bain ou une vanité-meuble (module `vanite` avec
 *   `meuble`) : le menu du client prend alors les sections Douche, Céramique de la douche, Bain, Vanité, Toilette et
 *   accessoires, Murs et plancher (scene/menu-client.ts).
 * - Un style de salle de bain non offert vaut sa valeur par défaut du registre (dessin sans choix).
 * - Largeur de la vanité (largeurVanite) : « origine » = celle du plan ; sinon la vanité garde son CENTRE et prend la
 *   largeur choisie. Appliqué par build/modulesActifs : boîtes, métré, règles et devis voient la même largeur.
 */

import type { Choix, ConfigScene, Materiau, Module } from "./schema";
import { STYLES, type CleStyle } from "./styles";
import { FINIS_ROBINETTERIE } from "./salle-de-bain-liste";

/** Styles de la salle de bain (groupe « sdb » et céramique de la douche). */
export const CLES_SDB: readonly CleStyle[] = [
  "entreeDouche", "porteDouche", "drainDouche", "nicheDouche", "hauteurNiche", "carrelageNiche", "bancDouche",
  "formatCeramiqueDouche", "poseCeramiqueDouche", "jointCeramiqueDouche", "largeurJointCeramiqueDouche", "finiCeramiqueDouche",
  "formatPlancherDouche", "posePlancherDouche", "jointPlancherDouche", "largeurJointPlancherDouche",
  "styleBain", "typeVanite", "largeurVanite", "vasqueVanite", "miroirVanite", "luminaireVanite", "typeToilette", "accessoiresSdb", "finiRobinetterie",
];

/** Choix de la salle de bain, résolus (valeur du client, sinon défaut de la scène, sinon du registre). */
export interface ChoixSdb {
  entree: string; porte: string; drain: string; niche: string; hauteurNiche: number; carrelageNiche: string; banc: string;
  bain: string; typeVanite: string; largeurVanite: string; vasque: string; miroir: string; luminaire: string;
  toilette: string; accessoires: string;
  /** Matériau de la robinetterie et de la quincaillerie. */
  metal: Materiau;
  /** La scène offre au moins un style de salle de bain (dessins détaillés de la toilette). */
  offert: boolean;
}

/** Valeur d'un style : choix du client si offert, sinon défaut de la scène, sinon du registre. */
export function valeurSdb(scene: Pick<ConfigScene, "styles">, choix: Partial<Choix> | null | undefined, k: CleStyle): string {
  const st = scene.styles?.[k];
  const v = st ? choix?.styles?.[k] ?? st.defaut : STYLES[k].defaut;
  return STYLES[k].valeurs.some((x) => x.cle === v) ? v : STYLES[k].defaut;
}

export function choixSdb(scene: Pick<ConfigScene, "styles">, choix: Partial<Choix> | null | undefined): ChoixSdb {
  const v = (k: CleStyle) => valeurSdb(scene, choix, k);
  const fini = FINIS_ROBINETTERIE.find((f) => f.cle === v("finiRobinetterie")) ?? FINIS_ROBINETTERIE[0];
  return {
    entree: v("entreeDouche"), porte: v("porteDouche"), drain: v("drainDouche"), niche: v("nicheDouche"), hauteurNiche: Number(v("hauteurNiche")) || 44,
    carrelageNiche: v("carrelageNiche"), banc: v("bancDouche"), bain: v("styleBain"), typeVanite: v("typeVanite"), largeurVanite: v("largeurVanite"),
    vasque: v("vasqueVanite"), miroir: v("miroirVanite"), luminaire: v("luminaireVanite"), toilette: v("typeToilette"), accessoires: v("accessoiresSdb"),
    metal: fini.materiau as Materiau,
    offert: CLES_SDB.some((k) => !!scene.styles?.[k]),
  };
}

/** Tous les modules de la scène (éléments fixes, bases et toutes les variantes). */
export function tousLesModules(scene: Pick<ConfigScene, "elementsFixes" | "zones">): Module[] {
  return [...scene.elementsFixes, ...scene.zones.flatMap((z) => [...(z.base ?? []), ...(z.variantes ?? []).flatMap((v) => v.modules)])];
}

const estVaniteMeuble = (m: Module) => m.type === "vanite" && !!m.meuble;

/** La scène est une salle de bain (douche, bain ou vanité-meuble). */
export function estSalleDeBain(scene: Pick<ConfigScene, "elementsFixes" | "zones">): boolean {
  return tousLesModules(scene).some((m) => m.type === "douche" || m.type === "bain" || estVaniteMeuble(m));
}

/**
 * Styles de salle de bain qui ont un objet avec ces modules (une douche pour les options de douche, une vanité-meuble
 * pour celles de la vanité…). Sert à cacher au client ce qui ne s'applique pas (bain choisi : pas d'options de douche).
 */
export function stylesSdbPertinents(modules: Module[]): Set<CleStyle> {
  const douche = modules.some((m) => m.type === "douche");
  const bain = modules.some((m) => m.type === "bain");
  const vanite = modules.some(estVaniteMeuble);
  const toilette = modules.some((m) => m.type === "toilette");
  const accessoires = modules.some((m) => m.type === "accessoiresSdb");
  const out = new Set<CleStyle>();
  const ajouter = (ok: boolean, ...k: CleStyle[]) => { if (ok) for (const x of k) out.add(x); };
  ajouter(douche, "entreeDouche", "porteDouche", "drainDouche", "nicheDouche", "hauteurNiche", "carrelageNiche", "bancDouche",
    "formatPlancherDouche", "posePlancherDouche", "jointPlancherDouche", "largeurJointPlancherDouche");
  // murs carrelés : douche, ou bain encastré (le style du bain décide ; on garde les options si un bain est là)
  ajouter(douche || bain, "formatCeramiqueDouche", "poseCeramiqueDouche", "jointCeramiqueDouche", "largeurJointCeramiqueDouche", "finiCeramiqueDouche");
  ajouter(bain, "styleBain");
  ajouter(vanite, "typeVanite", "largeurVanite", "vasqueVanite", "miroirVanite", "luminaireVanite");
  ajouter(toilette && (douche || bain || vanite), "typeToilette");
  ajouter(accessoires, "accessoiresSdb");
  ajouter(douche || bain || vanite || accessoires, "finiRobinetterie");
  return out;
}

/** Largeur effective d'une vanité (po) : choisie, sinon celle du plan. */
export function largeurVaniteEffective(m: Module, sdb: Pick<ChoixSdb, "largeurVanite">): number {
  const r = m as { de?: number; a?: number; w?: number; d?: number; face?: string };
  const plan = typeof r.de === "number" && typeof r.a === "number" ? r.a - r.de : r.face === "x+" || r.face === "x-" ? r.d ?? 0 : r.w ?? 0;
  if (!estVaniteMeuble(m) || sdb.largeurVanite === "origine") return plan;
  return Number(sdb.largeurVanite) || plan;
}

/**
 * Modules ajustés selon les choix de salle de bain (largeur de la vanité). Mêmes objets si rien ne change ; jamais de
 * mutation de la scène.
 */
export function ajusterSdb<T extends { module: Module }>(scene: Pick<ConfigScene, "styles">, choix: Partial<Choix> | null | undefined, actifs: T[]): T[] {
  if (!scene.styles?.largeurVanite) return actifs;
  const sdb = choixSdb(scene, choix);
  if (sdb.largeurVanite === "origine") return actifs;
  return actifs.map((a) => {
    const m = a.module;
    if (m.type !== "vanite" || !m.meuble) return a;
    const w = largeurVaniteEffective(m, sdb);
    const r = m as Module & { de?: number; a?: number; x?: number; y?: number; w?: number; d?: number; face?: string };
    if (typeof r.de === "number" && typeof r.a === "number") {
      const c = (r.de + r.a) / 2;
      return { ...a, module: { ...m, de: c - w / 2, a: c + w / 2 } as Module };
    }
    if (typeof r.x === "number" && typeof r.y === "number" && typeof r.w === "number" && typeof r.d === "number") {
      const lateralY = r.face === "x+" || r.face === "x-";
      return lateralY
        ? { ...a, module: { ...m, y: r.y + r.d / 2 - w / 2, d: w } as Module }
        : { ...a, module: { ...m, x: r.x + r.w / 2 - w / 2, w } as Module };
    }
    return a;
  });
}
