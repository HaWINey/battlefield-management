/**
 * GADGETS DE CUISINE (lot 3, section G du plan PLAN-LOT3.md) — logique PURE : où ils vont, ce qu'ils demandent
 * (règles), ce qu'ils coûtent en travail (métré, devis du plombier / électricien / ébéniste) et comment on les pose.
 *
 * Accessoires d'un module (style « non / oui » offert au client, scene/gadgets-liste.ts) :
 *  - potFiller : robinet de remplissage au mur, centré derrière la cuisinière ou la plaque posée contre un mur ;
 *  - prisesIlot : 2 ou 3 prises escamotables dans le comptoir de l'îlot (ou de la péninsule), qui se lèvent au toucher ;
 *  - tiroirRecharge : prises USB et appareils dans le 1er tiroir de l'îlot (sinon du 1er bas à tiroir) ;
 *  - robinetSansContact, robinetAppoint (eau filtrée / bouillante), savon, broyeur, evierAtelier : autour de l'évier
 *    (évier atelier : 30 po au moins) ;
 *  - barrePrises : barre de prises sous les armoires du haut posées au-dessus du comptoir.
 * Modules qu'on pose (build/gadgets-modules.ts) : refroidisseur (cellier à vin / frigo à boissons), tiroirElectro
 * (micro-ondes / réchaud), stationCafe, garageElectros à porte relevante ou à rideau ; opération gadget.poser.
 *
 * G10 (tiroirs à épices, à ustensiles, séparateurs) : PAS ici, ce sont les aménagements intérieurs (branche F3).
 * Valeurs par défaut = rien n'apparaît : une scène d'avant s'affiche pareil.
 */

import { repereModule } from "../build/modules";
import { boiteLocale, type Repere } from "../build/repere";
import type { Boite, GadgetBoite } from "../build/types";
import { ErreurScene } from "../build/types";
import { genreRefroidisseur, genreTiroirElectro, porteGarageDe, type ModuleGadget } from "../build/gadgets-modules";
import type { Choix, ConfigScene, Materiau, Module, Mur } from "./schema";
import type { Regle } from "./regles";
import { evierDe } from "./equipements";
import { positionsBondes } from "../build/evier";
import { CLES_GADGETS, GENRES_REFROIDISSEUR, GENRES_TIROIR_ELECTRO, LARGEURS_REFROIDISSEUR, LARGEURS_TIROIR_ELECTRO, STYLES_GADGETS, type CleGadget } from "./gadgets-liste";

export { CLES_GADGETS, type CleGadget } from "./gadgets-liste";

type ModuleDe<T extends Module["type"]> = Extract<Module, { type: T }>;
interface Actif { module: Module; zone?: string; chemin: string }

const HAUTEUR_BAS = 34.5;

/** Tous les modules de la scène (toutes variantes). */
function tousModules(scene: Pick<ConfigScene, "elementsFixes" | "zones">): Module[] {
  return [...scene.elementsFixes, ...scene.zones.flatMap((z) => [...(z.base ?? []), ...(z.variantes ?? []).flatMap((v) => v.modules)])];
}

const surMur = (m: Module): m is Module & { mur: string; de: number; a: number } => typeof (m as { mur?: unknown }).mur === "string";
const largeur = (m: Module): number => (surMur(m) ? m.a - m.de : "w" in m && "d" in m ? Math.max(m.w, m.d) : 0);

/** Valeur choisie d'un gadget (null : pas offert dans cette scène). */
export function valeurGadget(scene: Pick<ConfigScene, "styles">, choix: Pick<Choix, "styles"> | null | undefined, k: CleGadget): string | null {
  const st = scene.styles?.[k];
  if (!st) return null;
  const v = choix?.styles?.[k];
  return v && STYLES_GADGETS[k].valeurs.some((x) => x.cle === v) ? v : st.defaut;
}

/**
 * Le gadget a-t-il du sens dans ce plan (toutes variantes confondues) ? Sinon il n'est pas montré au client
 * (scene/client.ts stylesClient), comme le type d'armoire de coin.
 */
