/**
 * Éclairage sous et dans les armoires (lot 3, L1 à L6) : choix du client, suites d'armoires éclairées, quantités pour le
 * métré et le devis de l'électricien, texte du récapitulatif et de la planche. Module PUR (aucun three.js).
 *
 * Styles du registre (scene/styles.ts, groupe « mobilier », surface « armoires » = section « Éclairage et assises ») :
 *  - lumiereSousHauts : aucun | ruban | rondelles | barre (L1) ;
 *  - temperatureDel : 2700 | 3000 | 4000 K (L2), vaut pour toutes les DEL des armoires (et les encastrés s'il est offert) ;
 *  - lumiereCorniche : au-dessus des armoires du haut (L3) ; lumierePlinthe : sous le coup-de-pied des bas (L4) ;
 *  - lumiereInterieur : intérieur des armoires vitrées et des tiroirs (L5) ;
 *  - interrupteurDel : interrupteur mural, gradateur, détecteur de mouvement (L6, texte au devis seulement).
 *
 * Rétrocompatibilité : une scène qui n'offre AUCUN de ces styles garde le rendu d'avant (le soir : ruban DEL sous les
 * armoires du haut, teinte d'origine = « 3000 K »), et rien n'est ajouté au métré ni au devis (la ligne « DEL sous les
 * armoires du haut » d'origine du devis reste). Défauts des gabarits et coquilles = ce même rendu (ruban, 3000 K).
 */

import type { Boite } from "../build/types";
import type { Choix, ConfigScene } from "./schema";

export const SOUS_HAUTS = [
  { cle: "aucun", nom: "Aucune" },
  { cle: "ruban", nom: "Ruban DEL" },
  { cle: "rondelles", nom: "Rondelles (petits spots)" },
  { cle: "barre", nom: "Barre linéaire" },
] as const;
export type SousHauts = (typeof SOUS_HAUTS)[number]["cle"];

export const TEMPERATURES_DEL = [
  { cle: "2700", nom: "2700 K, chaude" },
  { cle: "3000", nom: "3000 K, blanc doux" },
  { cle: "4000", nom: "4000 K, neutre" },
] as const;
export type TemperatureDel = (typeof TEMPERATURES_DEL)[number]["cle"];

export const OUI_NON = [
  { cle: "non", nom: "Non" },
  { cle: "oui", nom: "Oui" },
] as const;

export const INTERRUPTEURS_DEL = [
  { cle: "mural", nom: "Interrupteur" },
  { cle: "gradateur", nom: "Gradateur" },
  { cle: "detecteur", nom: "Détecteur de mouvement" },
] as const;
export type InterrupteurDel = (typeof INTERRUPTEURS_DEL)[number]["cle"];

/** Clés des styles d'éclairage des armoires (ordre de la page client). */
export const CLES_ECLAIRAGE_ARMOIRES = ["lumiereSousHauts", "temperatureDel", "lumiereCorniche", "lumierePlinthe", "lumiereInterieur", "interrupteurDel"] as const;
export type CleEclairageArmoires = (typeof CLES_ECLAIRAGE_ARMOIRES)[number];

/** Défauts des gabarits et coquilles (= rendu d'avant). */
export const DEFAUTS_ECLAIRAGE_ARMOIRES: Record<CleEclairageArmoires, string> = {
  lumiereSousHauts: "ruban", temperatureDel: "3000", lumiereCorniche: "non", lumierePlinthe: "non", lumiereInterieur: "non", interrupteurDel: "mural",
};

/**
 * Couleur des DEL selon la température : `lumiere` = RectAreaLight / projecteur, `bande` = diffuseur émissif.
 * « 3000 » = les valeurs d'origine du moteur (rendu d'avant inchangé).
 */
export const COULEURS_DEL: Record<TemperatureDel, { lumiere: number; bande: number }> = {
  "2700": { lumiere: 0xffbe78, bande: 0xffe0b8 },
  "3000": { lumiere: 0xffd9a8, bande: 0xfff0d8 },
  "4000": { lumiere: 0xfff6ea, bande: 0xfffbf5 },
};

