/**
 * Scène + choix → boîtes à dessiner. Tout ce que le moteur affiche vient d'ici. Module PUR.
 */

import { completerChoix, type Choix, type ConfigScene, type Module, type Mur } from "../scene/schema";
import { boitesMur, boitesPiece } from "./coquille";
import { boitesModule, DEFAUTS as DEFAUTS_MODULES, repereModule, type DessusMur } from "./modules";
import { decouperPourEvier } from "./evier";
import { deborderComptoirs } from "./comptoirs";
import { evierDe, integresDe, robinetDe } from "../scene/equipements";
import type { Boite } from "./types";
import { ajusterMobilier, formeLuminaires } from "../scene/mobilier";
import { facadeAmenagee, normaliserAmenagements, retireTiroirHaut, TYPES_AVEC_AMENAGEMENTS } from "../scene/amenagements";
import { ajusterSdb, choixSdb, estSalleDeBain } from "../scene/salle-de-bain";
import { ajusterBoitesMoulures } from "../scene/moulures-liste";
import { boitesGadgets } from "../scene/gadgets";
import { calculerPlacements, type Placement } from "./placement";
import { alignerColonnes, charnieresCoteMur, charnieresPresDesCoins } from "./coins-voisins";

export * from "./types";
export { boitesModule, repereModule, geometrieMur, bandesDosseret, DEFAUTS, profondeurDefaut } from "./modules";
export { englobante, coinsBoite } from "./repere";

/** Un module actif avec sa provenance (zone, chemin). */
export interface ModuleActif {
  module: Module;
  zone?: string;
  chemin: string;
}

/** Tous les murs de la scène (coquille + murs des variantes choisies). */
export function mursActifs(scene: ConfigScene, choix: Choix): { mur: Mur; zone?: string }[] {
  const out: { mur: Mur; zone?: string }[] = scene.murs.map((mur) => ({ mur }));
  for (const zne of scene.zones) {
    const v = zne.variantes?.find((x) => x.id === choix.variantes[zne.id]);
    for (const mur of v?.murs ?? []) out.push({ mur, zone: zne.id });
  }
  return out;
}

/**
 * Modules actifs : éléments fixes, base de chaque zone et variante choisie. Luminaires et tabourets ajustés selon les
 * choix du client (nombre, hauteur : scene/mobilier.ts ; inchangés par défaut).
 */
export function modulesActifs(scene: ConfigScene, choix: Choix): ModuleActif[] {
  const out: ModuleActif[] = scene.elementsFixes.map((module, i) => ({ module, chemin: `elementsFixes[${i}]` }));
  scene.zones.forEach((zne, zi) => {
    (zne.base ?? []).forEach((module, i) => out.push({ module, zone: zne.id, chemin: `zones[${zi}](${zne.id}).base[${i}]` }));
    const vi = zne.variantes?.findIndex((x) => x.id === choix.variantes[zne.id]) ?? -1;
    if (vi >= 0) {
      const v = zne.variantes![vi];
      v.modules.forEach((module, i) => out.push({ module, zone: zne.id, chemin: `zones[${zi}](${zne.id}).variantes[${vi}](${v.id}).modules[${i}]` }));
    }
  });
  return ajusterSdb(scene, choix, ajusterMobilier(scene, choix, out));
}

export function carteMurs(scene: ConfigScene, choix: Choix): Map<string, Mur> {
  return new Map(mursActifs(scene, choix).map(({ mur }) => [mur.id, mur]));
}