export function gadgetApplicable(scene: Pick<ConfigScene, "elementsFixes" | "zones">, k: CleGadget): boolean {
  const ms = tousModules(scene);
  const a = (...t: Module["type"][]) => ms.filter((m) => t.includes(m.type));
  switch (k) {
    case "potFiller": return a("cuisiniere", "plaqueEtFour").some(surMur);
    case "prisesIlot": return a("ilot", "peninsule").length > 0;
    case "tiroirRecharge": return a("ilot", "armoireBas").length > 0;
    case "porteGarage": return a("garageElectros").length > 0;
    case "tiroirElectro": return a("tiroirElectro").length > 0;
    case "refroidisseur": return a("refroidisseur").length > 0;
    case "evierAtelier": return a("evier").some((m) => largeur(m) >= 30);
    case "barrePrises": return a("armoireHaut").some(surMur);
    default: return a("evier").length > 0; // robinets, savon, broyeur
  }
}

// ------------------------------------------------------------------ placement (boîtes)

interface Hote { a: Actif; r: Repere; id: string }

function hotes(actifs: Actif[], murs: Map<string, Mur>, plafond: number, ...types: Module["type"][]): Hote[] {
  const out: Hote[] = [];
  for (const a of actifs) {
    if (!types.includes(a.module.type)) continue;
    let r: Repere | null = null;
    try { r = repereModule(a.module, { plafond, murs, chemin: a.chemin }); } catch { r = null; }
    if (r) out.push({ a, r, id: a.module.id ?? a.chemin });
  }
  return out;
}

function boiteGadget(h: Hote, genre: GadgetBoite["genre"], suffixe: string, s0: number, s1: number, t0: number, t1: number, z0: number, z1: number, m: Materiau, extra: Partial<GadgetBoite> = {}): Boite | null {
  const g: GadgetBoite = { genre, id: `${h.id}#${suffixe}`, o: h.r.o, u: h.r.u, n: h.r.n, s0, s1, t0, t1, z0, z1, ...extra };
  return boiteLocale(h.r, s0, s1, t0, t1, z0, z1, { k: "boite", m, zone: h.a.zone, module: h.id, gadget: g });
}

/** Hôte du tiroir de recharge : le 1er îlot, sinon le 1er bas à tiroir le long d'un mur (au moins 12 po). */
function hoteRecharge(hs: Hote[]): Hote | null {
  const ilot = hs.find((h) => h.a.module.type === "ilot" && ((h.a.module as ModuleDe<"ilot">).hauteur ?? HAUTEUR_BAS) <= 36);
  if (ilot) return ilot;
  return hs.find((h) => {
    const m = h.a.module as ModuleDe<"armoireBas">;
    if (m.type !== "armoireBas" || m.tiroir === false || m.sansPortes) return false;
    const ht = typeof m.hauteur === "number" ? m.hauteur : m.hauteur === "plafond" ? 99 : HAUTEUR_BAS;
    return ht <= 36 && h.r.L >= 12 && (m.z ?? 0) === 0;
  }) ?? null;
}

