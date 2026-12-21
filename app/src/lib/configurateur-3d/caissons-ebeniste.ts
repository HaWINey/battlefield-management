/**
 * Export pour l'ébéniste (H4, plan « la suite ») — module PUR : liste des caissons tirée de la 3D (mêmes boîtes et même
 * découpage des façades que le métré et l'ouverture des portes), en CSV et pour le PDF coté.
 *
 * Par caisson : zone, type, largeur × hauteur × profondeur (po, face avant), portes, tiroirs, côté des charnières
 * (vu de face, rendu/ouvrants.ts), vitrée, style de porte de la zone, couleur, poignée. Les remplissages de moins de
 * 6 po et le panneau de lave-vaisselle sont listés à part (sans caisse). AUCUNE info du client ici : l'en-tête (titre
 * interne ou secteur seulement) est posé par l'appelant.
 */
import { construireBoites, modulesActifs, type Boite } from "./build";
import { completerChoix, type Choix, type ConfigScene, type Module, type Point } from "./scene/schema";
import { FAMILLE_DU_ROLE, type FiniCatalogueEntree } from "./materials/catalogue";
import { FORMES_POIGNEES, STYLES_ARMOIRES } from "./scene/styles";
import { roleCouleurZone, styleArmoiresDe, zoneArmoiresDe, type ZoneArmoires } from "./scene/armoires";
import { bancTiroirs, estArmoire, facadesDe, repereFace } from "./rendu/ouvrants";
import { calculerMoulures } from "./scene/moulures";
import { LIBELLE_TYPE } from "./metre";
import { DEF_AMENAGEMENT, estCleAmenagement } from "./scene/amenagements";

export type GenreCaisson = "caisson" | "remplissage" | "panneauLaveVaisselle";

export interface CaissonEbeniste {
  /** Numéro lisible : C1, C2… (remplissages R1…, panneaux L1…). */
  no: string;
  genre: GenreCaisson;
  zone: ZoneArmoires;
  type: string;
  largeur: number;
  hauteur: number;
  profondeur: number;
  portes: number;
  tiroirs: number;
  /** Côté de la charnière de chaque porte, de gauche à droite vu de face : « G » ou « D ». */
  charnieres: ("G" | "D")[];
  vitree: boolean;
  style: string;
  couleur: string;
  poignee: string;
  /** Aménagements intérieurs (F3), noms complets ; vide : aucun. */
  amenagements: string[];
}

export interface ListeCaissons {
  caissons: CaissonEbeniste[];
  totaux: { caissons: number; portes: number; tiroirs: number; remplissages: number; panneauxLaveVaisselle: number; poignees: number };
  notes: string[];
  /** Aménagements par caisson, en texte (« C3 : poubelle et recyclage… (glissières…) ») ; vide : aucun. */
  amenagements: string[];
}

export const TITRES_ZONES_EBENISTE: Record<ZoneArmoires, string> = { haut: "Haut", bas: "Bas", ilot: "Îlot" };
const ORDRE_ZONES: ZoneArmoires[] = ["haut", "bas", "ilot"];

const r2 = (n: number) => Math.round(n * 100) / 100;
const centre = (b: Boite): Point => [b.x + b.w / 2, b.y + b.d / 2];

function dansPolygone(p: Point, poly: Point[]): boolean {
  let dedans = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}

/**
 * Le début « a » de la face est-il à GAUCHE vu de face ? (three.js : x, z = x, y du plan, y vers le haut). Face y+ :
 * on regarde vers −y, la droite est +x → a à gauche ; y− : a à droite ; x− : on regarde vers +x, la droite est +y → a
 * à gauche ; x+ : a à droite.
 */
export function debutAGauche(face: Boite["face"] | undefined): boolean {
  const f = face ?? "y+";
  return f === "y+" || f === "x-";
}

/** Pouces en fraction de 1/16 : 30,5 → « 30 1/2 », 23,9375 → « 23 15/16 ». */
export function pouces(n: number): string {
  const seiziemes = Math.round(n * 16);
  const entier = Math.floor(seiziemes / 16);
  let r = seiziemes % 16, d = 16;
  while (r && r % 2 === 0) { r /= 2; d /= 2; }
  return r ? (entier ? `${entier} ${r}/${d}` : `${r}/${d}`) : String(entier);
}

