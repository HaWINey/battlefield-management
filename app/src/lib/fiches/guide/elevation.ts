/**
 * Relevé guidé (lot D) — ÉLÉVATION de chaque mur : la vue de face cotée, à partir de la fiche. Module PUR.
 *
 * Repère : millimètres, x depuis le DÉBUT du mur (vu de l'intérieur face au mur : le coin de GAUCHE), y depuis
 * le PLANCHER vers le haut. La sortie est une liste de primitives (rectangles, polygones, lignes, cercles,
 * textes) indépendantes du rendu : le composant React les dessine en SVG, `elevationEnSvg` les écrit en
 * chaîne pour le PDF (react-pdf / sharp), avec des couleurs fixes.
 *
 * Ce qu'on ne sait pas n'est jamais inventé en silence : une valeur par défaut (hauteur courante d'une
 * armoire, plafond non mesuré…) est dessinée en pointillé, sa cote porte « ~ », et elle est listée dans
 * `hypotheses` ; ce qui manque pour coter juste est listé dans `manques`.
 */
import { afficherMesure, type UniteSaisie } from "../mesure-libre";
import { estArmoire, estAuPlafond, estService, LIBELLE_GENRE, type Genre } from "../croquis-elements";
import { calculerRampant, CATALOGUE_ELEMENTS, hauteurDuMur, type ElementSaisie, type FicheSaisie, type MurSaisie, type TypeElementPiece } from "../types";
import { marqueADemolir } from "./marques";
import { detailsOuverture, LIBELLE_SORTE, sorteDeElement } from "./rafale-ouvertures";

export type RoleElevation =
  | "contour" | "plafond" | "sol" | "ouverture" | "cadrage" | "sens" | "service" | "armoire" | "comptoir"
  | "appareil" | "dosseret" | "ceramique" | "obstacle" | "demolir" | "cote" | "texte" | "rampant";

interface Commun { role: RoleElevation; /** Valeur supposée (pas mesurée) : dessinée en pointillé. */ pointille?: boolean; /** Élément à démolir : hachuré. */ hachure?: boolean; ref?: string }
export type Primitive =
  | (Commun & { t: "rect"; x: number; y: number; l: number; h: number })
  | (Commun & { t: "poly"; points: [number, number][] })
  | (Commun & { t: "ligne"; x1: number; y1: number; x2: number; y2: number })
  | (Commun & { t: "cercle"; x: number; y: number; r: number })
  | (Commun & { t: "texte"; x: number; y: number; texte: string; taille: number; ancre: "debut" | "milieu" | "fin"; vertical?: boolean });

export interface Elevation {
  murRef: string;
  index: number;
  titre: string;
  longueurMm: number;
  /** Hauteur la plus haute dessinée (mm). */
  hauteurMm: number;
  /** Vrai = longueur ou hauteur du mur pas mesurée : proportions schématiques. */
  schematique: boolean;
  aDemolir: boolean;
  primitives: Primitive[];
  /** Zone à montrer, cotes comprises (mm, y vers le haut). */
  cadre: { x: number; y: number; l: number; h: number };
  hypotheses: string[];
  manques: string[];
}

export interface OptionsElevation {
  unite: UniteSaisie;
  /** Armoires, vanités et comptoirs EXISTANTS hachurés comme « à démolir » (rénovation complète). Défaut : faux. */
  armoiresExistantesADemolir?: boolean;
  /** Bas des armoires du haut quand il n'est pas mesuré (54 po). */
  basArmoiresHautesMm?: number;
  /** Épaisseur du comptoir dessiné sur les armoires du bas (1 1/2 po). */
  epaisseurComptoirMm?: number;
  /** Haut du dosseret quand rien ne le borne (18 po au-dessus du comptoir). */
  hauteurDosseretMm?: number;
  /** Haut de la céramique d'une douche ou d'un bain (84 po), borné par le plafond. */
  hauteurCeramiqueMm?: number;
  /** Plafond supposé s'il n'est pas mesuré (8 pi). */
  plafondDefautMm?: number;
  /** Longueur supposée d'un mur pas mesuré (10 pi). */
  longueurDefautMm?: number;
}
const DEFAUTS = { basArmoiresHautesMm: 1372, epaisseurComptoirMm: 38, hauteurDosseretMm: 457, hauteurCeramiqueMm: 2134, plafondDefautMm: 2438, longueurDefautMm: 3048 };