/** Boîtes des accessoires choisis (une par gadget : son emprise, dessinée par rendu/gadgets3d.ts). */
export function boitesGadgets(scene: ConfigScene, choix: Choix, actifs: Actif[], murs: Map<string, Mur>): Boite[] {
  const st = scene.styles;
  if (!st || !CLES_GADGETS.some((k) => st[k])) return [];
  const P = scene.plafond;
  const v = (k: CleGadget) => valeurGadget(scene, choix, k);
  const out: Boite[] = [];
  const push = (b: Boite | null) => { if (b) out.push(b); };

  if (v("potFiller") === "oui") {
    for (const h of hotes(actifs, murs, P, "cuisiniere", "plaqueEtFour").filter((x) => surMur(x.a.module))) {
      const c = h.r.L / 2;
      push(boiteGadget(h, "potFiller", "pot", c - 2, c + 12, 0, 5, 52, 58, "inox"));
    }
  }
  const nPrises = v("prisesIlot") === "deux" ? 2 : v("prisesIlot") === "trois" ? 3 : 0;
  if (nPrises) {
    for (const h of hotes(actifs, murs, P, "ilot", "peninsule")) {
      const top = ((h.a.module as ModuleDe<"ilot">).hauteur ?? HAUTEUR_BAS) + 1.5;
      const fr = nPrises === 2 ? [0.25, 0.75] : [0.18, 0.5, 0.82];
      fr.forEach((f, i) => {
        const s = h.r.L * f, t = h.r.D / 2;
        push(boiteGadget(h, "prise", `prise${i}`, s - 1.4, s + 1.4, t - 1.4, t + 1.4, top - 0.4, top + 0.2, "inox"));
      });
    }
  }
  if (v("tiroirRecharge") === "oui") {
    const h = hoteRecharge(hotes(actifs, murs, P, "ilot", "armoireBas"));
    if (h) {
      const m = h.a.module as { portes?: number; hauteur?: number | "plafond" };
      const n = m.portes ?? Math.max(1, Math.round(h.r.L / 20), Math.ceil(h.r.L / 24 - 1e-6)); // comme rendu/ouvrants.ts : portesParDefaut
      const top = (typeof m.hauteur === "number" ? m.hauteur : HAUTEUR_BAS) - 0.125;
      push(boiteGadget(h, "recharge", "recharge", 1.5, h.r.L / n - 1.5, h.r.D - 16, h.r.D - 2, top - 5.5, top - 2.5, "noir", { tiroir: `${h.id}#0:t0` }));
    }
  }
  const eviers = hotes(actifs, murs, P, "evier");
  for (const h of eviers) {
    const L = h.r.L, D = h.r.D, c = L / 2;
    if (v("robinetSansContact") === "oui") push(boiteGadget(h, "robinetCapteur", "capteur", c - 0.7, c + 0.7, 2.8, 3.3, 36, 38.5, "noir"));
    const app = v("robinetAppoint");
    if (app === "eauFiltree" || app === "eauBouillante") push(boiteGadget(h, "robinetAppoint", "appoint", c + 5.5, c + 8, 1, 6.5, 36, 47, "poignees", { variante: app }));
    if (v("savon") === "oui") push(boiteGadget(h, "savon", "savon", c - 8, c - 5.6, 1, 4.5, 36, 41.5, "poignees"));
    if (v("broyeur") === "oui") {
      // bouton pneumatique sur le comptoir ; l'appareil se dessine SOUS la bonde de la première cuve (sous le fond de cuve)
      const b0 = positionsBondes(L, D, evierDe(scene, choix))[0];
      push(boiteGadget(h, "broyeur", "broyeur", c + 9.2, c + 10.8, 1.2, 2.8, 36, 36.8, "inox", b0 ? { drain: [b0.s, b0.t] } : {}));
    }
    if (v("evierAtelier") === "oui" && L >= 30) push(boiteGadget(h, "evierAtelier", "atelier", 5, L - 5, 3, Math.min(D - 6, 20), 35.6, 37, "bois"));
  }
  if (v("barrePrises") === "oui") {
    for (const h of hotes(actifs, murs, P, "armoireHaut").filter((x) => surMur(x.a.module))) {
      const z0 = (h.a.module as ModuleDe<"armoireHaut">).z ?? 54;
      if (z0 < 46 || z0 > 64 || h.r.L < 9) continue;
      push(boiteGadget(h, "barrePrises", "barre", 1, h.r.L - 1, h.r.D - 4.2, h.r.D - 2.4, z0 - 1.25, z0, "inox"));
    }
  }
  return out;
}

// ------------------------------------------------------------------ inventaire (métré, devis, récapitulatif)

export type MetierGadget = "plomberie" | "electricite" | "armoires" | "comptoirs";

export interface GadgetChoisi {
  /** Clé stable (métré, estimation) : « gadget:<genre> ». */
  cle: string;
  /** Nom lisible (équipe et client, sans prix). */
  nom: string;
  quantite: number;
  unite: "un." | "pi lin.";
  note?: string;
  /** Module qui le porte (position dans le devis). */
  hote?: Module;
  /** Texte du devis par métier ; « {pos} » = position du module hôte. */
  devis: Partial<Record<MetierGadget, string>>;
}

const nomDe = (k: CleGadget, v: string) => STYLES_GADGETS[k].valeurs.find((x) => x.cle === v)?.nom ?? v;