/** Liste des caissons d'une scène avec ces choix (pièces de contexte ignorées, comme le métré). */
export function listeCaissons(scene: ConfigScene, choixPartiel: Partial<Choix> | null | undefined, catalogue: FiniCatalogueEntree[]): ListeCaissons {
  const choix = completerChoix(scene, choixPartiel);
  const boites = construireBoites(scene, choix);
  const contexte = scene.pieces.filter((p) => p.contexte);
  const horsContexte = (b: Boite) => !contexte.some((p) => dansPolygone(centre(b), p.polygone));
  const moduleDe = new Map<string, Module>();
  for (const a of modulesActifs(scene, choix)) moduleDe.set(a.module.id ?? a.chemin, a.module);

  const forme = choix.styles?.formePoignees ?? "barre";
  const nomFini = (role: string) => {
    const f = scene.finis[role as keyof typeof scene.finis];
    const cle = choix.finis[role as keyof typeof choix.finis] ?? f?.defaut;
    if (!cle) return null;
    const famille = f?.catalogue ?? FAMILLE_DU_ROLE[role as keyof typeof FAMILLE_DU_ROLE];
    return catalogue.find((x) => x.famille === famille && x.cle === cle)?.nom ?? cle;
  };
  const poignee = forme === "encastree" ? "Aucune (prise encastrée)" : [FORMES_POIGNEES.find((x) => x.cle === forme)?.nom ?? forme, nomFini("poignees")].filter(Boolean).join(", ");
  const styleDe = (zone: ZoneArmoires) => STYLES_ARMOIRES.find((s) => s.cle === styleArmoiresDe(choix, zone))?.nom ?? styleArmoiresDe(choix, zone);

  const lignes: (Omit<CaissonEbeniste, "no"> & { ordre: number })[] = [];
  const rangs = new Map<string, number>();
  let ordre = 0;
  for (const b of boites) {
    const m = b.module ?? "_";
    const rang = rangs.get(m) ?? 0;
    rangs.set(m, rang + 1);
    if (!estArmoire(b) || !horsContexte(b)) continue;
    const zone = zoneArmoiresDe(b)!;
    const rf = repereFace(b);
    const mod = b.module ? moduleDe.get(b.module) : undefined;
    const base = {
      zone, largeur: r2(rf.len), hauteur: r2(b.hauteurCaisse ?? b.h), profondeur: r2(rf.prof), vitree: !!b.vitree, style: styleDe(zone), couleur: nomFini(roleCouleurZone(scene, zone)) ?? "à confirmer", ordre: ordre++,
      amenagements: (b.amenagements ?? []).filter(estCleAmenagement).map((k) => DEF_AMENAGEMENT[k].nom),
    };
    if (b.k === "lv") {
      // lave-vaisselle non intégré (façade d'appareil) : rien à fabriquer
      if (b.facadeElectro) continue;
      lignes.push({ ...base, genre: "panneauLaveVaisselle", type: "Panneau de lave-vaisselle", portes: 1, tiroirs: 0, charnieres: [], poignee: forme === "encastree" ? "Aucune" : poignee });
      continue;
    }
    if (rf.len < 6) {
      lignes.push({ ...base, genre: "remplissage", type: "Remplissage", portes: 0, tiroirs: 0, charnieres: [], vitree: false, poignee: "—", amenagements: [] });
      continue;
    }
    let type = (mod && LIBELLE_TYPE[mod.type]) ?? (b.k === "haut" ? "Haut" : b.k === "colonne" ? "Colonne" : "Bas");
    if (mod?.type === "buffet") type = b.k === "haut" ? "Buffet, haut" : "Buffet, bas";
    if (mod?.type === "ilot" && rang > 0 && b.k === "caisson") type = "Îlot, côté des tabourets";
    if (bancTiroirs(b)) type = `${type}, banc de ${bancTiroirs(b)} tiroirs`;
    if (b.niches?.length) type = `${type}, niche ${b.niches.map((n) => `${n.genre === "four" ? "four" : "micro-ondes"} de ${n.z0} à ${n.z1} po`).join(" + ")}`;
    const facades = facadesDe(b, `${m}#${rang}`);
    const portes = facades.filter((o) => o.genre === "porte");
    const aGauche = debutAGauche(b.face);
    // de gauche à droite vu de face
    const ordonnees = [...portes].sort((x, y) => (aGauche ? x.a - y.a : y.a - x.a));
    const charnieres = ordonnees.map((o) => ((o.charniere === "a") === aGauche ? "G" : "D") as "G" | "D");
    lignes.push({ ...base, genre: "caisson", type, portes: portes.length, tiroirs: facades.filter((o) => o.genre === "tiroir").length, charnieres, poignee: facades.length ? poignee : "—" });
  }
  lignes.sort((a, b) => ORDRE_ZONES.indexOf(a.zone) - ORDRE_ZONES.indexOf(b.zone) || a.ordre - b.ordre);
  const compte = { caisson: 0, remplissage: 0, panneauLaveVaisselle: 0 };
  const prefixe: Record<GenreCaisson, string> = { caisson: "C", remplissage: "R", panneauLaveVaisselle: "L" };
  const caissons: CaissonEbeniste[] = lignes.map(({ ordre: _o, ...l }) => ({ no: `${prefixe[l.genre]}${++compte[l.genre]}`, ...l }));
  const vrais = caissons.filter((c) => c.genre === "caisson");
  const avecPoignee = forme === "encastree" ? 0 : caissons.reduce((s, c) => s + (c.genre === "remplissage" ? 0 : c.portes + c.tiroirs), 0);
  return {
    caissons,
    totaux: {
      caissons: vrais.length, portes: vrais.reduce((s, c) => s + c.portes, 0), tiroirs: vrais.reduce((s, c) => s + c.tiroirs, 0),
      remplissages: compte.remplissage, panneauxLaveVaisselle: compte.panneauLaveVaisselle, poignees: avecPoignee,
    },
    amenagements: caissons.filter((c) => c.amenagements.length).map((c) => `${c.no} : ${c.amenagements.map((n, i) => (i ? n.toLowerCase() : n)).join(", ")} (${detailsDe(c.amenagements)})`),
    notes: [
      "Dimensions de la face avant tirées de la 3D, en pouces (largeur × hauteur × profondeur) ; à confirmer par vos mesures avant la fabrication.",
      "Charnières : côté vu de face, de gauche à droite (G = gauche, D = droite).",
      "Remplissages de moins de 6 po : sans porte ni tiroir.",
      ...panneauxFinNotes(scene, choix, boites),
    ],
  };
}

