/**
 * Traduction configurateur 3D → codes Milmonde (plan Milmonde §4). Module PUR, testé (traduire.test.ts).
 *
 * Entrée : la scène et les choix (version figée : signée en priorité, sinon les choix du client appliqués), le catalogue
 * Milmonde (modules avec plages, ligne validée ou non), l'en-tête par défaut du fabricant et la traduction des finis
 * choisis (FiniCatalogue.refFabricant). Sortie : en-tête de la page de présentation, LISTE DES MODULES, LISTE DES
 * ACCESSOIRES et avertissements.
 *
 * Les caissons viennent du même découpage que le métré et l'export de l'ébéniste (construireBoites + façades) : une boîte
 * d'armoire = une ligne. Les règles (§4.1 à §4.3) choisissent le code ; une dimension hors plage donne un avertissement,
 * jamais un refus (Milmonde fait du sur mesure). Pentures et côtés finis déduits sont marqués « à confirmer ».
 */
import { construireBoites, modulesActifs, type Boite } from "@/lib/configurateur-3d/build";
import { completerChoix, type Choix, type ConfigScene, type Module } from "@/lib/configurateur-3d/scene/schema";
import { bancTiroirs, estArmoire, facadesDe, repereFace } from "@/lib/configurateur-3d/rendu/ouvrants";
import { styleArmoiresDe, zoneArmoiresDe, type ZoneArmoires } from "@/lib/configurateur-3d/scene/armoires";
import { STYLES_ARMOIRES } from "@/lib/configurateur-3d/scene/styles";
import { calculerMoulures } from "@/lib/configurateur-3d/scene/moulures";
import { debutAGauche } from "@/lib/configurateur-3d/caissons-ebeniste";
import {
  dansPlage, dec, seiziemes,
  type Avertissement, type EnteteFabricant, type GeoLigne, type LigneAccessoire, type LigneModule, type ModuleCatalogue, type TraductionFabricant,
} from "../types";

/** Standards Milmonde (spec book p. 111 et 204). */
export const STANDARDS_MILMONDE = {
  hauteurBas: 34.75,
  /** Bas plus haut (BH, ex. comptoir de bar). */
  hauteurBasHaute: 40.75,
  profondeurBas: 23.75,
  hauteurVanite: 33,
  profondeurVanite: 21.75,
  profondeurHaut: 12.75,
  profondeurHautFrigo: 24.75,
  profondeurColonne: 23.75,
  coupDePied: 4.5,
  /** Moulures et plinthes vendues en longueurs de 96 po. */
  longueurMoulure: 96,
} as const;

/** Traduction d'un fini choisi pour Milmonde (FiniCatalogue.refFabricant.milmonde). */
export interface RefFiniMilmonde {
  typePorte?: string;
  modele?: string;
  materiau?: string;
  essence?: string;
  couleur?: string;
  finition?: string;
  lustre?: string;
}

export interface FiniChoisi {
  cle: string;
  nom: string;
  ref?: RefFiniMilmonde | null;
}

export interface EntreeTraduction {
  scene: ConfigScene;
  choix?: Partial<Choix> | null;
  catalogue: ModuleCatalogue[];
  /** En-tête par défaut (FabricantArmoires.enteteDefaut). */
  enteteDefaut?: Partial<EnteteFabricant>;
  /** Fini choisi par rôle d'armoires (armoiresHaut, armoiresBas, armoiresIlot) avec sa traduction Milmonde. */
  finis?: Partial<Record<"armoiresHaut" | "armoiresBas" | "armoiresIlot", FiniChoisi>>;
  /** Moulures choisies par l'admin (sinon TM-116 et BB-100). */
  moulures?: { couronne?: string; plinthe?: string; cacheLumiere?: string };
}

const r16 = seiziemes;
const centre = (b: Boite): [number, number] => [b.x + b.w / 2, b.y + b.d / 2];

function dansPolygone(p: [number, number], poly: [number, number][]): boolean {
  let dedans = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}

/** Code complet au format Milmonde : CODE + largeur (« - » si le code finit par un chiffre), puis -hauteur-profondeur si non standard. */
export function codeCompletMilmonde(code: string, largeur: number, hauteur: number, profondeur: number, std: { hauteur?: number; profondeur?: number }): string {
  const sep = /\d$/.test(code) ? "-" : "";
  const base = `${code}${sep}${dec(largeur)}`;
  const hStd = std.hauteur !== undefined && Math.abs(hauteur - std.hauteur) < 1 / 32;
  const pStd = std.profondeur !== undefined && Math.abs(profondeur - std.profondeur) < 1 / 32;
  return hStd && pStd ? base : `${base}-${dec(hauteur)}-${dec(profondeur)}`;
}