/** Gadgets présents avec ces choix (modules actifs ajustés), dans un ordre stable. */
export function gadgetsChoisis(scene: ConfigScene, choix: Choix, modules: Module[]): GadgetChoisi[] {
  const out: GadgetChoisi[] = [];
  const v = (k: CleGadget) => valeurGadget(scene, choix, k);
  const de = (...t: Module["type"][]) => modules.filter((m) => t.includes(m.type));
  const styles = choix.styles;

  // modules posés
  for (const m of de("refroidisseur") as ModuleDe<"refroidisseur">[]) {
    const g = genreRefroidisseur(m, styles), L = Math.round(largeur(m));
    const nom = `${GENRES_REFROIDISSEUR.find((x) => x.cle === g)!.nom} ${L} po sous le comptoir`;
    out.push({ cle: "gadget:refroidisseur", nom, quantite: 1, unite: "un.", hote: m, note: "porte vitrée, éclairage intérieur",
      devis: { electricite: `${nom} : {pos} ; prise 120 V dédiée derrière l'appareil.`, armoires: `${nom} : ouverture de ${L} po × 34 1/2 po sous le comptoir, {pos} ; panneaux de côté finis.` } });
  }
  for (const m of de("tiroirElectro") as ModuleDe<"tiroirElectro">[]) {
    const g = genreTiroirElectro(m, styles), L = Math.round(largeur(m));
    const nom = `${GENRES_TIROIR_ELECTRO.find((x) => x.cle === g)!.nom} ${L} po`;
    out.push({ cle: `gadget:tiroirElectro:${g}`, nom, quantite: 1, unite: "un.", hote: m,
      devis: { electricite: `${nom} : {pos} ; circuit dédié 120 V${g === "microOndes" ? " 20 A" : ""}.`, armoires: `${nom} : caisson de ${L} po avec ouverture de 15 1/2 po sous le comptoir (tiroir encastré), {pos}.` } });
  }
  for (const m of de("stationCafe")) {
    const L = Math.round(largeur(m));
    out.push({ cle: "gadget:stationCafe", nom: `Station café ${L} po (tablette coulissante)`, quantite: 1, unite: "un.", hote: m,
      devis: { electricite: `Station café : {pos} ; 2 prises dans l'armoire, au-dessus du comptoir.`, armoires: `Station café ${L} po : {pos} ; portes escamotables, tablette coulissante sous la machine, tablettes à tasses.` } });
  }
  for (const m of de("garageElectros") as ModuleDe<"garageElectros">[]) {
    const p = porteGarageDe(m, styles);
    if (p === "portes") continue;
    const nom = `Garage à électros, ${p === "relevante" ? "porte relevante" : "porte à rideau"}`;
    out.push({ cle: `gadget:garage:${p}`, nom, quantite: 1, unite: "un.", hote: m,
      devis: { electricite: `${nom} : {pos} ; 2 prises dans le garage (petits électros branchés à demeure).`, armoires: `${nom} : {pos} ; quincaillerie ${p === "relevante" ? "de porte relevante (vérins)" : "de rideau coulissant"}.` } });
  }

  // accessoires
  const cuissons = de("cuisiniere", "plaqueEtFour").filter(surMur);
  if (v("potFiller") === "oui" && cuissons.length) {
    for (const m of cuissons) out.push({ cle: "gadget:potFiller", nom: "Robinet de remplissage (pot filler)", quantite: 1, unite: "un.", hote: m, note: "eau froide, au mur derrière la cuisson",
      devis: { plomberie: "Robinet de remplissage au mur derrière la cuisson ({pos}) : entrée d'eau froide 1/2 po dans le mur, sortie à environ 54 po du plancher, robinet d'arrêt accessible." } });
  }
  const ilots = de("ilot", "peninsule");
  const nPrises = v("prisesIlot") === "deux" ? 2 : v("prisesIlot") === "trois" ? 3 : 0;
  if (nPrises && ilots.length) {
    for (const m of ilots) out.push({ cle: "gadget:prisesIlot", nom: "Prises escamotables dans le comptoir de l'îlot", quantite: nPrises, unite: "un.", hote: m,
      devis: { electricite: `${nPrises} prises escamotables dans le comptoir de l'îlot ({pos}) : alimentation par le plancher, boîtiers dans les caissons.`, comptoirs: `Îlot : ${nPrises} découpes rondes de 3 po pour prises escamotables (gabarit du fabricant).` } });
  }
  if (v("tiroirRecharge") === "oui" && de("ilot", "armoireBas").length) {
    const hote = ilots.find((m) => m.type === "ilot") ?? de("armoireBas")[0];
    out.push({ cle: "gadget:tiroirRecharge", nom: "Tiroir de recharge (USB)", quantite: 1, unite: "un.", hote,
      devis: { electricite: "Tiroir de recharge ({pos}) : prise dans le caisson derrière le tiroir, bloc USB encastré.", armoires: "Tiroir de recharge ({pos}) : passe-fil à l'arrière du tiroir, chaîne porte-câble." } });
  }
  const eviers = de("evier");
  if (eviers.length) {
    const e = eviers[0];
    if (v("robinetSansContact") === "oui") out.push({ cle: "gadget:robinetSansContact", nom: "Robinet sans contact", quantite: 1, unite: "un.", hote: e,
      devis: { plomberie: "Robinet sans contact ({pos}) : module électronique sous l'évier.", electricite: "Robinet sans contact : prise 120 V sous l'évier (ou piles, selon le modèle)." } });
    const app = v("robinetAppoint");
    if (app === "eauFiltree") out.push({ cle: "gadget:eauFiltree", nom: "Robinet d'eau filtrée", quantite: 1, unite: "un.", hote: e,
      devis: { plomberie: "Robinet d'eau filtrée ({pos}) : perçage du comptoir à droite du robinet, filtre sous l'évier." } });
    if (app === "eauBouillante") out.push({ cle: "gadget:eauBouillante", nom: "Robinet d'eau bouillante instantanée", quantite: 1, unite: "un.", hote: e,
      devis: { plomberie: "Robinet d'eau bouillante ({pos}) : perçage du comptoir, réservoir sous l'évier.", electricite: "Eau bouillante instantanée : prise 120 V sous l'évier." } });
    if (v("savon") === "oui") out.push({ cle: "gadget:savon", nom: "Distributeur de savon intégré", quantite: 1, unite: "un.", hote: e,
      devis: { plomberie: "Distributeur de savon intégré ({pos}) : perçage du comptoir à gauche du robinet." } });
    if (v("broyeur") === "oui") out.push({ cle: "gadget:broyeur", nom: "Broyeur à déchets", quantite: 1, unite: "un.", hote: e,
      devis: { plomberie: "Broyeur à déchets ({pos}) : raccord au drain de l'évier.", electricite: "Broyeur : prise commandée sous l'évier (bouton pneumatique sur le comptoir)." } });
    const atelier = eviers.find((m) => largeur(m) >= 30);
    if (v("evierAtelier") === "oui" && atelier) out.push({ cle: "gadget:evierAtelier", nom: "Évier atelier (planche et égouttoir coulissants)", quantite: 1, unite: "un.", hote: atelier,
      devis: { plomberie: "Évier atelier ({pos}) : cuve à rebords, planche et égouttoir fournis avec l'évier.", comptoirs: "Évier atelier : découpe selon le gabarit du fabricant (rebords intégrés)." } });
  }
  if (v("barrePrises") === "oui") {
    const hauts = de("armoireHaut").filter((m) => surMur(m) && (m.z ?? 54) >= 46 && (m.z ?? 54) <= 64);
    const pi = hauts.reduce((s, m) => s + largeur(m), 0) / 12;
    if (pi > 0) out.push({ cle: "gadget:barrePrises", nom: "Barre de prises sous les armoires du haut", quantite: Math.round(pi * 10) / 10, unite: "pi lin.",
      devis: { electricite: `Barre de prises sous les armoires du haut : environ ${Math.round(pi * 10) / 10} pi lin. ; remplace les prises du dosseret (alimentation dans le mur, au-dessus des armoires).` } });
  }
  return out;
}