/** Hauteurs courantes (mm) d'un élément sans hauteur mesurée : [bas, hauteur]. */
const COURANT: Partial<Record<TypeElementPiece, [number, number]>> = {
  PORTE: [0, 2032], OUVERTURE: [0, 2032], FENETRE: [914, 1219],
  ARMOIRE_BASSE: [0, 876], VANITE: [0, 813], GARDE_MANGER: [0, 2134], ARMOIRE_HAUTE: [1372, 762],
  CUISINIERE: [0, 914], LAVE_VAISSELLE: [0, 876], REFRIGERATEUR: [0, 1778], HOTTE: [1600, 450], EVIER: [800, 76],
  BAIN: [0, 508], DOUCHE: [0, 2032], TOILETTE: [0, 762], LINGERIE: [0, 2134], NICHE: [1200, 300],
  RADIATEUR: [100, 600], PLATEFORME: [0, 180], ESCALIER: [0, 2600],
};
const AVEC_COMPTOIR: ReadonlySet<TypeElementPiece> = new Set(["ARMOIRE_BASSE", "VANITE"]);
const APPAREILS: ReadonlySet<TypeElementPiece> = new Set(["CUISINIERE", "LAVE_VAISSELLE", "REFRIGERATEUR", "HOTTE", "EVIER", "BAIN", "DOUCHE", "TOILETTE", "LINGERIE"]);

const nomMur = (m: MurSaisie, i: number) => m.nom?.trim() || `Mur ${i + 1}`;
const libelleElement = (e: ElementSaisie): string => {
  const sorte = sorteDeElement(e);
  if (sorte) return e.nom?.trim() || LIBELLE_SORTE[sorte];
  return e.nom?.trim() || (LIBELLE_GENRE as Partial<Record<TypeElementPiece, string>>)[e.type as Genre] || CATALOGUE_ELEMENTS[e.type].libelle;
};

/** Contour du mur : rectangle, ou profil sous un rampant quand un mur voisin est un mur NAIN. */
function contourMur(f: FicheSaisie, i: number, L: number, H: number, plafond: number): { points: [number, number][]; notes: string[] } {
  const m = f.murs[i];
  const n = f.murs.length;
  const notes: string[] = [];
  if (m.genre === "NAIN" || m.genre === "DEMI" || m.genre === "OUVERT") return { points: [[0, 0], [L, 0], [L, H], [0, H]], notes };
  const rampantDe = (v: MurSaisie | undefined) => {
    if (!v || v.genre !== "NAIN") return null;
    const r = calculerRampant(v.hauteur?.mm ?? null, f.hauteurPlafond.mm, v.rampantMm);
    return r ? { bas: v.hauteur!.mm!, avancee: Math.min(r.avanceeMm, L) } : null;
  };
  const avant = n > 1 ? rampantDe(f.murs[(i - 1 + n) % n]) : null;
  const apres = n > 1 ? rampantDe(f.murs[(i + 1) % n]) : null;
  if (!avant && !apres) return { points: [[0, 0], [L, 0], [L, H], [0, H]], notes };
  const pts: [number, number][] = [[0, 0], [L, 0]];
  if (apres) { pts.push([L, apres.bas]); pts.push([L - apres.avancee, plafond]); notes.push("Rampant à droite (mur nain voisin)."); } else pts.push([L, H]);
  if (avant) { pts.push([avant.avancee, plafond]); pts.push([0, avant.bas]); notes.push("Rampant à gauche (mur nain voisin)."); } else pts.push([0, H]);
  return { points: pts, notes };
}

/** Une cote : trait, deux traits de rappel, texte au milieu. Horizontale si y1 === y2. */
function cote(x1: number, y1: number, x2: number, y2: number, texte: string, taille: number, pointille = false): Primitive[] {
  const horiz = Math.abs(y1 - y2) < 1e-6;
  const t = taille * 0.35;
  const out: Primitive[] = [{ t: "ligne", x1, y1, x2, y2, role: "cote", pointille }];
  if (horiz) {
    out.push({ t: "ligne", x1, y1: y1 - t, x2: x1, y2: y1 + t, role: "cote" }, { t: "ligne", x1: x2, y1: y2 - t, x2, y2: y2 + t, role: "cote" });
    out.push({ t: "texte", x: (x1 + x2) / 2, y: y1 + taille * 0.25, texte, taille, ancre: "milieu", role: "cote", pointille });
  } else {
    out.push({ t: "ligne", x1: x1 - t, y1, x2: x1 + t, y2: y1, role: "cote" }, { t: "ligne", x1: x2 - t, y1: y2, x2: x2 + t, y2, role: "cote" });
    out.push({ t: "texte", x: x1 - taille * 0.3, y: (y1 + y2) / 2, texte, taille, ancre: "milieu", vertical: true, role: "cote", pointille });
  }
  return out;
}