/** Construit toutes les boîtes. Lève `ErreurScene` si un module est mal placé. */
export function construireBoites(scene: ConfigScene, choixPartiel?: Partial<Choix> | null): Boite[] {
  const choix = completerChoix(scene, choixPartiel);
  const murs = carteMurs(scene, choix);
  const out: Boite[] = [];
  for (const p of scene.pieces) out.push(...boitesPiece(p));
  // plinthes et cadrages d'origine : retirés ou recolorés selon les moulures choisies (scene/moulures-liste.ts)
  for (const { mur, zone } of mursActifs(scene, choix)) out.push(...ajusterBoitesMoulures(choix.styles, scene.styles, boitesMur(mur, scene.plafond, { zone, peinture: choix.murs?.[mur.id] })));
  const actifs = modulesActifs(scene, choix);
  // règles de placement entre modules (hotte, haut au-dessus de la cuisson, coin du haut aligné)
  const placement = calculerPlacements(actifs.map((a) => a.module), murs, scene.plafond);
  const hauteurDosseret = choix.styles?.hauteurDosseret;
  const dessus = hauteurDosseret && hauteurDosseret !== "origine" ? dessusParMur(actifs, placement) : undefined;
  const mods = actifs.map((a) => a.module);
  // salle de bain (C7) : choix résolus, seulement pour une scène qui en a (douche, bain, vanité-meuble, options offertes)
  const sdbChoix = choixSdb(scene, choix);
  const sdb = sdbChoix.offert || estSalleDeBain(scene) ? sdbChoix : undefined;
  // évier, robinet, électros (scene/equipements.ts) : absents = rendu d'avant
  const evier = evierDe(scene, choix), robinet = robinetDe(scene, choix), integres = integresDe(scene, choix), finiElectros = integres.fini;
  // style des portes du haut (comme scene/armoires.ts : styleArmoiresDe, sans l'importer : cycle avec le build)
  const styleHaut = integres.frigo ? choix.styles?.styleArmoiresHaut || choix.styles?.styleArmoires || "shaker" : undefined;
  for (const a of actifs) {
    const luminaire = a.module.type === "luminaires" && scene.styles?.styleLuminaires ? formeLuminaires(scene, choix, a.module, mods) : undefined;
    const bs = boitesModule(a.module, { plafond: scene.plafond, murs, zone: a.zone, chemin: a.chemin, hauteurDosseret, dessus, ilotPropre: !!scene.finis.armoiresIlot, luminaire, typesCoin: { bas: choix.styles?.typeCoinBas, haut: choix.styles?.typeCoinHaut }, sdb, evier, robinet, finiElectros, integres, styleHaut, styles: choix.styles, placement });
    poserAmenagements(bs, amenagementsDe(a, choix));
    out.push(...bs);
  }
  // gadgets de cuisine (accessoires des modules : robinet de remplissage, prises escamotables… ; scene/gadgets.ts)
  out.push(...boitesGadgets(scene, choix, actifs, murs));
  // porte seule collée à une armoire de coin : charnière du côté opposé au coin (les portes ne se cognent pas)
  charnieresPresDesCoins(out);
  charnieresCoteMur(out);
  alignerColonnes(out);
  marquerSousEvier(out, actifs);
  // comptoirs : ~1 po devant la face des portes, 1/2 po sur un bout de rangée exposé (build/comptoirs.ts)
  const avecDebord = deborderComptoirs(out);
  out.length = 0;
  out.push(...avecDebord);
  if (!evier) return out;
  // évier modélisé : découpe des comptoirs et caisse de l'armoire de l'évier abaissée sous la cuve
  let boites = out;
  for (const a of actifs) {
    if (a.module.type !== "evier") continue;
    const r = repereModule(a.module, { plafond: scene.plafond, murs, zone: a.zone, chemin: a.chemin });
    if (r) boites = decouperPourEvier(boites, r, evier, a.module.id ?? a.chemin);
  }
  return boites;
}

/** Aménagements effectifs d'un module : le choix du client pour cette armoire, sinon ceux du plan. */
export function amenagementsDe(a: Pick<ModuleActif, "module" | "chemin">, choix: Pick<Choix, "amenagements">): string[] {
  if (!(TYPES_AVEC_AMENAGEMENTS as readonly string[]).includes(a.module.type)) return [];
  const id = a.module.id ?? a.chemin;
  const c = choix.amenagements?.[id];
  return normaliserAmenagements(c ?? (a.module as { amenagements?: string[] }).amenagements ?? []);
}