/** Lignes du métré (équipe seulement) : une par gadget, regroupées par clé. */
export function lignesMetreGadgets(scene: ConfigScene, choix: Choix, modules: Module[]): { cle: string; poste: string; quantite: number; unite: "un." | "pi lin."; note?: string }[] {
  const parCle = new Map<string, { cle: string; poste: string; quantite: number; unite: "un." | "pi lin."; note?: string }>();
  for (const g of gadgetsChoisis(scene, choix, modules)) {
    const k = `${g.cle}|${g.nom}`;
    const l = parCle.get(k);
    if (l) l.quantite += g.quantite;
    else parCle.set(k, { cle: g.cle, poste: g.nom, quantite: g.quantite, unite: g.unite, ...(g.note ? { note: g.note } : {}) });
  }
  return [...parCle.values()];
}

/** Lignes du devis technique par métier (position du module hôte donnée par l'appelant). */
export function devisGadgets(scene: ConfigScene, choix: Choix, modules: Module[], position: (m: Module) => string): Partial<Record<MetierGadget, string[]>> {
  const out: Partial<Record<MetierGadget, string[]>> = {};
  for (const g of gadgetsChoisis(scene, choix, modules)) {
    for (const [metier, texte] of Object.entries(g.devis) as [MetierGadget, string][]) {
      const ligne = `- ${texte.replace("{pos}", g.hote ? position(g.hote) : "position sur le plan coté")}`;
      if (!(out[metier] ??= []).includes(ligne)) out[metier]!.push(ligne);
    }
  }
  return out;
}