/** Choix d'éclairage des armoires résolus pour le rendu, le métré et le devis. */
export interface EclairageArmoires {
  /** Au moins un style d'éclairage des armoires est offert (sinon : rendu d'avant, rien au métré). */
  offert: boolean;
  sousHauts: SousHauts;
  kelvin: TemperatureDel;
  /** La température est offerte (elle s'applique alors aussi aux encastrés). */
  temperatureOfferte: boolean;
  corniche: boolean;
  plinthe: boolean;
  interieur: boolean;
  interrupteur: InterrupteurDel;
}

const offert = (scene: ConfigScene, k: CleEclairageArmoires) => !!(scene.styles as Record<string, unknown> | undefined)?.[k];
function valeur(scene: ConfigScene, choix: Partial<Choix> | null | undefined, k: CleEclairageArmoires, permises: readonly { cle: string }[]): string | null {
  if (!offert(scene, k)) return null;
  const v = (choix?.styles as Record<string, string> | undefined)?.[k] ?? (scene.styles as Record<string, { defaut: string }>)[k].defaut;
  return permises.some((x) => x.cle === v) ? v : (scene.styles as Record<string, { defaut: string }>)[k].defaut;
}

export function eclairageArmoires(scene: ConfigScene, choix?: Partial<Choix> | null): EclairageArmoires {
  const sh = valeur(scene, choix, "lumiereSousHauts", SOUS_HAUTS) as SousHauts | null;
  const t = valeur(scene, choix, "temperatureDel", TEMPERATURES_DEL) as TemperatureDel | null;
  return {
    offert: CLES_ECLAIRAGE_ARMOIRES.some((k) => offert(scene, k)),
    sousHauts: sh ?? "ruban",
    kelvin: t ?? "3000",
    temperatureOfferte: t !== null,
    corniche: valeur(scene, choix, "lumiereCorniche", OUI_NON) === "oui",
    plinthe: valeur(scene, choix, "lumierePlinthe", OUI_NON) === "oui",
    interieur: valeur(scene, choix, "lumiereInterieur", OUI_NON) === "oui",
    interrupteur: (valeur(scene, choix, "interrupteurDel", INTERRUPTEURS_DEL) as InterrupteurDel | null) ?? "mural",
  };
}

// ------------------------------------------------------------------ suites d'armoires (géométrie, pouces)

/**
 * Suite continue d'armoires le long d'une face : `axe` = axe three.js le long duquel la face s'étend ("z" : la suite
 * suit x du plan, face y± ; "x" : la suite suit y du plan, face x±), `pos` = plan de la face avant, `out` = sens de la
 * face (+1 / −1), `start`/`len` le long de la suite, `z` = bas, `haut` = dessus, `prof` = profondeur.
 */
export interface SuiteArmoires { axe: "x" | "z"; pos: number; out: number; start: number; len: number; z: number; haut: number; prof: number }

function regrouper(bs: Boite[], cleZ: (b: Boite) => number): SuiteArmoires[] {
  const elems = bs.map((e) => {
    const face = e.face ?? "y+";
    const axe: "x" | "z" = face[0] === "x" ? "x" : "z";
    return {
      axe, z: e.z, haut: e.z + e.h, out: face.endsWith("+") ? 1 : -1, cz: cleZ(e),
      pos: face === "x-" ? e.x : face === "x+" ? e.x + e.w : face === "y+" ? e.y + e.d : e.y,
      start: axe === "x" ? e.y : e.x, len: axe === "x" ? e.d : e.w, prof: axe === "x" ? e.w : e.d,
    };
  }).sort((a, b) => a.axe.localeCompare(b.axe) || a.out - b.out || a.pos - b.pos || a.cz - b.cz || a.start - b.start);
  const runs: (SuiteArmoires & { cz: number })[] = [];
  for (const e of elems) {
    const r = runs[runs.length - 1];
    if (r && r.axe === e.axe && r.out === e.out && Math.abs(r.pos - e.pos) < 0.6 && Math.abs(r.cz - e.cz) < 0.6 && e.start <= r.start + r.len + 1) {
      r.len = Math.max(r.len, e.start + e.len - r.start);
      r.z = Math.min(r.z, e.z); r.haut = Math.max(r.haut, e.haut); r.prof = Math.min(r.prof, e.prof);
    } else runs.push({ ...e });
  }
  return runs.map(({ cz: _cz, ...r }) => r);
}

/**
 * Dessus du comptoir sous une armoire du haut (po), null s'il n'y en a pas : comptoir (ou plan de travail) qui touche
 * l'emprise de l'armoire, entre 24 po plus bas et le bas de l'armoire. Une armoire du haut à côté d'un frigo, d'une
 * colonne ou au-dessus du vide n'a pas de DEL dessous (rien à éclairer ; QA 2026-12-05).
 */