/** Quincaillerie à prévoir pour une liste de noms d'aménagements. */
function detailsDe(noms: string[]): string {
  return noms.map((n) => Object.values(DEF_AMENAGEMENT).find((d) => d.nom === n)?.detail).filter(Boolean).join(" ; ");
}

// ------------------------------------------------------------------ CSV

const COLONNES = ["No", "Zone", "Type", "Largeur (po)", "Hauteur (po)", "Profondeur (po)", "Portes", "Tiroirs", "Charnières", "Vitrée", "Style de porte", "Couleur", "Poignée", "Aménagement"];

const cellule = (v: string) => (/[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const dec = (n: number) => String(n).replace(".", ",");

/**
 * CSV (séparateur « ; », virgule décimale, BOM UTF-8 : s'ouvre tel quel dans Excel en français). `entete` : lignes de
 * titre en tête (titre interne ou secteur), chacune sur sa ligne.
 */
export function csvCaissons(l: ListeCaissons, entete: string[] = []): string {
  const lignes = [
    ...entete.map((e) => cellule(e)),
    ...(entete.length ? [""] : []),
    COLONNES.join(";"),
    ...l.caissons.map((c) => [c.no, TITRES_ZONES_EBENISTE[c.zone], c.type, dec(c.largeur), dec(c.hauteur), dec(c.profondeur), String(c.portes), String(c.tiroirs), c.charnieres.join(" "), c.vitree ? "oui" : "non", c.style, c.couleur, c.poignee, c.amenagements.join(", ")].map(cellule).join(";")),
    "",
    cellule(`Total : ${l.totaux.caissons} caisson(s), ${l.totaux.portes} porte(s), ${l.totaux.tiroirs} tiroir(s), ${l.totaux.remplissages} remplissage(s), ${l.totaux.panneauxLaveVaisselle} panneau(x) de lave-vaisselle, ${l.totaux.poignees} poignée(s)`),
    ...(l.amenagements.length ? ["", cellule("Aménagements intérieurs (quincaillerie à prévoir)"), ...l.amenagements.map(cellule)] : []),
    ...l.notes.map(cellule),
  ];
  return "﻿" + lignes.join("\r\n") + "\r\n";
}

/** Panneaux de fin (paliers entre armoires du haut et, si offerts, bouts de rangée) : une note avec le nombre et les hauteurs. */
function panneauxFinNotes(scene: ConfigScene, choix: Choix, boites: Boite[]): string[] {
  const p = calculerMoulures(scene, choix, boites).pieces.filter((x) => x.genre === "panneauFin");
  if (!p.length) return [];
  const pal = p.filter((x) => x.palier);
  return [`Panneaux de fin : ${p.length} (${p[0].style === "plat" ? "plats" : "shaker"}, couleur des armoires)${pal.length ? `, dont ${pal.length} sur un palier entre armoires du haut (${pal.map((x) => `${pouces(x.z1 - x.z0)} po de haut`).join(", ")})` : ""}.`];
}
