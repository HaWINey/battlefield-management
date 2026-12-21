/**
 * Évier, robinet et électroménagers choisis par le client (styles typeEvier, poseEvier, couleurEvier, styleRobinet,
 * finiRobinet, finiElectros) : valeurs effectives, ce que la page client montre, textes du récapitulatif et du devis.
 * Module PUR.
 *
 * Un module « evier » est TOUJOURS une vraie cuve découpée dans le comptoir (build/evier.ts) : sans style d'évier offert,
 * évier simple, sous le comptoir, en inox ; les styles offerts ne changent que le type, la pose et la couleur.
 * Rétrocompatibilité ailleurs : style NON offert = rendu d'avant (robinet col de cygne au fini des poignées, électros
 * en inox, lave-vaisselle habillé comme les armoires).
 */

import type { Choix, ConfigScene, Materiau, Module } from "./schema";
import { STYLES, type CleStyle } from "./styles";
import { COULEURS_EVIER, FINIS_ROBINET, type FiniElectros, type StyleRobinet, type TypeEvier } from "./equipements-liste";

export const CLES_EVIER: readonly CleStyle[] = ["typeEvier", "poseEvier", "couleurEvier"];
export const CLES_ROBINET: readonly CleStyle[] = ["styleRobinet", "finiRobinet"];

const offert = (scene: Pick<ConfigScene, "styles">, k: CleStyle) => !!scene.styles?.[k];
/** Valeur d'un style : choisie, sinon défaut de la scène, sinon défaut du registre. */
function valeur(scene: Pick<ConfigScene, "styles">, choix: Partial<Choix> | null | undefined, k: CleStyle): string {
  const v = choix?.styles?.[k];
  if (v && STYLES[k].valeurs.some((x) => x.cle === v)) return v;
  return scene.styles?.[k]?.defaut ?? STYLES[k].defaut;
}

export interface EvierResolu { type: TypeEvier; pose: "sousComptoir" | "rebord"; couleur: string; materiau: Materiau }
export interface RobinetResolu { style: StyleRobinet; fini: string; materiau: Materiau }

/** Évier modélisé (cuve découpée), toujours : valeurs choisies si les styles sont offerts, sinon simple, sous le comptoir, inox. */
export function evierDe(scene: Pick<ConfigScene, "styles">, choix?: Partial<Choix> | null): EvierResolu {
  const type = valeur(scene, choix, "typeEvier") as TypeEvier;
  const couleur = valeur(scene, choix, "couleurEvier");
  return {
    type,
    pose: type === "tablier" ? "sousComptoir" : (valeur(scene, choix, "poseEvier") as EvierResolu["pose"]),
    couleur,
    materiau: (COULEURS_EVIER.find((c) => c.cle === couleur)?.materiau ?? "inox") as Materiau,
  };
}

/** Robinet choisi : null = robinet d'origine (col de cygne au fini des poignées). */
export function robinetDe(scene: Pick<ConfigScene, "styles">, choix?: Partial<Choix> | null): RobinetResolu | null {
  if (!CLES_ROBINET.some((k) => offert(scene, k))) return null;
  const style = (offert(scene, "styleRobinet") ? valeur(scene, choix, "styleRobinet") : "colDeCygne") as StyleRobinet;
  const fini = offert(scene, "finiRobinet") ? valeur(scene, choix, "finiRobinet") : "poignees";
  return { style, fini, materiau: (FINIS_ROBINET.find((f) => f.cle === fini)?.materiau ?? "poignees") as Materiau };
}

/** Fini des électroménagers : null = rendu d'avant (inox, lave-vaisselle habillé). */
export function finiElectrosDe(scene: Pick<ConfigScene, "styles">, choix?: Partial<Choix> | null): FiniElectros | null {
  return offert(scene, "finiElectros") ? (valeur(scene, choix, "finiElectros") as FiniElectros) : null;
}

export interface Integres {
  /** Frigo encastré habillé de panneaux d'armoire. */
  frigo: boolean;
  /** Lave-vaisselle habillé comme les armoires (sinon : façade d'appareil). */
  laveVaisselle: boolean;
  /** Fini des appareils non intégrés (null = inox, rendu d'avant). */
  fini: FiniElectros | null;
}

/**
 * Frigo et lave-vaisselle intégrés, chacun à part (styles frigoIntegre et laveVaisselleIntegre). Non offerts : comme
 * avant (fini « panneauIntegre » = les deux intégrés ; sans fini offert, lave-vaisselle habillé et frigo en inox).
 */
export function integresDe(scene: Pick<ConfigScene, "styles">, choix?: Partial<Choix> | null): Integres {
  const fe = finiElectrosDe(scene, choix);
  const ancien = fe === "panneauIntegre";
  return {
    frigo: offert(scene, "frigoIntegre") ? valeur(scene, choix, "frigoIntegre") === "oui" : ancien,
    laveVaisselle: offert(scene, "laveVaisselleIntegre") ? valeur(scene, choix, "laveVaisselleIntegre") === "oui" : fe === null || ancien,
    fini: fe && fe !== "panneauIntegre" ? fe : null,
  };
}