type Niveau = "bas" | "haut" | "colonne" | "vanite";

interface Choisi {
  code: string;
  niveau: Niveau;
  description: string;
  options?: string[];
  interieurFini?: boolean;
  aValider?: string;
}

/** Règles §4.1 : le code Milmonde d'une boîte d'armoire selon son module et ses façades. */
function choisirCode(b: Boite, mod: Module | undefined, portes: number, tiroirs: number, rang: number): Choisi {
  const t = mod?.type;
  // ---------------------------------------------------------- coins (scene/coins.ts)
  if (b.coin) {
    const bas = b.coin.niveau === "bas";
    const ty = b.coin.type;
    if (bas) {
      if (ty === "carrousel") return { code: "BER", niveau: "bas", description: "Coin du bas, carrousel (easy reach 90°)" };
      if (ty === "diagonale") return { code: "BCD", niveau: "bas", description: "Coin du bas en diagonale (porte à 45°)" };
      if (ty === "tablettesOuvertes") return { code: "BC", niveau: "bas", description: "Coin du bas, tablettes ouvertes", aValider: "Coin à tablettes ouvertes : pas de code direct, BC à confirmer ou sur mesure." };
      return { code: tiroirs ? "BBC" : "BC", niveau: "bas", description: "Coin aveugle du bas (porte et panneau mort)" };
    }
    if (ty === "carrousel") return { code: "WER", niveau: "haut", description: "Coin du haut, easy reach 90°" };
    if (ty === "diagonale") return { code: "WCD", niveau: "haut", description: "Coin du haut en diagonale 45°" };
    return { code: "WC", niveau: "haut", description: "Coin aveugle du haut" };
  }
  // ---------------------------------------------------------- vanité
  if (t === "vanite") {
    if (b.sousEvier || (portes && !tiroirs)) return { code: "SV-FD", niveau: "vanite", description: "Vanité sous lavabo, faux tiroir + portes" };
    if (tiroirs >= 4 && !portes) return { code: "VD4", niveau: "vanite", description: "Vanité, banc de 4 tiroirs" };
    if (tiroirs >= 2 && !portes) return { code: "VD3", niveau: "vanite", description: "Vanité, banc de 3 tiroirs" };
    return { code: "VD", niveau: "vanite", description: "Vanité, tiroir + portes" };
  }
  // ---------------------------------------------------------- colonnes
  if (b.k === "colonne") {
    if (t === "buffet") return { code: "BUF", niveau: "colonne", description: "Buffet pleine hauteur" };
    const niches = b.niches ?? [];
    const four = niches.filter((n) => n.genre === "four").length, micro = niches.filter((n) => n.genre === "microOndes").length;
    if (four >= 2) return { code: "DOC", niveau: "colonne", description: "Colonne double four" };
    if (four && micro) return { code: "MOC", niveau: "colonne", description: "Colonne micro-ondes + four" };
    if (four) return { code: "SOC", niveau: "colonne", description: "Colonne four simple" };
    if (micro) return { code: "SMO", niveau: "colonne", description: "Colonne micro-ondes (51 po du plancher)" };
    if (t === "cellier") return { code: "P", niveau: "colonne", description: "Cellier pleine hauteur", interieurFini: true, aValider: "Cellier pleine hauteur : pas de code direct (WRWR / WSWR mural ou BRWR / BSWR bas) ; sur mesure avec note." };
    if (repereFace(b).len < 29.5 && !tiroirs) return { code: "U", niveau: "colonne", description: "Colonne étroite (armoire utilitaire)" };
    if (tiroirs >= 3) return { code: "P3D", niveau: "colonne", description: "Garde-manger, 3 tiroirs + portes" };
    if (tiroirs >= 1) return { code: "P1D", niveau: "colonne", description: "Garde-manger, 1 tiroir + portes" };
    return { code: "P", niveau: "colonne", description: "Garde-manger pleine hauteur" };
  }
  // ---------------------------------------------------------- haut
  if (b.k === "haut") {
    if (t === "garageElectros") {
      const p = (mod as { porte?: string }).porte;
      if (p === "rideau") return { code: "CTAM", niveau: "haut", description: "Garage à électros sur comptoir, rideau (tambour)" };
      if (p === "relevante") return { code: "WFD", niveau: "haut", description: "Garage à électros, porte relevante" };
      return { code: "W", niveau: "haut", description: "Garage à électros sur comptoir, portes battantes" };
    }
    if (t === "frigoEncastre") return { code: "W", niveau: "haut", description: "Armoire au-dessus du frigo (profondeur du frigo)" };
    if (t === "microHotte") return { code: "W", niveau: "haut", description: "Armoire au-dessus du micro-ondes à hotte" };
    if (t === "hotteEncastree") return { code: "W", niveau: "haut", description: "Armoire avec hotte encastrée dessous (boîte de hotte HCB en accessoire)" };
    if (t === "cellier") return { code: "WSWR", niveau: "haut", description: "Cellier mural (casiers carrés)", interieurFini: true, aValider: "Cellier mural : WSWR, WDWR ou WRWR selon les casiers voulus." };
    if (t === "tablettes") return { code: "WMS", niveau: "haut", description: "Tablettes murales" };
    if (b.sansPortes) return { code: "TD", niveau: "haut", description: "Armoire du haut ouverte (tablettes déco)", interieurFini: true };
    if (b.vitree) return { code: "W", niveau: "haut", description: "Armoire du haut, portes vitrées (porte à cadre LITE)", interieurFini: true, options: ["Portes vitrées (LITE), intérieur fini"] };
    if (t === "armoireJusquauComptoir") return { code: "W", niveau: "haut", description: "Armoire posée sur le comptoir" };
    if (t === "peninsule") return { code: "WP", niveau: "haut", description: "Armoire murale de péninsule (portes devant et derrière)" };
    return { code: "W", niveau: "haut", description: "Armoire du haut" };
  }
  // ---------------------------------------------------------- bas (caissons, îlot, péninsule)
  if (t === "peninsule") return tiroirs ? { code: "BPD", niveau: "bas", description: "Péninsule, tiroir + portes (devant et derrière)" } : { code: "BP", niveau: "bas", description: "Péninsule, portes devant et derrière" };
  if (t === "plaqueEtFour") {
    const four = (mod as { four?: boolean }).four !== false;
    return four ? { code: "BO", niveau: "bas", description: "Bas pour four sous la plaque" } : { code: "SB-FD", niveau: "bas", description: "Bas sous la plaque de cuisson, faux tiroir + portes" };
  }
  if (t === "tiroirElectro") return { code: "BMOD", niveau: "bas", description: "Bas sous tiroir micro-ondes / réchaud", aValider: "Tiroir électro : BMOD à confirmer selon l'appareil (fiche technique)." };
  if (t === "cellier") return { code: "BSWR", niveau: "bas", description: "Cellier sous le comptoir (casiers carrés)", interieurFini: true, aValider: "Cellier du bas : BSWR, BDWR ou BRWR selon les casiers voulus." };
  if (t === "buffet") return { code: tiroirs ? "BBUF-FD" : "BBUF", niveau: "bas", description: "Bas de buffet" };
  if (b.sousEvier) return { code: "SB-FD", niveau: "bas", description: "Bas d'évier, faux tiroir + portes" };
  const banc = bancTiroirs(b);
  const ilot = t === "ilot" ? (rang > 0 ? "Îlot, côté des tabourets : " : "Îlot : ") : "";
  if (banc >= 2) return { code: `DB${banc}`, niveau: "bas", description: `${ilot}banc de ${banc} tiroirs` };
  if (!portes && tiroirs) return { code: `DB${Math.min(5, Math.max(2, tiroirs))}`, niveau: "bas", description: `${ilot}banc de tiroirs` };
  if (!tiroirs && Math.abs((b.hauteurCaisse ?? b.h) - STANDARDS_MILMONDE.hauteurBasHaute) <= 1.25) return { code: "BH", niveau: "bas", description: `${ilot}bas haut (40-3/4 po), porte${portes > 1 ? "s" : ""} pleine hauteur` };
  if (tiroirs) return { code: "BD", niveau: "bas", description: `${ilot}bas, tiroir + porte${portes > 1 ? "s" : ""}` };
  return { code: "B", niveau: "bas", description: `${ilot}bas, porte${portes > 1 ? "s" : ""} pleine hauteur` };
}