interface Boite { e: ElementSaisie; x: number; l: number; y: number; h: number; suppose: boolean; demolir: boolean }

/**
 * Élévation d'un mur de la fiche, ou null si ce mur n'existe pas. Une limite OUVERTE (pas de mur) donne
 * quand même une vue (vide), pour garder la numérotation des murs.
 */
export function elevationMur(f: FicheSaisie, murRef: string, options: OptionsElevation): Elevation | null {
  const o = { ...DEFAUTS, ...options };
  const i = f.murs.findIndex((m) => m.ref === murRef);
  if (i < 0) return null;
  const m = f.murs[i];
  const hypotheses: string[] = [];
  const manques: string[] = [];
  const titre = `${i + 1}. ${nomMur(m, i)}`;
  const plafond = f.hauteurPlafond.mm ?? o.plafondDefautMm;
  if (f.hauteurPlafond.mm === null) { manques.push("Hauteur du plafond"); hypotheses.push(`Plafond supposé à ${afficherMesure(o.plafondDefautMm, o.unite)}.`); }
  const L = m.longueur.mm ?? o.longueurDefautMm;
  if (m.longueur.mm === null) { manques.push(`Longueur du ${nomMur(m, i)}`); hypotheses.push(`Longueur supposée à ${afficherMesure(o.longueurDefautMm, o.unite)} : proportions schématiques.`); }
  const H = m.genre === "OUVERT" ? 0 : hauteurDuMur(m, plafond);
  if ((m.genre === "DEMI" || m.genre === "NAIN") && (!m.hauteur || m.hauteur.mm === null)) { manques.push(`Hauteur du ${nomMur(m, i)}`); hypotheses.push("Hauteur courante du demi-mur ou du mur nain."); }
  const schematique = m.longueur.mm === null || f.hauteurPlafond.mm === null;
  const aDemolir = m.statut === "A_DEMOLIR";
  const taille = Math.max(70, Math.min(160, Math.max(L, plafond) / 28));
  const u = (mm: number, suppose = false) => `${suppose ? "~" : ""}${afficherMesure(Math.round(mm), o.unite)}`;
  const p: Primitive[] = [];

  // ── Contour, plancher, plafond ──
  const contour = contourMur(f, i, L, H, plafond);
  hypotheses.push(...contour.notes);
  p.push({ t: "ligne", x1: -taille, y1: 0, x2: L + taille, y2: 0, role: "sol" });
  if (m.genre !== "OUVERT") p.push({ t: "poly", points: contour.points, role: "contour", pointille: m.genre === "VITRE", hachure: aDemolir, ref: m.ref });
  if (m.genre === "DEMI" || m.genre === "NAIN" || m.genre === "OUVERT") p.push({ t: "ligne", x1: 0, y1: plafond, x2: L, y2: plafond, role: "plafond", pointille: true });
  if (m.genre === "NAIN" && m.rampantMm) {
    const r = calculerRampant(m.hauteur?.mm ?? null, f.hauteurPlafond.mm, m.rampantMm);
    p.push({ t: "texte", x: L / 2, y: H + taille * 0.6, texte: r ? `Rampant ${u(m.rampantMm)} · pente ${r.pentePour12}/12` : `Rampant ${u(m.rampantMm)}`, taille: taille * 0.8, ancre: "milieu", role: "rampant" });
  }
  if (f.plafond && f.plafond.forme !== "PLAT" && f.plafond.bas.mm !== null && contour.notes.length === 0 && m.genre !== "NAIN" && m.genre !== "DEMI") {
    p.push({ t: "ligne", x1: 0, y1: f.plafond.bas.mm, x2: L, y2: f.plafond.bas.mm, role: "plafond", pointille: true });
    p.push({ t: "texte", x: L - taille * 0.2, y: f.plafond.bas.mm + taille * 0.3, texte: `Plafond le plus bas ${u(f.plafond.bas.mm)}`, taille: taille * 0.7, ancre: "fin", role: "plafond" });
    hypotheses.push("Plafond en pente : la hauteur haute est dessinée ; le côté bas n'est pas relié à un mur précis.");
  }
  if (m.genre === "VITRE") hypotheses.push("Mur vitré : dessiné en pointillé.");
  if (aDemolir) hypotheses.push("Mur à démolir : hachuré.");

  // ── Éléments posés sur ce mur ──
  const boites: Boite[] = [];
  const services: { e: ElementSaisie; x: number; y: number; suppose: boolean }[] = [];
  for (const e of f.elements.filter((x) => x.murRef === m.ref)) {
    const info = CATALOGUE_ELEMENTS[e.type];
    const l = e.largeur.mm ?? info.largeurType;
    const posConnue = e.position.mm !== null;
    const x = e.position.mm ?? Math.max(0, (L - l) / 2);
    if (!posConnue) manques.push(`Position de « ${libelleElement(e)} »`);
    const demolir = aDemolir || marqueADemolir(e) || (!!o.armoiresExistantesADemolir && (estArmoire(e.type) || e.type === "ILOT" || e.type === "PENINSULE"));
    if (estService(e.type) && e.type !== "RADIATEUR") {
      const y = e.hauteurSol.mm;
      if (y === null) manques.push(`Hauteur de « ${libelleElement(e)} »`);
      services.push({ e, x: x + l / 2, y: y ?? 300, suppose: y === null || !posConnue });
      continue;
    }
    if (e.type === "ILOT" || e.type === "PENINSULE") continue; // libres : pas sur la face du mur
    let bas: number, haut: number, suppose = !posConnue || e.largeur.mm === null;
    const courant = COURANT[e.type];
    if (e.type === "COLONNE" || e.type === "GAINE") { bas = 0; haut = plafond; }
    else if (estAuPlafond(e.type)) {
      // Poutre, retombée : hauteurSol = hauteur LIBRE dessous ; hauteur = épaisseur.
      bas = e.hauteurSol.mm ?? (e.hauteur.mm !== null ? plafond - e.hauteur.mm : plafond - 300);
      haut = plafond - bas;
      if (e.hauteurSol.mm === null) { suppose = true; manques.push(`Hauteur libre sous « ${libelleElement(e)} »`); }
    } else if (e.type === "FENETRE" || (e.type === "OUVERTURE" && sorteDeElement(e) === "PASSE_PLAT")) {
      const fenetre = e.type === "FENETRE";
      bas = e.hauteurSol.mm ?? (fenetre ? COURANT.FENETRE![0] : 1000);
      haut = e.hauteur.mm ?? (fenetre ? COURANT.FENETRE![1] : 600);
      if (e.hauteurSol.mm === null) { suppose = true; manques.push(`Allège de « ${libelleElement(e)} »`); }
      if (e.hauteur.mm === null) { suppose = true; manques.push(`Hauteur de « ${libelleElement(e)} »`); }
    } else if (e.type === "ARMOIRE_HAUTE" || e.type === "HOTTE" || e.type === "NICHE" || e.type === "RADIATEUR") {
      bas = e.hauteurSol.mm ?? courant![0];
      haut = e.hauteur.mm ?? courant![1];
      if (e.hauteurSol.mm === null) { suppose = true; if (e.type === "ARMOIRE_HAUTE") hypotheses.push(`Bas des armoires du haut supposé à ${u(o.basArmoiresHautesMm)}.`); }
      if (e.type === "ARMOIRE_HAUTE" && e.hauteurSol.mm === null) bas = o.basArmoiresHautesMm;
      if (e.hauteur.mm === null || e.hauteur.etat !== "CONFIRMEE") suppose = true;
    } else {
      bas = e.type === "PORTE" || e.type === "OUVERTURE" ? 0 : e.hauteurSol.mm ?? (courant ? courant[0] : 0);
      haut = e.hauteur.mm ?? (courant ? courant[1] : Math.min(900, plafond));
      if (e.hauteur.mm === null || e.hauteur.etat !== "CONFIRMEE") suppose = true;
      if (e.hauteur.mm === null && (e.type === "PORTE" || e.type === "OUVERTURE")) manques.push(`Hauteur de « ${libelleElement(e)} »`);
    }
    boites.push({ e, x, l, y: bas, h: Math.max(10, haut), suppose, demolir });
  }

  // Dosseret : au-dessus de chaque bloc du bas avec comptoir, jusqu'au bas d'une armoire du haut ou d'une hotte qui le couvre.
  const hauts = boites.filter((b) => b.e.type === "ARMOIRE_HAUTE" || b.e.type === "HOTTE");
  let dosseret = false;
  for (const b of boites.filter((x) => AVEC_COMPTOIR.has(x.e.type) || x.e.type === "CUISINIERE" || x.e.type === "EVIER")) {
    const y0 = b.e.type === "EVIER" ? (COURANT.ARMOIRE_BASSE![1] + o.epaisseurComptoirMm) : b.y + b.h + (AVEC_COMPTOIR.has(b.e.type) ? o.epaisseurComptoirMm : 0);
    const dessus = hauts.filter((hh) => hh.x < b.x + b.l && b.x < hh.x + hh.l).map((hh) => hh.y);
    const y1 = Math.min(dessus.length ? Math.min(...dessus) : y0 + o.hauteurDosseretMm, H || plafond);
    if (y1 > y0 + 20) { p.push({ t: "rect", x: b.x, y: y0, l: b.l, h: y1 - y0, role: "dosseret", pointille: true }); dosseret = true; }
  }
  if (dosseret) hypotheses.push(`Dosseret : du comptoir au bas des armoires du haut (ou ${u(o.hauteurDosseretMm)} au-dessus du comptoir).`);

  // Céramique : douche et bain, jusqu'à la hauteur courante ou au plafond.
  let ceramique = false;
  for (const b of boites.filter((x) => x.e.type === "DOUCHE" || x.e.type === "BAIN")) {
    const y0 = b.e.type === "BAIN" ? b.y + b.h : 0;
    const y1 = Math.min(o.hauteurCeramiqueMm, H || plafond);
    if (y1 > y0) { p.push({ t: "rect", x: b.x, y: y0, l: b.l, h: y1 - y0, role: "ceramique", pointille: true }); ceramique = true; }
  }
  if (ceramique) hypotheses.push(`Céramique de douche ou de bain jusqu'à ${u(o.hauteurCeramiqueMm)} (ou le plafond).`);

  // Les boîtes, par-dessus les zones.
  for (const b of boites) {
    const sorte = sorteDeElement(b.e);
    const role: RoleElevation = sorte ? "ouverture" : estArmoire(b.e.type) ? "armoire" : APPAREILS.has(b.e.type) ? "appareil" : "obstacle";
    if (sorte) {
      const { sens, cadrageMm } = detailsOuverture(b.e);
      if (cadrageMm) p.push({ t: "rect", x: b.x - cadrageMm, y: b.y === 0 ? 0 : b.y - cadrageMm, l: b.l + 2 * cadrageMm, h: b.h + cadrageMm + (b.y === 0 ? 0 : cadrageMm), role: "cadrage", hachure: b.demolir, ref: b.e.ref });
      p.push({ t: "rect", x: b.x, y: b.y, l: b.l, h: b.h, role, pointille: b.suppose, hachure: b.demolir, ref: b.e.ref });
      if (sens && sens !== "AUCUN") {
        // Convention d'élévation : les deux traits partent du côté des charnières et se rejoignent de l'autre côté.
        const gauche = sens.startsWith("GAUCHE") || sens === "COULISSANT_GAUCHE";
        const xc = gauche ? b.x : b.x + b.l, xo = gauche ? b.x + b.l : b.x;
        if (sens.startsWith("COULISSANT") || sens === "POCHETTE") {
          const ym = b.y + b.h / 2;
          p.push({ t: "ligne", x1: xc + (xo - xc) * 0.2, y1: ym, x2: xo - (xo - xc) * 0.2, y2: ym, role: "sens" });
          p.push({ t: "ligne", x1: xo - (xo - xc) * 0.2, y1: ym, x2: xo - (xo - xc) * 0.3, y2: ym + taille * 0.4, role: "sens" });
        } else {
          const pousse = sens.endsWith("POUSSANT");
          p.push({ t: "ligne", x1: xc, y1: b.y, x2: xo, y2: b.y + b.h / 2, role: "sens", pointille: pousse });
          p.push({ t: "ligne", x1: xc, y1: b.y + b.h, x2: xo, y2: b.y + b.h / 2, role: "sens", pointille: pousse });
        }
      }
    } else if (b.e.type === "ESCALIER") {
      p.push({ t: "poly", points: [[b.x, 0], [b.x + b.l, b.h], [b.x + b.l, 0]], role: "obstacle", pointille: b.suppose, hachure: b.demolir, ref: b.e.ref });
    } else {
      p.push({ t: "rect", x: b.x, y: b.y, l: b.l, h: b.h, role, pointille: b.suppose, hachure: b.demolir, ref: b.e.ref });
      if (AVEC_COMPTOIR.has(b.e.type)) p.push({ t: "rect", x: b.x, y: b.y + b.h, l: b.l, h: o.epaisseurComptoirMm, role: "comptoir", pointille: b.suppose, hachure: b.demolir });
    }
    p.push({ t: "texte", x: b.x + b.l / 2, y: b.y + b.h / 2 - taille * 0.3, texte: libelleElement(b.e), taille: taille * 0.75, ancre: "milieu", role: "texte" });
    if (b.demolir && !aDemolir) p.push({ t: "texte", x: b.x + b.l / 2, y: b.y + b.h / 2 - taille * 1.2, texte: "à démolir", taille: taille * 0.65, ancre: "milieu", role: "demolir" });
  }
  // Services : un point, sa hauteur écrite à côté.
  for (const s of services) {
    p.push({ t: "cercle", x: s.x, y: s.y, r: taille * 0.45, role: "service", pointille: s.suppose, ref: s.e.ref, hachure: aDemolir || marqueADemolir(s.e) });
    p.push({ t: "texte", x: s.x + taille * 0.6, y: s.y + taille * 0.1, texte: `${CATALOGUE_ELEMENTS[s.e.type].court} ${s.e.hauteurSol.mm === null ? "?" : u(s.e.hauteurSol.mm)}`, taille: taille * 0.7, ancre: "debut", role: "service" });
  }

  // ── Cotes ──
  // Chaîne horizontale : bords des ouvertures, armoires, appareils et obstacles (en dessous du plancher).
  const bords = new Set<number>([0, L]);
  const supposes = new Set<number>();
  for (const b of boites) {
    for (const x of [b.x, b.x + b.l]) {
      const r = Math.round(x);
      if (r > 0 && r < L) { bords.add(r); if (b.suppose && (b.e.position.mm === null || b.e.largeur.mm === null)) supposes.add(r); }
    }
  }
  const xs = [...bords].sort((a, b) => a - b);
  const yChaine = -taille * 1.8;
  if (xs.length > 2) {
    for (let k = 0; k < xs.length - 1; k++) {
      const a = xs[k], b = xs[k + 1];
      if (b - a < 5) continue;
      const sup = supposes.has(a) || supposes.has(b);
      p.push(...cote(a, yChaine, b, yChaine, u(b - a, sup), taille * 0.8, sup));
    }
  }
  // Services : chaîne de leurs centres (une deuxième rangée).
  let yRang = xs.length > 2 ? yChaine - taille * 1.6 : yChaine;
  if (services.length) {
    const cs = [0, ...services.map((s) => Math.round(s.x)).filter((x) => x > 0 && x < L).sort((a, b) => a - b)];
    for (let k = 0; k < cs.length - 1; k++) if (cs[k + 1] - cs[k] >= 5) p.push(...cote(cs[k], yRang, cs[k + 1], yRang, u(cs[k + 1] - cs[k]), taille * 0.7));
    p.push({ t: "texte", x: -taille * 0.4, y: yRang - taille * 0.2, texte: "centres", taille: taille * 0.6, ancre: "fin", role: "texte" });
    yRang -= taille * 1.6;
  }
  // Longueur totale.
  p.push(...cote(0, yRang, L, yRang, u(L, m.longueur.mm === null), taille * 0.9, m.longueur.mm === null));
  // Hauteur du mur, à gauche.
  // Le dernier point du contour est toujours le haut du côté gauche (plus bas sous un rampant).
  const hGauche = H > 0 ? contour.points[contour.points.length - 1][1] : 0;
  if (H > 0) p.push(...cote(-taille * 1.4, 0, -taille * 1.4, hGauche, u(hGauche, f.hauteurPlafond.mm === null && !(m.hauteur && m.hauteur.mm !== null)), taille * 0.9, f.hauteurPlafond.mm === null));
  if (contour.points.length > 4 && plafond !== hGauche) p.push(...cote(-taille * 2.8, 0, -taille * 2.8, plafond, u(plafond, f.hauteurPlafond.mm === null), taille * 0.8));
  // Hauteurs des ouvertures (allège et hauteur) à droite de chacune.
  for (const b of boites.filter((x) => sorteDeElement(x.e) !== null)) {
    const xc = b.x + b.l + taille * 0.5;
    if (b.y > 0) p.push(...cote(xc, 0, xc, b.y, u(b.y, b.e.hauteurSol.mm === null), taille * 0.7, b.e.hauteurSol.mm === null));
    p.push(...cote(xc, b.y, xc, b.y + b.h, u(b.h, b.e.hauteur.mm === null), taille * 0.7, b.e.hauteur.mm === null));
  }
  // Hauteur des armoires du haut (bas) et libre sous poutre.
  for (const b of boites.filter((x) => x.e.type === "ARMOIRE_HAUTE" || estAuPlafond(x.e.type))) {
    const xc = b.x + taille * 0.5;
    p.push(...cote(xc, 0, xc, b.y, u(b.y, b.e.hauteurSol.mm === null), taille * 0.7, b.e.hauteurSol.mm === null));
  }
  if (aDemolir) p.push({ t: "texte", x: L / 2, y: (H || plafond) + taille * 1.6, texte: "MUR À DÉMOLIR", taille: taille, ancre: "milieu", role: "demolir" });

  const hautDessin = Math.max(plafond, H, ...boites.map((b) => b.y + b.h)) + taille * 2.4;
  const gauche = -taille * (contour.points.length > 4 ? 4 : 2.8);
  const droite = L + taille * 3;
  const bas = yRang - taille * 1.4;
  return {
    murRef: m.ref, index: i, titre, longueurMm: L, hauteurMm: Math.max(plafond, H), schematique, aDemolir,
    primitives: p,
    cadre: { x: gauche, y: bas, l: droite - gauche, h: hautDessin - bas },
    hypotheses: [...new Set(hypotheses)],
    manques: [...new Set(manques)],
  };
}