/** Matériau du corps d'un électroménager selon le fini (panneau intégré : `armoires`, la couleur des armoires). */
export function materiauElectro(fini: FiniElectros | null | undefined, armoires: Materiau): Materiau {
  switch (fini) {
    case "noir": return "noirMat";
    case "blanc": return "blanc";
    case "panneauIntegre": return armoires;
    default: return "inox";
  }
}

const ELECTROS: Module["type"][] = ["frigoEncastre", "laveVaisselle", "cuisiniere", "plaqueEtFour"];

export interface EquipementsClient {
  surface: "evier" | "robinet" | "electros";
  titre: string;
  styles: CleStyle[];
}

/**
 * Ce que la page client montre (sections « Évier et robinet » et « Électroménagers ») : seulement les styles offerts
 * et seulement si le plan a un évier (ou des électros). La pose est cachée pour un évier à tablier.
 */
export function equipementsClient(scene: ConfigScene, choix: Partial<Choix> | null, modules: Module[], offerts: CleStyle[]): EquipementsClient[] {
  const aEvier = modules.some((m) => m.type === "evier");
  const aElectros = modules.some((m) => ELECTROS.includes(m.type));
  const tablier = valeur(scene, choix, "typeEvier") === "tablier";
  const liste = (cles: readonly CleStyle[]) => cles.filter((k) => offerts.includes(k) && !(k === "poseEvier" && tablier));
  const out: EquipementsClient[] = [];
  if (aEvier) {
    out.push({ surface: "evier", titre: "Évier", styles: liste(CLES_EVIER) });
    out.push({ surface: "robinet", titre: "Robinet", styles: liste(CLES_ROBINET) });
  }
  const aFrigo = modules.some((m) => m.type === "frigoEncastre"), aLv = modules.some((m) => m.type === "laveVaisselle");
  if (aElectros) out.push({ surface: "electros", titre: "Électroménagers", styles: liste(["finiElectros", ...(aFrigo ? ["frigoIntegre" as const] : []), ...(aLv ? ["laveVaisselleIntegre" as const] : [])]) });
  return out.filter((g) => g.styles.length > 0);
}

const nom = (k: CleStyle, v: string) => STYLES[k].valeurs.find((x) => x.cle === v)?.nom ?? v;
const bas = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * Lignes lisibles (récapitulatif, planche, devis) : « Évier : à tablier (façade apparente), granit noir »,
 * « Robinet : commercial à ressort, noir mat », « Électroménagers : panneau intégré (comme les armoires) ».
 * Rien pour ce qui n'est pas offert ni dans le plan.
 */
export function texteEquipements(scene: ConfigScene, choix: Partial<Choix> | null, modules: Module[]): { lignes: { surface: "evier" | "robinet" | "electros"; texte: string }[]; cles: CleStyle[] } {
  const lignes: { surface: "evier" | "robinet" | "electros"; texte: string }[] = [];
  const cles: CleStyle[] = [];
  const aEvier = modules.some((m) => m.type === "evier");
  // texte seulement si un style d'évier est offert (sinon rien de choisi : pas de ligne au récapitulatif)
  const e = aEvier && CLES_EVIER.some((k) => offert(scene, k)) ? evierDe(scene, choix) : null;
  if (e) {
    const d = [bas(nom("typeEvier", e.type))];
    if (e.type !== "tablier") d.push(bas(nom("poseEvier", e.pose)));
    d.push(bas(nom("couleurEvier", e.couleur)));
    lignes.push({ surface: "evier", texte: `Évier : ${d.join(", ")}` });
    cles.push(...CLES_EVIER.filter((k) => offert(scene, k)));
  }
  const r = aEvier ? robinetDe(scene, choix) : null;
  if (r) {
    lignes.push({ surface: "robinet", texte: `Robinet : ${bas(nom("styleRobinet", r.style))}, ${r.fini === "poignees" ? "fini des poignées" : bas(nom("finiRobinet", r.fini))}` });
    cles.push(...CLES_ROBINET.filter((k) => offert(scene, k)));
  }
  const f = modules.some((m) => ELECTROS.includes(m.type)) ? finiElectrosDe(scene, choix) : null;
  if (f) {
    lignes.push({ surface: "electros", texte: `Électroménagers : ${bas(nom("finiElectros", f))}` });
    cles.push("finiElectros");
  }
  for (const [k, type, quoi] of [["frigoIntegre", "frigoEncastre", "Frigo"], ["laveVaisselleIntegre", "laveVaisselle", "Lave-vaisselle"]] as const) {
    if (!offert(scene, k) || !modules.some((m) => m.type === type)) continue;
    lignes.push({ surface: "electros", texte: `${quoi} : ${bas(nom(k, valeur(scene, choix, k)))}` });
    cles.push(k);
  }
  return { lignes, cles };
}