/** Dimensions Milmonde d'une boîte : standards quand la 3D en est proche (± 1 po), valeur réelle sinon. */
function dimensions(b: Boite, niveau: Niveau, mod: Module | undefined): { largeur: number; hauteur: number; profondeur: number; std: { hauteur?: number; profondeur?: number } } {
  const rf = repereFace(b);
  const largeur = r16(rf.len);
  const hReel = r16(b.hauteurCaisse ?? b.h);
  const pReel = r16(rf.prof);
  const S = STANDARDS_MILMONDE;
  if (niveau === "bas") {
    const haut = Math.abs(hReel - S.hauteurBasHaute) <= 1.25;
    const hauteur = haut ? S.hauteurBasHaute : Math.abs(hReel - S.hauteurBas) <= 1.25 ? S.hauteurBas : hReel;
    const profondeur = pReel >= 21.5 && pReel <= 27 ? S.profondeurBas : pReel;
    return { largeur, hauteur, profondeur, std: { hauteur: haut ? S.hauteurBasHaute : S.hauteurBas, profondeur: pReel >= 21.5 ? S.profondeurBas : pReel } };
  }
  if (niveau === "vanite") {
    const hauteur = Math.abs(hReel - S.hauteurVanite) <= 1.5 ? S.hauteurVanite : hReel;
    const profondeur = pReel >= 19 && pReel <= 23 ? S.profondeurVanite : pReel;
    return { largeur, hauteur, profondeur, std: { hauteur: S.hauteurVanite, profondeur: S.profondeurVanite } };
  }
  if (niveau === "colonne") {
    const profondeur = pReel >= 21.5 && pReel <= 27 ? S.profondeurColonne : pReel;
    return { largeur, hauteur: hReel, profondeur, std: {} };
  }
  const frigo = mod?.type === "frigoEncastre" || pReel > 20;
  const profondeur = frigo ? S.profondeurHautFrigo : pReel <= 14.5 ? S.profondeurHaut : pReel;
  return { largeur, hauteur: hReel, profondeur, std: {} };
}