/** Élévations de tous les murs de la fiche, dans l'ordre (les limites ouvertes sont gardées). */
export function elevationsFiche(f: FicheSaisie, options: OptionsElevation): Elevation[] {
  return f.murs.map((m) => elevationMur(f, m.ref, options)).filter((x): x is Elevation => x !== null);
}

// ── Sortie SVG en chaîne (PDF, PNG) ─────────────────────────────────────────────────────────────

/** Couleurs fixes pour le PDF (le composant écran utilise les jetons de couleur du thème). */
export const COULEURS_ELEVATION: Record<RoleElevation, { trait: string; fond: string }> = {
  contour: { trait: "#111827", fond: "#ffffff" },
  plafond: { trait: "#6b7280", fond: "none" },
  sol: { trait: "#111827", fond: "none" },
  ouverture: { trait: "#1d4ed8", fond: "#eff6ff" },
  cadrage: { trait: "#93c5fd", fond: "none" },
  sens: { trait: "#1d4ed8", fond: "none" },
  service: { trait: "#b45309", fond: "#fef3c7" },
  armoire: { trait: "#374151", fond: "#f3f4f6" },
  comptoir: { trait: "#374151", fond: "#d1d5db" },
  appareil: { trait: "#4b5563", fond: "#f9fafb" },
  dosseret: { trait: "#0d9488", fond: "#ccfbf1" },
  ceramique: { trait: "#0891b2", fond: "#cffafe" },
  obstacle: { trait: "#7c3aed", fond: "#ede9fe" },
  demolir: { trait: "#dc2626", fond: "none" },
  cote: { trait: "#111827", fond: "none" },
  texte: { trait: "#111827", fond: "none" },
  rampant: { trait: "#6b7280", fond: "none" },
};
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Transforme les coordonnées (mm, y vers le haut) en coordonnées d'écran (y vers le bas). */
export function versEcran(el: Pick<Elevation, "cadre">) {
  const haut = el.cadre.y + el.cadre.h;
  return { x: (x: number) => r1(x - el.cadre.x), y: (y: number) => r1(haut - y), largeur: r1(el.cadre.l), hauteur: r1(el.cadre.h) };
}