export function comptoirSous(h: Boite, boites: Boite[]): number | null {
  let top: number | null = null;
  for (const c of boites) {
    if (c.k !== "comptoir" || c.rot) continue;
    const dessus = c.z + c.h;
    if (dessus > h.z - 0.1 || dessus < h.z - 30) continue;
    if (c.x >= h.x + h.w - 0.5 || h.x >= c.x + c.w - 0.5 || c.y >= h.y + h.d - 0.5 || h.y >= c.y + c.d - 0.5) continue;
    top = Math.max(top ?? -Infinity, dessus);
  }
  return top;
}

/** Armoires du haut au-dessus d'un comptoir (bas entre 50 et 60 po, comptoir dessous). */
export function suitesSousHauts(boites: Boite[]): SuiteArmoires[] {
  return regrouper(boites.filter((b) => b.k === "haut" && !b.rot && !b.coinPart && b.z >= 50 && b.z <= 60 && b.w * b.d > 60 && comptoirSous(b, boites) !== null), (b) => b.z);
}

/** Dessus des armoires du haut et des colonnes qui laissent au moins 6 po sous le plafond (corniche lumineuse). */
export function suitesCorniche(boites: Boite[], plafond: number): SuiteArmoires[] {
  return regrouper(boites.filter((b) => (b.k === "haut" || b.k === "colonne") && !b.rot && !b.coinPart && !b.sousPlancher && b.z + b.h <= plafond - 6 && b.z + b.h >= 60 && b.w * b.d > 60), (b) => b.z + b.h);
}

/** Armoires du bas (et lave-vaisselle) posées au sol avec un coup-de-pied en retrait : plinthe lumineuse. */
export function suitesPlinthe(boites: Boite[]): SuiteArmoires[] {
  return regrouper(boites.filter((b) => (b.k === "caisson" || b.k === "lv") && !!b.face && !b.rot && !b.coinPart && b.z <= 1 && b.h >= 10 && b.w * b.d > 60), () => 0);
}

/** Armoires vitrées (portes de verre) : un ruban à l'intérieur. */
export function armoiresVitrees(boites: Boite[]): Boite[] {
  return boites.filter((b) => b.vitree && !b.sansPortes && !b.rot && (b.k === "haut" || b.k === "colonne" || b.k === "caisson") && Math.min(b.w, b.d) >= 3);
}

/** Rondelles d'une suite : une aux 18 po environ, au moins une. Positions le long de la suite (po depuis `start`). */
export function positionsRondelles(len: number): number[] {
  const n = Math.max(1, Math.ceil((len - 4) / 18));
  return Array.from({ length: n }, (_, i) => ((i + 0.5) * len) / n);
}

// ------------------------------------------------------------------ quantités (métré, devis)

/** Puissance (W) pour dimensionner les transformateurs 24 V (valeurs usuelles, à confirmer avec le produit choisi). */
export const PUISSANCES = { rubanParPi: 4.4, barreParPi: 5, rondelle: 3, cornicheParPi: 4.4, plintheParPi: 2.2, vitree: 4, tiroir: 1 } as const;
/** Transformateur 60 W chargé à 80 %. */
export const TRANSFO_UTILE_W = 48;

export interface QuantitesEclairage {
  /** Pi lin. de ruban ou de barre sous les hauts (0 avec les rondelles). */
  sousHautsPi: number;
  rondelles: number;
  cornichePi: number;
  plinthePi: number;
  vitrees: number;
  tiroirs: number;
  watts: number;
  transformateurs: number;
  /** Commandes murales : DEL sous les hauts, puis corniche et plinthe (une 2e commande). */
  commandes: number;
}

const pi = (po: number) => Math.round((po / 12) * 10) / 10;