/** Segment occupé par une boîte le long d'un axe (plan). */
const intervalle = (b: Boite, axe: "x" | "y"): [number, number] => (axe === "x" ? [b.x, b.x + b.w] : [b.y, b.y + b.d]);
const chevauche = (a: [number, number], c: [number, number], marge = 0.5) => Math.min(a[1], c[1]) - Math.max(a[0], c[0]) > marge;

/**
 * Côtés finis (§4.2) : un bout est fini quand rien ne le touche (ni armoire, ni électro, ni mur) ; dessous d'une armoire
 * du haut fini quand il est visible (pas collé sur un frigo, une hotte ou un micro-ondes).
 */
function cotesFinisDe(b: Boite, toutes: Boite[], niveau: Niveau, _ilot: boolean): string {
  const rf = repereFace(b);
  const long: "x" | "y" = rf.axe === "x" ? "y" : "x";
  const prof: "x" | "y" = long === "x" ? "y" : "x";
  const [s0, s1] = intervalle(b, long);
  const z = [b.z, b.z + b.h] as [number, number];
  const solide = (o: Boite) => o !== b && (estArmoire(o) || o.k === "electro" || o.k === "mur" || o.k === "boite" || o.k === "porte") && !o.debordComptoir;
  const touche = (bout: number) =>
    toutes.some((o) => {
      if (!solide(o)) return false;
      if (!chevauche(intervalle(o, prof), intervalle(b, prof), 1)) return false;
      if (!chevauche([o.z, o.z + o.h], z, 2)) return false;
      const [o0, o1] = intervalle(o, long);
      return Math.abs(o0 - bout) < 1 || Math.abs(o1 - bout) < 1 || (o0 < bout - 0.5 && o1 > bout + 0.5);
    });
  const debutLibre = !touche(s0), finLibre = !touche(s1);
  const aGauche = debutAGauche(b.face);
  const g = aGauche ? debutLibre : finLibre;
  const d = aGauche ? finLibre : debutLibre;
  const cotes: string[] = [];
  if (g) cotes.push("G");
  if (d) cotes.push("D");
  if (niveau === "haut" && b.k === "haut") {
    const dessousCache = toutes.some((o) => o !== b && (o.k === "electro" || o.hotte || o.k === "haut") && chevauche(intervalle(o, "x"), intervalle(b, "x"), 1) && chevauche(intervalle(o, "y"), intervalle(b, "y"), 1) && Math.abs(o.z + o.h - b.z) < 4);
    if (!dessousCache) cotes.push("B");
  }
  return cotes.join("-");
}