/** SVG complet de l'élévation (chaîne), avec titre. Hachures en motif. `largeurPx` = largeur affichée. */
export function elevationEnSvg(el: Elevation, options: { largeurPx?: number; avecTitre?: boolean } = {}): string {
  const v = versEcran(el);
  const ep = Math.max(6, el.cadre.l / 400);
  const titreH = options.avecTitre === false ? 0 : Math.max(140, el.cadre.l / 22);
  const W = options.largeurPx ?? 1000;
  const H = Math.round((W * (v.hauteur + titreH)) / v.largeur);
  const morceaux: string[] = [];
  const motif = `<defs><pattern id="hachure" patternUnits="userSpaceOnUse" width="${r1(ep * 8)}" height="${r1(ep * 8)}" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="${r1(ep * 8)}" stroke="#dc2626" stroke-width="${r1(ep * 1.2)}"/></pattern></defs>`;
  const tiret = (q: Primitive) => (q.pointille ? ` stroke-dasharray="${r1(ep * 4)} ${r1(ep * 3)}"` : "");
  for (const q of el.primitives) {
    const c = COULEURS_ELEVATION[q.role];
    const w = q.role === "contour" || q.role === "sol" ? ep * 1.8 : q.role === "cote" ? ep * 0.6 : ep;
    if (q.t === "rect" || q.t === "poly") {
      const forme = q.t === "rect"
        ? `x="${v.x(q.x)}" y="${v.y(q.y + q.h)}" width="${r1(q.l)}" height="${r1(q.h)}"`
        : `points="${q.points.map(([x, y]) => `${v.x(x)},${v.y(y)}`).join(" ")}"`;
      const balise = q.t === "rect" ? "rect" : "polygon";
      morceaux.push(`<${balise} ${forme} fill="${c.fond}" fill-opacity="${q.role === "dosseret" || q.role === "ceramique" ? 0.6 : 1}" stroke="${c.trait}" stroke-width="${r1(w)}"${tiret(q)}/>`);
      if (q.hachure) morceaux.push(`<${balise} ${forme} fill="url(#hachure)" stroke="none"/>`);
    } else if (q.t === "ligne") {
      morceaux.push(`<line x1="${v.x(q.x1)}" y1="${v.y(q.y1)}" x2="${v.x(q.x2)}" y2="${v.y(q.y2)}" stroke="${c.trait}" stroke-width="${r1(w)}"${tiret(q)}/>`);
    } else if (q.t === "cercle") {
      morceaux.push(`<circle cx="${v.x(q.x)}" cy="${v.y(q.y)}" r="${r1(q.r)}" fill="${q.hachure ? "#fee2e2" : c.fond}" stroke="${q.hachure ? "#dc2626" : c.trait}" stroke-width="${r1(w)}"${tiret(q)}/>`);
    } else {
      const ancre = q.ancre === "debut" ? "start" : q.ancre === "fin" ? "end" : "middle";
      const x = v.x(q.x), y = v.y(q.y);
      const rot = q.vertical ? ` transform="rotate(-90 ${x} ${y})"` : "";
      const couleur = q.pointille ? "#b45309" : c.trait;
      morceaux.push(`<text x="${x}" y="${y}" font-family="Helvetica, Arial, sans-serif" font-size="${r1(q.taille)}" text-anchor="${ancre}" fill="${couleur}"${rot}>${esc(q.texte)}</text>`);
    }
  }
  const titre = titreH ? `<text x="${r1(v.largeur / 2)}" y="${r1(titreH * 0.7)}" font-family="Helvetica, Arial, sans-serif" font-size="${r1(titreH * 0.55)}" font-weight="bold" text-anchor="middle" fill="#111827">${esc(el.titre)}${el.schematique ? " (schématique)" : ""}</text>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 ${r1(-titreH)} ${v.largeur} ${r1(v.hauteur + titreH)}">${motif}<rect x="0" y="${r1(-titreH)}" width="${v.largeur}" height="${r1(v.hauteur + titreH)}" fill="#ffffff"/>${titre}${morceaux.join("")}</svg>`;
}