/** Texte pour la planche de matériaux : plomberie (élément « Évier et robinet ») et le reste (« Armoires »). */
export function textePlancheGadgets(scene: ConfigScene, choix: Choix, modules: Module[]): { evier: string[]; armoires: string[] } {
  const out = { evier: [] as string[], armoires: [] as string[] };
  for (const g of gadgetsChoisis(scene, choix, modules)) {
    const t = `${g.nom.charAt(0).toLowerCase()}${g.nom.slice(1)}${g.cle === "gadget:prisesIlot" ? ` (${g.quantite})` : ""}`;
    (g.devis.plomberie ? out.evier : out.armoires).push(t);
  }
  return { evier: [...new Set(out.evier)], armoires: [...new Set(out.armoires)] };
}

// ------------------------------------------------------------------ règles

const pres = (c: { actifs: Actif[] }, ...t: Module["type"][]) => c.actifs.map((a) => a.module).filter((m) => t.includes(m.type));
const proche = (x: number, vals: readonly number[]) => vals.some((v) => Math.abs(x - v) <= 0.6);

/** Règles des gadgets (ajoutées au registre de scene/regles.ts). */
export const REGLES_GADGETS: Regle[] = [
  {
    id: "gadget-pot-filler",
    genre: "faisabilite",
    titre: "Robinet de remplissage : cuisson contre un mur",
    description: "Le robinet de remplissage (pot filler) se pose au mur, derrière une cuisinière ou une plaque de cuisson posée contre un mur (pas sur un îlot).",
    phraseClient: "Le robinet de remplissage se pose au mur, derrière la cuisson.",
    interdits: (c) => (c.scene.styles?.potFiller && !pres(c, "cuisiniere", "plaqueEtFour").some(surMur)
      ? [{ cible: "style", cle: "potFiller", valeur: "oui", raison: "La cuisson de ce plan n'est pas contre un mur." }] : []),
  },
  {
    id: "gadget-prises-ilot",
    genre: "faisabilite",
    titre: "Prises escamotables : comptoir d'îlot",
    description: "Les prises escamotables se posent dans le comptoir d'un îlot ou d'une péninsule.",
    phraseClient: "Les prises escamotables vont dans le comptoir de l'îlot.",
    interdits: (c) => (c.scene.styles?.prisesIlot && !pres(c, "ilot", "peninsule").length
      ? ["deux", "trois"].map((valeur) => ({ cible: "style" as const, cle: "prisesIlot", valeur, raison: "Il n'y a pas d'îlot dans ce plan." })) : []),
  },
  {
    id: "gadget-evier",
    genre: "faisabilite",
    titre: "Accessoires de l'évier",
    description: "Robinet sans contact, robinet d'appoint, distributeur de savon et broyeur demandent un évier ; l'évier atelier demande une cuve d'au moins 30 po.",
    phraseClient: "Cette option demande un évier plus large.",
    interdits: (c) => {
      const out: { cible: "style"; cle: string; valeur: string; raison: string }[] = [];
      const eviers = pres(c, "evier");
      if (!eviers.length) {
        for (const [k, vs] of [["robinetSansContact", ["oui"]], ["robinetAppoint", ["eauFiltree", "eauBouillante"]], ["savon", ["oui"]], ["broyeur", ["oui"]], ["evierAtelier", ["oui"]]] as const) {
          if (c.scene.styles?.[k]) for (const valeur of vs) out.push({ cible: "style", cle: k, valeur, raison: "Il n'y a pas d'évier dans ce plan." });
        }
      } else if (c.scene.styles?.evierAtelier && !eviers.some((m) => largeur(m) >= 30)) {
        out.push({ cible: "style", cle: "evierAtelier", valeur: "oui", raison: `L'évier atelier demande 30 po ; celui-ci fait ${Math.round(largeur(eviers[0]))} po.` });
      }
      return out;
    },
  },
  {
    id: "gadget-barre-prises",
    genre: "faisabilite",
    titre: "Barre de prises : armoires du haut",
    description: "La barre de prises se pose sous les armoires du haut, au-dessus du comptoir.",
    phraseClient: "La barre de prises se pose sous les armoires du haut.",
    interdits: (c) => (c.scene.styles?.barrePrises && !pres(c, "armoireHaut").some(surMur)
      ? [{ cible: "style", cle: "barrePrises", valeur: "oui", raison: "Il n'y a pas d'armoires du haut le long d'un mur dans ce plan." }] : []),
  },
  {
    id: "gadget-largeurs",
    genre: "faisabilite",
    titre: "Largeurs du cellier et du tiroir chauffant",
    description: `Les celliers et frigos à boissons sous le comptoir font ${LARGEURS_REFROIDISSEUR.join(" ou ")} po ; les tiroirs micro-ondes et réchauds, ${LARGEURS_TIROIR_ELECTRO.join(" ou ")} po.`,
    phraseClient: "Cet appareil existe en largeurs standard seulement.",
    probleme: (c) => {
      const out: { niveau: "avertissement"; message: string }[] = [];
      for (const m of pres(c, "refroidisseur")) if (!proche(largeur(m), LARGEURS_REFROIDISSEUR)) out.push({ niveau: "avertissement", message: `Cellier « ${m.id ?? "refroidisseur"} » : ${Math.round(largeur(m) * 10) / 10} po ; les modèles courants font 15 ou 24 po.` });
      for (const m of pres(c, "tiroirElectro")) if (!proche(largeur(m), LARGEURS_TIROIR_ELECTRO)) out.push({ niveau: "avertissement", message: `Tiroir chauffant « ${m.id ?? "tiroirElectro"} » : ${Math.round(largeur(m) * 10) / 10} po ; les modèles courants font 24 ou 30 po.` });
      return out;
    },
  },
  {
    id: "gadget-eau-bouillante",
    genre: "securite",
    titre: "Eau bouillante : prise sous l'évier",
    description: "Le robinet d'eau bouillante instantanée demande un réservoir et une prise 120 V sous l'évier (électricien) ; le broyeur aussi demande une prise sous l'évier.",
    phraseClient: "Cette option demande une prise sous l'évier.",
    probleme: (c) => (valeurGadget(c.scene, c.choix, "robinetAppoint") === "eauBouillante" && pres(c, "evier").length
      ? [{ niveau: "avertissement", message: "Eau bouillante instantanée : prévoir une prise 120 V sous l'évier (au devis de l'électricien)." }] : []),
  },
];