const NOMS_ELECTROS: Partial<Record<Module["type"], string>> = {
  cuisiniere: "Cuisinière", laveVaisselle: "Lave-vaisselle", frigoEncastre: "Réfrigérateur", plaqueEtFour: "Plaque de cuisson + four",
  hotteEncastree: "Hotte encastrée", hotteCheminee: "Hotte cheminée", microHotte: "Micro-ondes à hotte", refroidisseur: "Refroidisseur",
  tiroirElectro: "Tiroir micro-ondes / réchaud",
};

function enteteDe(e: EntreeTraduction, choix: Choix, electros: string[]): EnteteFabricant {
  const d = e.enteteDefaut ?? {};
  const ref = (r: "armoiresHaut" | "armoiresBas" | "armoiresIlot") => e.finis?.[r]?.ref ?? null;
  const principal = ref("armoiresBas") ?? ref("armoiresHaut");
  const nomStyle = (z: ZoneArmoires) => STYLES_ARMOIRES.find((s) => s.cle === styleArmoiresDe(choix, z))?.nom ?? styleArmoiresDe(choix, z);
  const style = (z: ZoneArmoires, r: "armoiresHaut" | "armoiresBas" | "armoiresIlot") => ref(r)?.modele ?? nomStyle(z);
  const couleurs = (["armoiresHaut", "armoiresBas", "armoiresIlot"] as const)
    .filter((r) => e.finis?.[r])
    .map((r) => `${r === "armoiresHaut" ? "Haut" : r === "armoiresBas" ? "Bas" : "Îlot"} : ${e.finis![r]!.ref?.couleur ?? e.finis![r]!.nom}`);
  return {
    ...d,
    materiel: principal?.materiau ?? principal?.typePorte ?? d.materiel,
    essence: principal?.essence ?? d.essence,
    couleur: couleurs.length ? couleurs.join(" ; ") : d.couleur,
    lustre: principal?.lustre ?? d.lustre,
    styleHaut: style("haut", "armoiresHaut"),
    styleBas: style("bas", "armoiresBas"),
    styleIlot: e.scene.finis.armoiresIlot || choix.styles?.styleArmoiresIlot ? style("ilot", "armoiresIlot") : undefined,
    electros: electros.length > 0,
    listeElectros: electros,
  };
}