/** Quantités de l'éclairage choisi ; `tiroirs` = nombre de tiroirs de la 3D (métré). */
export function quantitesEclairage(e: EclairageArmoires, boites: Boite[], plafond: number, tiroirs: number): QuantitesEclairage {
  const sh = e.sousHauts === "aucun" ? [] : suitesSousHauts(boites);
  const longueur = (rs: SuiteArmoires[], retrait: number) => rs.reduce((s, r) => s + Math.max(0, r.len - retrait), 0);
  const sousHautsPi = e.sousHauts === "ruban" || e.sousHauts === "barre" ? pi(longueur(sh, 3)) : 0;
  const rondelles = e.sousHauts === "rondelles" ? sh.reduce((n, r) => n + positionsRondelles(r.len).length, 0) : 0;
  const cornichePi = e.corniche ? pi(longueur(suitesCorniche(boites, plafond), 2)) : 0;
  const plinthePi = e.plinthe ? pi(longueur(suitesPlinthe(boites), 2)) : 0;
  const vitrees = e.interieur ? armoiresVitrees(boites).length : 0;
  const nTiroirs = e.interieur ? tiroirs : 0;
  const P = PUISSANCES;
  const watts = Math.round(sousHautsPi * (e.sousHauts === "barre" ? P.barreParPi : P.rubanParPi) + rondelles * P.rondelle + cornichePi * P.cornicheParPi
    + plinthePi * P.plintheParPi + vitrees * P.vitree + nTiroirs * P.tiroir);
  const transformateurs = watts > 0 ? Math.ceil(watts / TRANSFO_UTILE_W) : 0;
  const commandes = (sousHautsPi > 0 || rondelles > 0 ? 1 : 0) + (cornichePi > 0 || plinthePi > 0 ? 1 : 0);
  return { sousHautsPi, rondelles, cornichePi, plinthePi, vitrees, tiroirs: nTiroirs, watts, transformateurs, commandes };
}

const fr = (n: number, d = 1) => n.toLocaleString("fr-CA", { maximumFractionDigits: d });
const nomDe = <T extends readonly { cle: string; nom: string }[]>(l: T, v: string) => l.find((x) => x.cle === v)?.nom ?? v;

/** Texte de la commande pour le devis. */
export function texteInterrupteur(i: InterrupteurDel): string {
  return i === "gradateur" ? "gradateur compatible DEL (transformateurs gradables)"
    : i === "detecteur" ? "détecteur de mouvement (sous les armoires ou au mur)"
      : "interrupteur mural";
}

/** Lignes du devis de l'électricien (vide si rien d'offert : la ligne d'origine du devis reste). */
export function lignesDevisElectricien(e: EclairageArmoires, q: QuantitesEclairage): string[] {
  if (!e.offert) return [];
  const out: string[] = [];
  const k = `${e.kelvin} K`;
  if (q.sousHautsPi > 0) out.push(`- DEL sous les armoires du haut : ${e.sousHauts === "barre" ? "barre linéaire en aluminium" : "ruban DEL dans un profilé"}, environ ${fr(q.sousHautsPi)} pi lin., ${k}.`);
  if (q.rondelles > 0) out.push(`- Rondelles DEL sous les armoires du haut : ${q.rondelles}, environ 18 po entre elles, ${k}.`);
  if (q.cornichePi > 0) out.push(`- Corniche lumineuse au-dessus des armoires : ruban DEL, environ ${fr(q.cornichePi)} pi lin., ${k}.`);
  if (q.plinthePi > 0) out.push(`- Plinthe lumineuse sous les armoires du bas : ruban DEL sous la caisse, environ ${fr(q.plinthePi)} pi lin., ${k}.`);
  if (q.vitrees + q.tiroirs > 0) {
    const d = [q.vitrees ? `${q.vitrees} armoire${q.vitrees > 1 ? "s" : ""} vitrée${q.vitrees > 1 ? "s" : ""}` : "", q.tiroirs ? `${q.tiroirs} tiroir${q.tiroirs > 1 ? "s" : ""}` : ""].filter(Boolean).join(" et ");
    out.push(`- Lumière intérieure : ${d} ; s'allume à l'ouverture (interrupteur de porte), ${k}.`);
  }
  if (q.watts > 0) {
    out.push(`- Transformateurs 24 V : ${q.transformateurs} de 60 W (environ ${fr(q.watts, 0)} W au total), cachés dans les armoires ; sur un circuit d'éclairage 15 A de la cuisine.`);
    if (q.commandes > 0) out.push(`- Commande : ${texteInterrupteur(e.interrupteur)}${q.commandes > 1 ? " pour les DEL sous les armoires ; corniche et plinthe sur une 2e commande" : ""}.`);
  }
  return out;
}