// ------------------------------------------------------------------ pose (opération gadget.poser)

export const TYPES_POSABLES = ["refroidisseur", "tiroirElectro", "stationCafe", "garageElectros"] as const;
export type TypePosable = (typeof TYPES_POSABLES)[number];

export interface PoseGadget {
  type: TypePosable;
  /** Armoire remplacée en partie : un bas (cellier, tiroir) ou un haut (station café, garage). */
  dans: string;
  largeur?: number;
  cote?: "debut" | "fin" | "centre";
  id?: string;
  genre?: string;
  porte?: string;
}

type Obj = Record<string, unknown>;

/**
 * Pose un gadget DANS une armoire existante le long d'un mur : la portion choisie (largeur, côté) devient le gadget,
 * le reste de l'armoire est gardé (un ou deux morceaux). Toutes les variantes qui ont cette armoire sont touchées.
 * Cellier et tiroir chauffant remplacent un bas ; station café et garage remplacent un haut (posés sur le comptoir,
 * jusqu'au dessus de l'armoire). Lève ErreurScene.
 */
export function poserGadget(scene: { elementsFixes: Obj[]; zones: Obj[] }, p: PoseGadget): string[] {
  const listes: Obj[][] = [scene.elementsFixes];
  for (const z of scene.zones) {
    if (Array.isArray(z.base)) listes.push(z.base as Obj[]);
    for (const v of (z.variantes as Obj[] | undefined) ?? []) if (Array.isArray(v.modules)) listes.push(v.modules as Obj[]);
  }
  const bas = p.type === "refroidisseur" || p.type === "tiroirElectro";
  const typeHote = bas ? "armoireBas" : "armoireHaut";
  const resume: string[] = [];
  const idNouveau = p.id ?? `${p.type}-${p.dans}`;
  if (listes.some((l) => l.some((x) => x.id === idNouveau))) throw new ErreurScene(`l'id « ${idNouveau} » existe déjà.`);
  let n = 0;
  for (const liste of listes) {
    const k = liste.findIndex((m) => m.id === p.dans);
    if (k < 0) continue;
    const m = liste[k];
    if (m.type !== typeHote) throw new ErreurScene(`« ${p.dans} » est un ${String(m.type)} : ${p.type} se pose dans un ${typeHote === "armoireBas" ? "bas (armoireBas)" : "haut (armoireHaut)"}.`);
    if (typeof m.mur !== "string" || typeof m.de !== "number" || typeof m.a !== "number") throw new ErreurScene(`« ${p.dans} » doit être posé le long d'un mur (mur, de, a).`);
    const de = m.de, a = m.a, W = a - de;
    const defaut = p.type === "refroidisseur" ? Math.min(24, W) : p.type === "tiroirElectro" ? (W >= 30 ? 30 : 24) : p.type === "stationCafe" ? Math.min(30, W) : W;
    const L = p.largeur ?? defaut;
    if (!(L > 0) || L > W + 0.01) throw new ErreurScene(`« ${p.dans} » fait ${W} po : impossible d'y poser ${L} po.`);
    const cote = p.cote ?? "fin";
    const x0 = cote === "debut" ? de : cote === "centre" ? de + (W - L) / 2 : a - L;
    const id = p.id ?? `${p.type}-${p.dans}`;
    const commun: Obj = { id, mur: m.mur, de: x0, a: x0 + L, ...(m.decalage !== undefined ? { decalage: m.decalage } : {}), ...(m.profondeur !== undefined ? { profondeur: m.profondeur } : {}) };
    let gadget: Obj;
    if (p.type === "refroidisseur") gadget = { type: "refroidisseur", ...commun, ...(p.genre ? { genre: p.genre } : {}) };
    else if (p.type === "tiroirElectro") gadget = { type: "tiroirElectro", ...commun, ...(p.genre ? { genre: p.genre } : {}) };
    else {
      // posé sur le comptoir (36 po) jusqu'au dessus du haut remplacé
      const zh = typeof m.z === "number" ? m.z : 54;
      const top = m.hauteur === "plafond" ? "plafond" : zh + (typeof m.hauteur === "number" ? m.hauteur : 42);
      if (p.type === "stationCafe") gadget = { type: "stationCafe", ...commun, z: 36, hauteur: top === "plafond" ? "plafond" : top - 36, ...(m.profondeur === undefined ? { profondeur: 13 } : {}) };
      else gadget = { type: "garageElectros", ...commun, z: 36, ...(m.profondeur === undefined ? { profondeur: 13 } : {}), ...(p.porte ? { porte: p.porte } : { porte: "relevante" }) };
    }
    const morceaux: Obj[] = [];
    if (x0 - de > 0.5) morceaux.push({ ...m, a: x0 });
    morceaux.push(gadget);
    if (a - (x0 + L) > 0.5) morceaux.push({ ...m, id: morceaux.length > 1 ? `${String(m.id)}-2` : m.id, de: x0 + L });
    liste.splice(k, 1, ...morceaux);
    n++;
  }
  if (!n) throw new ErreurScene(`armoire « ${p.dans} » introuvable.`);
  resume.push(`${NOMS_POSABLES[p.type]} posé dans « ${p.dans} »${n > 1 ? ` (${n} variantes)` : ""}`);
  return resume;
}

export const NOMS_POSABLES: Record<TypePosable, string> = {
  refroidisseur: "Cellier / frigo à boissons", tiroirElectro: "Tiroir micro-ondes / réchaud", stationCafe: "Station café", garageElectros: "Garage à électros",
};

/** Libellé d'un genre ou d'une porte (récapitulatif). */
export function libelleGadget(k: CleGadget, v: string): string { return nomDe(k, v); }

export type { ModuleGadget };