/** Traduit une version figée du configurateur en dossier Milmonde (en-tête, modules, accessoires, avertissements). */
export function traduireMilmonde(e: EntreeTraduction): TraductionFabricant {
  const choix = completerChoix(e.scene, e.choix);
  const boites = construireBoites(e.scene, choix);
  const contexte = e.scene.pieces.filter((p) => p.contexte);
  const horsContexte = (b: Boite) => !contexte.some((p) => dansPolygone(centre(b), p.polygone));
  const moduleDe = new Map<string, Module>();
  for (const a of modulesActifs(e.scene, choix)) moduleDe.set(a.module.id ?? a.chemin, a.module);
  const parCode = new Map(e.catalogue.map((m) => [m.code, m]));

  const lignes: LigneModule[] = [];
  const accessoires: LigneAccessoire[] = [];
  const avert: Avertissement[] = [];
  const ajouterAcc = (a: Omit<LigneAccessoire, "ligne">) => accessoires.push({ ligne: accessoires.length + 1, ...a });

  const rangs = new Map<string, number>();
  const ordreNiveau: Record<Niveau, number> = { haut: 0, colonne: 1, bas: 2, vanite: 3 };
  const brutes: (Omit<LigneModule, "ligne"> & { ordre: number; tri: number; aValider?: string })[] = [];
  let ordre = 0;
  let longueurBas = 0;

  for (const b of boites) {
    const m = b.module ?? "_";
    const rang = rangs.get(m) ?? 0;
    rangs.set(m, rang + 1);
    if (!estArmoire(b) || !horsContexte(b)) continue;
    if (b.coinPart && !b.coin) continue; // jambe d'un coin : la ligne est portée par la première jambe
    const mod = b.module ? moduleDe.get(b.module) : undefined;
    const rf = repereFace(b);
    if (b.k === "lv") {
      if (b.facadeElectro) continue; // lave-vaisselle à façade d'appareil : rien à fabriquer
      ajouterAcc({ qte: 1, code: "PANNEAU LV", edge: "", cotesFinis: 1, description: `Panneau de lave-vaisselle intégré (fausse porte non percée), ${dec(rf.len)} × ${dec(b.h)} po`, dimensions: { longueur: r16(rf.len), hauteur: r16(b.h) } });
      continue;
    }
    if (rf.len < 6) {
      // remplissage (filler) : accessoire F à la largeur mesurée
      const murF = mod && "mur" in mod && typeof (mod as { mur?: unknown }).mur === "string" ? (mod as { mur: string }).mur : undefined;
      ajouterAcc({ qte: 1, code: "F", edge: "", cotesFinis: 1, description: `Filler droit ${dec(rf.len)} × ${dec(b.hauteurCaisse ?? b.h)} po`, dimensions: { longueur: r16(rf.len), hauteur: r16(b.hauteurCaisse ?? b.h) }, geo: { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.d, z0: b.z, z1: b.z + (b.hauteurCaisse ?? b.h), face: (b.face ?? "y+") as GeoLigne["face"] }, mur: murF });
      continue;
    }
    const facades = facadesDe(b, `${m}#${rang}`);
    const zone = zoneArmoiresDe(b) ?? "bas";
    const relevante = mod?.type === "garageElectros" && (mod as { porte?: string }).porte === "relevante";
    const placement = mod && "mur" in mod && typeof (mod as { mur?: unknown }).mur === "string" ? { mur: (mod as { mur: string }).mur, position: (mod as { de?: number }).de } : {};
    const cotes = cotesFinisDe(b, boites, b.k === "haut" ? "haut" : "bas", !!b.ilot).split("-").filter(Boolean);
    if (b.k === "caisson" && !b.coin) longueurBas += rf.len;

    // Une boîte du configurateur peut couvrir toute une rangée (« 5 portes, 104 po ») : on la découpe en caissons selon
    // ses colonnes de façades, 2 colonnes par caisson au plus, sans dépasser la largeur permise du code (48 po au plus).
    // Rangée d'évier découpée : seul le caisson sous la cuve (module « evier » au-dessus, sinon le milieu) reste SB-FD.
    const nCols = Math.max(1, ...facades.map((o) => o.i + 1));
    const dw = rf.len / nCols;
    const chTout = choisirCode(b, mod, facades.filter((o) => o.genre === "porte").length, facades.filter((o) => o.genre === "tiroir").length, rang);
    const maxCode = parCode.get(chTout.code)?.largeur?.[1] ?? 48;
    const parCaisson = rf.len > maxCode && nCols > 1 && !b.coin ? Math.max(1, Math.min(2, Math.floor(Math.min(48, maxCode) / dw + 1e-6))) : nCols;
    const groupes: number[][] = [];
    for (let c = 0; c < nCols; c += parCaisson) groupes.push(Array.from({ length: Math.min(parCaisson, nCols - c) }, (_, k) => c + k));
    // ordre visuel, de gauche à droite (les colonnes vont du début « a » de la face vers sa fin)
    const aGauche = debutAGauche(b.face);
    const visuels = aGauche ? groupes : [...groupes].reverse();
    let groupeEvier = -1;
    if (b.sousEvier && groupes.length > 1) {
      const cuve = boites.find((o) => o.module && moduleDe.get(o.module)?.type === "evier" && chevauche(intervalle(o, "x"), intervalle(b, "x"), 1) && chevauche(intervalle(o, "y"), intervalle(b, "y"), 1));
      const c = cuve ? (rf.axe === "x" ? cuve.y + cuve.d / 2 : cuve.x + cuve.w / 2) - rf.start : rf.len / 2;
      const col = Math.min(nCols - 1, Math.max(0, Math.floor(c / dw)));
      groupeEvier = groupes.findIndex((g) => g.includes(col));
    }
    visuels.forEach((cols, gi) => {
      const f = facades.filter((o) => cols.includes(o.i));
      const portes = f.filter((o) => o.genre === "porte").length;
      const tiroirs = f.filter((o) => o.genre === "tiroir").length;
      const sousCuve = groupeEvier < 0 || groupes.indexOf(cols) === groupeEvier;
      const a0 = rf.start + cols[0] * dw, a1 = rf.start + (cols[cols.length - 1] + 1) * dw;
      const geo: GeoLigne = rf.axe === "x"
        ? { x0: b.x, x1: b.x + b.w, y0: a0, y1: a1, z0: b.z, z1: b.z + (b.hauteurCaisse ?? b.h), face: (b.face ?? "y+") as GeoLigne["face"] }
        : { x0: a0, x1: a1, y0: b.y, y1: b.y + b.d, z0: b.z, z1: b.z + (b.hauteurCaisse ?? b.h), face: (b.face ?? "y+") as GeoLigne["face"] };
      const ch = groupes.length === 1 ? chTout : choisirCode(sousCuve ? b : { ...b, sousEvier: false, tiroir: false }, mod, portes, tiroirs, rang);
      const dimB = dimensions(b, ch.niveau, mod);
      const largeur = groupes.length === 1 ? dimB.largeur : r16(dw * cols.length);
      const portesF = f.filter((o) => o.genre === "porte");
      const pentures = relevante ? "H" : portesF.length >= 2 ? "G-D" : portesF.length === 1 ? ((portesF[0].charniere === "a") === aGauche ? "G" : "D") : "";
      const cotesSeg = cotes.filter((c) => c === "B" || (c === "G" && gi === 0) || (c === "D" && gi === visuels.length - 1));
      brutes.push({
        qte: 1,
        code: ch.code,
        largeur,
        hauteur: dimB.hauteur,
        profondeur: dimB.profondeur,
        codeComplet: codeCompletMilmonde(ch.code, largeur, dimB.hauteur, dimB.profondeur, dimB.std),
        pentures,
        penturesAConfirmer: !relevante && portesF.length > 0,
        cotesFinis: ["G", "D", "H", "B"].filter((c) => cotesSeg.includes(c)).join("-"),
        interieurFini: !!ch.interieurFini,
        description: [ch.description, portes ? `${portes} porte${portes > 1 ? "s" : ""}` : null, tiroirs ? `${tiroirs} tiroir${tiroirs > 1 ? "s" : ""}` : null, groupes.length > 1 ? `caisson ${gi + 1} de ${groupes.length} de la rangée` : null].filter(Boolean).join(", "),
        options: [...(ch.options ?? []), ...(gi === 0 ? (b.amenagements ?? []).map((a) => `Aménagement : ${a}`) : [])],
        zone,
        moduleSceneId: b.module,
        ...placement,
        geo,
        source: "auto",
        ordre: ordre++,
        tri: ordreNiveau[ch.niveau],
        aValider: ch.aValider,
      });
    });
  }

  brutes.sort((a, c) => a.tri - c.tri || a.ordre - c.ordre);
  brutes.forEach(({ ordre: _o, tri: _t, aValider, ...l }, i) => {
    const ligne: LigneModule = { ligne: i + 1, ...l };
    lignes.push(ligne);
    const cat = parCode.get(l.code);
    if (!cat) avert.push({ niveau: "bloquant", ligne: ligne.ligne, message: `Code ${l.code} absent du catalogue Milmonde.` });
    else {
      if (!cat.valide) avert.push({ niveau: "info", ligne: ligne.ligne, message: `${l.code} : ligne du catalogue pas encore validée contre le spec book (p. ${cat.pageSpecBook ?? "?"}).` });
      const hors = [
        !dansPlage(l.largeur, cat.largeur) ? `largeur ${dec(l.largeur)} (permis ${cat.largeur![0]} à ${cat.largeur![1]})` : null,
        !dansPlage(l.hauteur, cat.hauteur) ? `hauteur ${dec(l.hauteur)} (permis ${cat.hauteur![0]} à ${cat.hauteur![1]})` : null,
        !dansPlage(l.profondeur, cat.profondeur) ? `profondeur ${dec(l.profondeur)} (permis ${cat.profondeur![0]} à ${cat.profondeur![1]})` : null,
      ].filter(Boolean);
      if (hors.length) avert.push({ niveau: "attention", ligne: ligne.ligne, message: `${l.codeComplet} hors plage : ${hors.join(", ")}. Surcharge possible ou code sur mesure.` });
    }
    if (aValider) avert.push({ niveau: "attention", ligne: ligne.ligne, message: aValider });
  });
  if (lignes.some((l) => l.penturesAConfirmer)) avert.push({ niveau: "attention", message: "Pentures déduites automatiquement : à confirmer ligne par ligne (erreur la plus fréquente selon Milmonde)." });

  // ---------------------------------------------------------- accessoires (§4.3)
  const mo = calculerMoulures(e.scene, choix, boites);
  const longueurs96 = (l: number) => Math.max(1, Math.ceil(l / STANDARDS_MILMONDE.longueurMoulure));
  const totalTrace = (g: string) => mo.traces.filter((t) => t.genre === g).reduce((s, t) => s + (t.longueur ?? 0), 0);
  const couronne = totalTrace("couronne");
  if (couronne > 0) ajouterAcc({ qte: longueurs96(couronne), code: e.moulures?.couronne ?? "TM-116", edge: "", cotesFinis: null, description: `Moulure couronne, longueurs de 96 po (total mesuré ${dec(couronne)} po)` });
  const cache = totalTrace("cacheLumiere");
  if (cache > 0) ajouterAcc({ qte: longueurs96(cache), code: e.moulures?.cacheLumiere ?? "LV-100", edge: "", cotesFinis: null, description: `Cache-lumière, longueurs de 96 po (total mesuré ${dec(cache)} po)` });
  if (longueurBas > 0) ajouterAcc({ qte: longueurs96(longueurBas), code: e.moulures?.plinthe ?? "BB-100", edge: "", cotesFinis: null, description: `Plinthe du coup-de-pied (${STANDARDS_MILMONDE.coupDePied} po), longueurs de 96 po (total mesuré ${dec(longueurBas)} po) : à confirmer` });
  for (const p of mo.pieces.filter((x) => x.genre === "panneauFin")) {
    ajouterAcc({ qte: 1, code: "PAN", edge: "", cotesFinis: 2, description: `Panneau de fin ${dec(p.saillie || p.largeur)} × ${dec(p.z1 - p.z0)} po${p.palier ? " (palier entre armoires du haut)" : ""}`, dimensions: { profondeur: r16(p.saillie || p.largeur), hauteur: r16(p.z1 - p.z0) } });
  }

  // électros, panneaux de frigo, boîte de hotte
  const electros: string[] = [];
  for (const a of modulesActifs(e.scene, choix)) {
    const md = a.module;
    const nom = NOMS_ELECTROS[md.type];
    if (md.type === "colonne" && (md as { electro?: string }).electro) electros.push(`Colonne : ${(md as { electro: string }).electro === "fourMicro" ? "four + micro-ondes" : (md as { electro: string }).electro === "four" ? "four mural" : "micro-ondes"}`);
    if (!nom) continue;
    const larg = "de" in md && "a" in md ? Math.abs((md as { a: number }).a - (md as { de: number }).de) : "w" in md ? (md as { w: number }).w : null;
    electros.push(larg ? `${nom} ${dec(larg)} po` : nom);
    if (md.type === "frigoEncastre") {
      const f = md as { panneauDebut?: boolean; panneauFin?: boolean };
      const n = (f.panneauDebut ? 1 : 0) + (f.panneauFin ? 1 : 0);
      if (n) ajouterAcc({ qte: n, code: "PAN", edge: "", cotesFinis: 2, description: "Panneau de côté du réfrigérateur, pleine hauteur (plancher au dessus de l'armoire du haut), profondeur 24-3/4 po : hauteur à confirmer" });
    }
    if (md.type === "hotteEncastree") ajouterAcc({ qte: 1, code: "HCB", edge: "", cotesFinis: null, description: "Boîte de hotte (hood cover box) pour la hotte encastrée : fiche de la hotte obligatoire" });
  }
  if (electros.length) avert.push({ niveau: "bloquant", message: `Fiches techniques des électros à joindre (ou leurs codes) : ${electros.join(", ")}.` });

  // finis : traduction Milmonde obligatoire
  for (const r of ["armoiresHaut", "armoiresBas", "armoiresIlot"] as const) {
    if (r === "armoiresIlot" && !e.scene.finis.armoiresIlot) continue;
    const f = e.finis?.[r];
    if (!f) continue;
    if (!f.ref) avert.push({ niveau: "bloquant", message: `Fini « ${f.nom} » (${r === "armoiresHaut" ? "armoires du haut" : r === "armoiresBas" ? "armoires du bas" : "îlot"}) sans traduction Milmonde (modèle, matériau, couleur) : à compléter au catalogue des finis.` });
  }

  return { entete: enteteDe(e, choix, electros), lignes, accessoires, avertissements: avert };
}