/** Texte du récapitulatif (une ligne) ; null si rien d'offert. */
export function texteEclairageArmoires(e: EclairageArmoires, scene: ConfigScene): string | null {
  if (!e.offert) return null;
  const d: string[] = [];
  if (offert(scene, "lumiereSousHauts")) d.push(e.sousHauts === "aucun" ? "rien sous les armoires du haut" : `${nomDe(SOUS_HAUTS, e.sousHauts).toLowerCase()} sous les armoires du haut`);
  if (e.corniche) d.push("au-dessus des armoires");
  if (e.plinthe) d.push("plinthe lumineuse");
  if (e.interieur) d.push("dans les armoires vitrées et les tiroirs");
  const allume = e.sousHauts !== "aucun" || e.corniche || e.plinthe || e.interieur;
  if (allume && e.temperatureOfferte) d.push(nomDe(TEMPERATURES_DEL, e.kelvin).replace(/,/, ""));
  if (allume && offert(scene, "interrupteurDel")) d.push(nomDe(INTERRUPTEURS_DEL, e.interrupteur).toLowerCase());
  return d.length ? `Éclairage des armoires : ${d.join(", ")}` : null;
}

/** Disponibilité dans le plan (règles, page client). */
export function disponibilite(boites: Boite[], plafond: number): { sousHauts: boolean; corniche: boolean; plinthe: boolean; vitrees: boolean } {
  return { sousHauts: suitesSousHauts(boites).length > 0, corniche: suitesCorniche(boites, plafond).length > 0, plinthe: suitesPlinthe(boites).length > 0, vitrees: armoiresVitrees(boites).length > 0 };
}

/** Un choix qui allume une lumière des armoires (la page client passe alors au soir pour la montrer). */
export function allumeLaLumiere(styles: Partial<Record<string, string>> | undefined): boolean {
  if (!styles) return false;
  return Object.entries(styles).some(([k, v]) => (k === "lumiereSousHauts" && v !== "aucun") || (k === "temperatureDel" && !!v)
    || ((k === "lumiereCorniche" || k === "lumierePlinthe" || k === "lumiereInterieur") && v === "oui"));
}

/** Lignes du métré (pi lin. de DEL, rondelles, transformateurs) ; vide si rien d'offert. */
export function lignesMetreEclairage(e: EclairageArmoires, boites: Boite[], plafond: number, tiroirs: number): { cle: string; poste: string; quantiteNette: number; unite: "pi lin." | "un."; note?: string }[] {
  if (!e.offert) return [];
  const q = quantitesEclairage(e, boites, plafond, tiroirs);
  const k = `${e.kelvin} K`;
  const out: { cle: string; poste: string; quantiteNette: number; unite: "pi lin." | "un."; note?: string }[] = [];
  if (q.sousHautsPi > 0) out.push({ cle: "del-sous-hauts", poste: e.sousHauts === "barre" ? "Barres DEL sous les armoires du haut" : "Ruban DEL sous les armoires du haut", quantiteNette: q.sousHautsPi, unite: "pi lin.", note: `${k}, profilé et diffuseur` });
  if (q.rondelles > 0) out.push({ cle: "del-rondelles", poste: "Rondelles DEL sous les armoires du haut", quantiteNette: q.rondelles, unite: "un.", note: `${k}, environ 18 po entre elles` });
  if (q.cornichePi > 0) out.push({ cle: "del-corniche", poste: "Ruban DEL au-dessus des armoires (corniche)", quantiteNette: q.cornichePi, unite: "pi lin.", note: k });
  if (q.plinthePi > 0) out.push({ cle: "del-plinthe", poste: "Plinthe lumineuse (ruban DEL)", quantiteNette: q.plinthePi, unite: "pi lin.", note: k });
  if (q.vitrees + q.tiroirs > 0) out.push({ cle: "del-interieur", poste: "Lumière intérieure (armoires vitrées, tiroirs)", quantiteNette: q.vitrees + q.tiroirs, unite: "un.", note: `${q.vitrees} armoire(s) vitrée(s), ${q.tiroirs} tiroir(s), interrupteur de porte` });
  if (q.transformateurs > 0) out.push({ cle: "del-transformateurs", poste: "Transformateurs DEL 24 V (60 W)", quantiteNette: q.transformateurs, unite: "un.", note: `environ ${fr(q.watts, 0)} W ; commande : ${texteInterrupteur(e.interrupteur)}` });
  return out;
}