/** Caisse principale d'un module d'armoire (la plus grande façade) : celle qui reçoit les aménagements. */
export function caissePrincipale(bs: Boite[]): Boite | null {
  let best: Boite | null = null;
  for (const b of bs) {
    if ((b.k !== "caisson" && b.k !== "haut" && b.k !== "colonne") || b.sansPortes || b.coin || b.coinPart || b.electro) continue;
    if (!best || b.w * b.h * b.d > best.w * best.h * best.d) best = b;
  }
  return best;
}

/**
 * Pose les aménagements sur la caisse principale : façade convertie en tiroir (une seule façade), plus de tiroir du
 * haut pour une façade pleine hauteur (range-épices).
 */
function poserAmenagements(bs: Boite[], liste: string[]): void {
  if (!liste.length) return;
  const b = caissePrincipale(bs);
  if (!b) return;
  b.amenagements = liste;
  const f = facadeAmenagee(liste);
  if (f) b.portes = 1;
  if (retireTiroirHaut(liste)) b.tiroir = false;
}

/** Armoires du haut et hottes de chaque mur (hauteur du dosseret « jusqu'aux armoires », « derrière la hotte »). */
function dessusParMur(actifs: ModuleActif[], placement: Map<Module, Placement>): Map<string, DessusMur[]> {
  const out = new Map<string, DessusMur[]>();
  for (const { module: m } of actifs) {
    const r = m as { mur?: unknown; de?: unknown; a?: unknown; z?: number };
    if (typeof r.mur !== "string" || typeof r.de !== "number" || typeof r.a !== "number") continue;
    let d: DessusMur | null = null;
    // armoire du haut raccourcie au-dessus de la cuisson : le dosseret monte jusqu'à son bas (derrière la hotte)
    if (m.type === "armoireHaut") d = { de: r.de, a: r.a, z: placement.get(m)?.zBas ?? r.z ?? DEFAUTS_MODULES.zHaut, hotte: false };
    else if (m.type === "hotteCheminee") d = { de: r.de, a: r.a, z: placement.get(m)?.zBas ?? 66, hotte: true };
    if (d) out.set(r.mur, [...(out.get(r.mur) ?? []), d]);
  }
  return out;
}

/**
 * Armoire du bas sous un évier (évier, cuve, évier tablier, évier atelier) : jamais de tiroir, portes seulement (la
 * plomberie et le siphon prennent la place). Une caisse est « sous l'évier » si l'évier recouvre plus de la moitié de
 * sa largeur ou se trouve en entier dans sa largeur.
 */
function marquerSousEvier(boites: Boite[], actifs: ModuleActif[]): void {
  const eviers = actifs.filter((a) => a.module.type === "evier").map((a) => a.module.id ?? a.chemin);
  for (const id of eviers) {
    const bs = boites.filter((b) => b.module === id && b.k === "boite");
    if (!bs.length) continue;
    const x0 = Math.min(...bs.map((b) => b.x)), x1 = Math.max(...bs.map((b) => b.x + b.w));
    const y0 = Math.min(...bs.map((b) => b.y)), y1 = Math.max(...bs.map((b) => b.y + b.d));
    for (const b of boites) {
      if (b.k !== "caisson" || b.coin || b.coinPart) continue;
      const ix = Math.min(x1, b.x + b.w) - Math.max(x0, b.x), iy = Math.min(y1, b.y + b.d) - Math.max(y0, b.y);
      if (ix <= 0 || iy <= 0) continue;
      const long = b.face?.[0] === "x" ? b.d : b.w, ev = b.face?.[0] === "x" ? y1 - y0 : x1 - x0, inter = b.face?.[0] === "x" ? iy : ix;
      if (inter >= Math.min(long, ev) * 0.5 - 0.01) b.sousEvier = true;
    }
  }
}
