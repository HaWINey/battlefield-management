/**
 * Quantités tirées d'un relevé pour l'estimation — module PUR. Plan mesures-reekon, § 10 (lot H).
 *
 * CE QUI EXISTE DÉJÀ et qu'on REPREND tel quel (lib/estimate/releve.ts, quantitesDepuisReleve) : surface de plancher,
 * de plafond (rampants compris), périmètre, comptoirs, armoires existantes à démolir, murs à démolir / à construire.
 * CE QUE CE MODULE AJOUTE : le détail mur par mur (surface brute, ouvertures, nette, plinthes), les cadrages de portes et
 * de fenêtres, la peinture en gallons, le gypse en feuilles (calepinage par mur, chutes réutilisées), la céramique de
 * plancher et de mur avec calepinage (lib/fiches/aval/calepinage.ts) et boîtes, la démolition détaillée avec un volume
 * de rebuts, et la liste des pièces à couper (plinthes, cadrages) pour lib/fiches/aval/liste-coupe.ts.
 *
 * Confiance : chaque quantité dit quelles mesures la portent. MESUREE = toutes confirmées sur place ; ESTIMEE = au moins
 * une estimée ou une valeur par défaut (mesure absente). `confiance` (0-100) = part des mesures confirmées (une estimée
 * compte pour moitié, une absente pour rien). `noteReleve` = note de confiance du relevé entier (moteur, § 1.2).
 *
 * Rien n'est inventé dans la fiche : les valeurs par défaut (plafond 8 pi, porte 32 × 80 po…) ne servent qu'ici,
 * et rendent la quantité « estimée ».
 */

import { calculerPlan, type PlanCalcule } from "../geometrie";
import { arcDeMur, calculerForme } from "../forme";
import { hauteurDuMur, hauteurMoyennePlafond, type ElementSaisie, type FicheSaisie, type Mesure, type MurSaisie, type TypeElementPiece } from "../types";
import { DEFAUTS_MM, quantitesDepuisReleve, type CleReleve, type EtatQuantite } from "@/lib/estimate/releve";
import { calepiner, PERTE_POSE_DEFAUT, type Carreau, type Pose, type Pt, type ResultatCalepinage } from "./calepinage";
import type { PieceDemandee } from "./liste-coupe";

export type { EtatQuantite } from "@/lib/estimate/releve";

const MM_PAR_PI = 304.8;
const MM2_PAR_PI2 = MM_PAR_PI * MM_PAR_PI;
const LARGEUR_GYPSE_MM = 1219; // 4 pi
const r1 = (x: number) => Math.round(x * 10) / 10;
const pi = (mm: number) => r1(mm / MM_PAR_PI);
const pi2 = (mm2: number) => r1(mm2 / MM2_PAR_PI2);

// ── Fiabilité d'une quantité ─────────────────────────────────────────────────

export interface Fiabilite { confirmees: number; estimees: number; absentes: number }
const fiab = (): Fiabilite => ({ confirmees: 0, estimees: 0, absentes: 0 });
function noter(f: Fiabilite, m: Mesure | null | undefined): Fiabilite {
  if (!m || m.mm === null) f.absentes++;
  else if (m.etat === "CONFIRMEE") f.confirmees++;
  else f.estimees++;
  return f;
}
const fusion = (...fs: Fiabilite[]): Fiabilite => fs.reduce((a, b) => ({ confirmees: a.confirmees + b.confirmees, estimees: a.estimees + b.estimees, absentes: a.absentes + b.absentes }), fiab());
export const etatDe = (f: Fiabilite): EtatQuantite => (f.estimees || f.absentes ? "ESTIMEE" : "MESUREE");
export function confianceDe(f: Fiabilite): number {
  const t = f.confirmees + f.estimees + f.absentes;
  return t ? Math.round((100 * (f.confirmees + 0.5 * f.estimees)) / t) : 0;
}

export type UniteQuantite = "pi²" | "pi lin." | "un." | "gal" | "feuilles" | "boîtes" | "carreaux" | "vg³";

export interface Quantite {
  libelle: string;
  valeur: number;
  unite: UniteQuantite;
  etat: EtatQuantite;
  confiance: number;
  detail?: string;
}

function quantite(libelle: string, valeur: number, unite: UniteQuantite, f: Fiabilite, detail?: string): Quantite {
  return { libelle, valeur, unite, etat: etatDe(f), confiance: confianceDe(f), ...(detail ? { detail } : {}) };
}

// ── Options ──────────────────────────────────────────────────────────────────

export interface OptionsPeinture {
  /** Couverture d'un gallon (pi² par couche). Défaut : 350. */
  couverturePi2?: number;
  /** Couches. Défaut : 2. */
  couches?: number;
  /** Pertes (%). Défaut : 10 (comme le métré du configurateur). */
  pertePct?: number;
}

export interface OptionsGypse {
  /** Longueurs de feuilles de 4 pi de large offertes (pi). Défaut : 8, 10, 12. */
  formatsPi?: number[];
  /** Pertes (%) en plus du calepinage (casse, coins). Défaut : 5. */
  pertePct?: number;
  /** Compter aussi le plafond (en surface, feuilles de 12 pi). Défaut : non. */
  plafond?: boolean;
}

export interface OptionsCeramique {
  carreau: Carreau;
  /** Joint (mm). Défaut : 3 (1/8 po). */
  jointMm?: number;
  pose?: Pose;
  /** Pertes de casse (%) en plus du calepinage. Défaut : selon la pose (droite 5, décalée 8, diagonale 15). */
  pertePct?: number;
  /** pi² par boîte (sur l'étiquette). */
  piCarresParBoite?: number;
  /** Carreaux par boîte, s'il est connu (sinon calculé depuis les pi² par boîte). */
  carreauxParBoite?: number;
  origine?: "CENTRE" | "COIN";
}

export interface ZoneCeramiqueMur {
  murRef: string;
  /** Bas de la zone depuis le plancher (mm). Défaut : 0. */
  basMm?: number;
  /** Haut de la zone (mm) ; absent ou null = jusqu'au plafond. */
  hautMm?: number | null;
}

export interface OptionsQuantites {
  peinture?: OptionsPeinture;
  gypse?: OptionsGypse;
  /** Céramique de plancher (absent = non calculée). */
  ceramiquePlancher?: OptionsCeramique & {
    /** Éléments sous lesquels on ne pose pas (défaut : bain et douche). */
    sansSous?: TypeElementPiece[];
  };
  /** Céramique de mur (absent = non calculée). */
  ceramiqueMur?: OptionsCeramique & { zones: ZoneCeramiqueMur[] };
  /** Largeur des cadrages (mm), pour la surlongueur des onglets. Défaut : 64 (2 1/2 po). */
  largeurCadrageMm?: number;
  /** Démolition : compter tout l'aménagement existant (armoires, bain, toilette…) et le revêtement de plancher. */
  demolition?: { amenagement?: boolean; plancher?: boolean; foisonnement?: number };
}

// ── Résultats ────────────────────────────────────────────────────────────────

export interface OuvertureMur {
  ref: string;
  type: "PORTE" | "FENETRE" | "OUVERTURE";
  positionMm: number;
  largeurMm: number;
  hauteurMm: number;
  hauteurSolMm: number;
  fiabilite: Fiabilite;
}

export interface MurQuantites {
  ref: string;
  numero: number;
  nom: string;
  longueurMm: number;
  hauteurMm: number;
  /** Vrai = le mur reste et se finit (ni limite ouverte ni mur à démolir). */
  finition: boolean;
  brutPi2: number;
  ouverturesPi2: number;
  netPi2: number;
  plinthesPi: number;
  ouvertures: OuvertureMur[];
  etat: EtatQuantite;
  confiance: number;
}

export interface ResultatGypse {
  feuilles: { formatPi: number; nombre: number }[];
  total: number;
  chutesReutilisees: number;
  plafond: number;
}

export interface ResultatCeramique {
  zone: string;
  calepinage: ResultatCalepinage;
  aireNettePi2: number;
  pose: Pose;
  pertePct: number;
  carreauxACommander: number;
  carreauxParBoite: number | null;
  boites: number | null;
}

export type CleQuantite =
  | CleReleve
  | "surfaceMursBrute" | "surfaceMursNette" | "surfaceOuvertures" | "cadragesPortes" | "cadragesFenetres"
  | "peintureMursSurface" | "peintureMursGallons" | "peinturePlafondGallons"
  | "gypseFeuilles" | "gypsePlafondFeuilles"
  | "ceramiquePlancherSurface" | "ceramiquePlancherCarreaux" | "ceramiquePlancherBoites"
  | "ceramiqueMurSurface" | "ceramiqueMurCarreaux" | "ceramiqueMurBoites"
  | "demolitionGypse" | "demolitionPlancher" | "demolitionElements" | "rebuts";

export interface QuantitesFiche {
  murs: MurQuantites[];
  totaux: Partial<Record<CleQuantite, Quantite>>;
  gypse: ResultatGypse;
  ceramiquePlancher: ResultatCeramique | null;
  ceramiqueMur: ResultatCeramique[];
  /** Pièces à couper (plinthes, cadrages) pour l'optimisation des coupes. */
  piecesCoupe: PieceDemandee[];
  /** Démolition : éléments existants comptés par sorte. */
  elementsADemolir: { type: TypeElementPiece; libelle: string; nombre: number }[];
  /** Note de confiance du relevé (0-100) ; null si la pièce n'a pas assez de murs. */
  noteReleve: number | null;
  manques: string[];
}

// ── Calcul ───────────────────────────────────────────────────────────────────

const TYPES_OUVERTURE = new Set<TypeElementPiece>(["PORTE", "FENETRE", "OUVERTURE"]);
const ALLEGE_FENETRE_DEFAUT_MM = 900;

/** Libellés des éléments existants qu'on peut démolir, et leur volume de rebuts approximatif (m³, foisonnement à part). */
const DEMOLISSABLES: Partial<Record<TypeElementPiece, { libelle: string; m3: number | "boite" }>> = {
  ARMOIRE_BASSE: { libelle: "Armoires basses", m3: "boite" },
  ARMOIRE_HAUTE: { libelle: "Armoires hautes", m3: "boite" },
  GARDE_MANGER: { libelle: "Garde-manger", m3: "boite" },
  ILOT: { libelle: "Îlot", m3: "boite" },
  PENINSULE: { libelle: "Péninsule", m3: "boite" },
  VANITE: { libelle: "Vanité", m3: "boite" },
  LINGERIE: { libelle: "Lingerie", m3: "boite" },
  BAIN: { libelle: "Bain", m3: 0.5 },
  DOUCHE: { libelle: "Douche", m3: 0.6 },
  TOILETTE: { libelle: "Toilette", m3: 0.15 },
  EVIER: { libelle: "Évier", m3: 0.05 },
  HOTTE: { libelle: "Hotte", m3: 0.1 },
};

function longueurDuMur(m: MurSaisie, plan: PlanCalcule, i: number): number {
  const corde = m.longueur.mm ?? plan.murs[i]?.longueurMm ?? 0;
  return m.flecheMm && corde > 0 ? arcDeMur(corde, m.flecheMm).longueurMm : corde;
}

/** Couvre une longueur avec des feuilles (formats croissants) en reprenant d'abord les chutes. */
function couvrir(L: number, formats: number[], chutes: number[], compte: Map<number, number>): number {
  let reutilisees = 0;
  let reste = L;
  const plusLong = formats[formats.length - 1];
  while (reste > plusLong) {
    compte.set(plusLong, (compte.get(plusLong) ?? 0) + 1);
    reste -= plusLong;
  }
  if (reste < 25) return reutilisees;
  // Plus petite chute qui suffit.
  let k = -1;
  chutes.forEach((c, i) => { if (c >= reste && (k < 0 || c < chutes[k])) k = i; });
  if (k >= 0) {
    reutilisees++;
    const r = chutes[k] - reste;
    if (r >= 300) chutes[k] = r; else chutes.splice(k, 1);
    return reutilisees;
  }
  const f = formats.find((x) => x >= reste) ?? plusLong;
  compte.set(f, (compte.get(f) ?? 0) + 1);
  if (f - reste >= 300) chutes.push(f - reste);
  return reutilisees;
}

/** Gypse des murs : feuilles de 4 pi posées à l'horizontale, rangée par rangée ; la dernière rangée en bandes. */
export function calepinerGypse(murs: { longueurMm: number; hauteurMm: number }[], o: OptionsGypse = {}): Omit<ResultatGypse, "plafond"> {
  const formats = [...new Set((o.formatsPi?.length ? o.formatsPi : [8, 10, 12]).filter((x) => x > 0))].sort((a, b) => a - b).map((p) => Math.round(p * MM_PAR_PI));
  const compte = new Map<number, number>();
  const chutes: number[] = [];
  let reutilisees = 0;
  // Bandes de la dernière rangée, par hauteur de bande : une feuille donne floor(4 pi / bande) bandes.
  const bandes = new Map<number, Map<number, number>>();
  const chutesBandes = new Map<number, number[]>();
  for (const m of murs) {
    if (m.longueurMm <= 0 || m.hauteurMm <= 0) continue;
    const pleines = Math.floor(m.hauteurMm / LARGEUR_GYPSE_MM + 1e-6);
    const reste = m.hauteurMm - pleines * LARGEUR_GYPSE_MM;
    for (let r = 0; r < pleines; r++) reutilisees += couvrir(m.longueurMm, formats, chutes, compte);
    if (reste >= 25) {
      const h = Math.round(reste);
      const c = bandes.get(h) ?? new Map<number, number>();
      const ch = chutesBandes.get(h) ?? [];
      reutilisees += couvrir(m.longueurMm, formats, ch, c);
      bandes.set(h, c);
      chutesBandes.set(h, ch);
    }
  }
  for (const [h, c] of bandes) {
    const parFeuille = Math.max(1, Math.floor(LARGEUR_GYPSE_MM / h));
    for (const [f, n] of c) compte.set(f, (compte.get(f) ?? 0) + Math.ceil(n / parFeuille));
  }
  // Pertes sur le TOTAL (pas format par format, ce qui gonflerait à chaque arrondi), ajoutées au format le plus utilisé.
  const brut = [...compte.values()].reduce((s, x) => s + x, 0);
  const enPlus = Math.ceil(brut * (1 + Math.max(0, o.pertePct ?? 5) / 100) - 1e-9) - brut;
  if (enPlus > 0) {
    const [fmax] = [...compte.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
    compte.set(fmax, compte.get(fmax)! + enPlus);
  }
  const feuilles = formats
    .map((f) => ({ formatPi: Math.round(f / MM_PAR_PI), nombre: compte.get(f) ?? 0 }))
    .filter((x) => x.nombre > 0);
  return { feuilles, total: feuilles.reduce((s, x) => s + x.nombre, 0), chutesReutilisees: reutilisees };
}

function ceramique(zone: string, poly: Pt[], trous: Pt[][], o: OptionsCeramique): ResultatCeramique {
  const pose = o.pose ?? "DROITE";
  const cal = calepiner(poly, trous, o.carreau, o.jointMm ?? 3, pose, o.origine ?? "CENTRE");
  const pertePct = o.pertePct ?? PERTE_POSE_DEFAUT[pose];
  const carreauxACommander = Math.ceil(cal.carreaux * (1 + pertePct / 100));
  const aireCarreauPi2 = (o.carreau.largeurMm * o.carreau.longueurMm) / MM2_PAR_PI2;
  const parBoite = o.carreauxParBoite && o.carreauxParBoite > 0 ? Math.floor(o.carreauxParBoite)
    : o.piCarresParBoite && o.piCarresParBoite > 0 && aireCarreauPi2 > 0 ? Math.max(1, Math.round(o.piCarresParBoite / aireCarreauPi2)) : null;
  return {
    zone, calepinage: cal, aireNettePi2: pi2(cal.aireMm2), pose, pertePct, carreauxACommander,
    carreauxParBoite: parBoite, boites: parBoite ? Math.ceil(carreauxACommander / parBoite) : null,
  };
}

export function calculerQuantites(f: FicheSaisie, o: OptionsQuantites = {}): QuantitesFiche {
  const base = quantitesDepuisReleve(f);
  const plan = calculerPlan(f);
  const manques = [...base.manques];
  const totaux: QuantitesFiche["totaux"] = {};

  // Fiabilité des mesures qui portent la hauteur.
  const fPlafond = noter(fiab(), f.hauteurPlafond);
  if (f.plafond && f.plafond.forme !== "PLAT") noter(fPlafond, f.plafond.bas);
  const plafondMm = hauteurMoyennePlafond(f, DEFAUTS_MM.plafond);
  if (f.hauteurPlafond.mm === null) manques.push("hauteur du plafond non mesurée (8 pi supposés)");

  // Reprise des quantités existantes (même calcul que l'estimateur), avec la confiance des murs.
  const fMurs = f.murs.reduce((a, m) => noter(a, m.longueur), fiab());
  const libelles: Record<CleReleve, string> = {
    surfacePlancher: "Surface de plancher", perimetre: "Périmètre", surfaceMurs: "Surface des murs (estimateur)",
    surfacePlafond: "Surface de plafond", surfaceMursEtPlafond: "Murs et plafond (estimateur)", longueurComptoir: "Longueur de comptoir existant",
    surfaceComptoir: "Surface de comptoir existant", plinthes: "Plinthes (estimateur)", armoiresADemolir: "Armoires existantes à démolir",
    mursADemolir: "Murs à démolir", mursAConstruire: "Murs à construire",
  };
  for (const [cle, q] of Object.entries(base.quantites) as [CleReleve, NonNullable<(typeof base.quantites)[CleReleve]>][]) {
    // Une quantité « mesurée » par l'estimateur l'est entièrement ; sinon, la part confirmée des murs et du plafond.
    const confiance = q.etat === "MESUREE" ? 100 : Math.min(99, confianceDe(fusion(fMurs, fPlafond)));
    totaux[cle] = { libelle: libelles[cle], valeur: q.valeur, unite: q.unite as UniteQuantite, etat: q.etat, confiance, ...(q.detail ? { detail: q.detail } : {}) };
  }

  // ── Murs, un par un ──
  const parRef = new Map(f.elements.map((e) => [e.ref, e]));
  const murs: MurQuantites[] = f.murs.map((m, i) => {
    const L = longueurDuMur(m, plan, i);
    const H = hauteurDuMur(m, plafondMm);
    const fL = noter(fiab(), m.longueur);
    const fH = m.genre === "OUVERT" ? fiab() : m.hauteur && m.hauteur.mm !== null ? noter(fiab(), m.hauteur) : m.genre === "DEMI" || m.genre === "NAIN" ? noter(fiab(), null) : { ...fPlafond };
    const finition = m.genre !== "OUVERT" && m.statut !== "A_DEMOLIR";
    const ouvertures: OuvertureMur[] = plan.elements
      .filter((e) => e.murRef === m.ref && TYPES_OUVERTURE.has(e.type))
      .map((e) => {
        const s = parRef.get(e.ref)!;
        const t = e.type as OuvertureMur["type"];
        const [, hDef] = DEFAUTS_MM.ouverture[t];
        const fo = noter(noter(noter(fiab(), s.largeur), s.hauteur), positionMesuree(s));
        return {
          ref: e.ref, type: t, positionMm: Math.max(0, e.positionMm), largeurMm: e.largeurMm,
          hauteurMm: Math.min(s.hauteur.mm ?? hDef, H || hDef),
          hauteurSolMm: s.hauteurSol.mm ?? (t === "FENETRE" ? ALLEGE_FENETRE_DEFAUT_MM : 0),
          fiabilite: fo,
        };
      });
    const brut = finition ? L * H : 0;
    const ouv = finition ? ouvertures.reduce((s, x) => s + x.largeurMm * x.hauteurMm, 0) : 0;
    const portes = ouvertures.filter((x) => x.type !== "FENETRE").reduce((s, x) => s + x.largeurMm, 0);
    const fm = fusion(fL, fH, ...ouvertures.map((x) => x.fiabilite));
    return {
      ref: m.ref, numero: i + 1, nom: m.nom?.trim() || `Mur ${i + 1}`, longueurMm: Math.round(L), hauteurMm: Math.round(H), finition,
      brutPi2: pi2(brut), ouverturesPi2: pi2(ouv), netPi2: pi2(Math.max(0, brut - ouv)),
      plinthesPi: finition ? pi(Math.max(0, L - portes)) : 0,
      ouvertures, etat: etatDe(fm), confiance: confianceDe(fm),
    };
  });
  const mursFinis = murs.filter((m) => m.finition);
  const fTousMurs = fusion(...mursFinis.map((m) => {
    const src = f.murs[m.numero - 1];
    return fusion(noter(fiab(), src.longueur), fPlafond, ...m.ouvertures.map((x) => x.fiabilite));
  }));

  // Ouvertures non placées sur un mur (porte « à relever ») : déduites du total seulement.
  const nonPlacees = f.elements.filter((e) => TYPES_OUVERTURE.has(e.type) && !plan.elements.some((p) => p.ref === e.ref && p.murRef));
  const aireNonPlacees = nonPlacees.reduce((s, e) => {
    const [l, h] = DEFAUTS_MM.ouverture[e.type];
    return s + (e.largeur.mm ?? l) * (e.hauteur.mm ?? h);
  }, 0);
  const portesNonPlacees = nonPlacees.filter((e) => e.type !== "FENETRE").reduce((s, e) => s + (e.largeur.mm ?? DEFAUTS_MM.ouverture[e.type][0]), 0);
  const fNonPlacees = nonPlacees.reduce((a, e) => noter(noter(a, e.largeur), e.hauteur), fiab());
  const detailNonPlacees = nonPlacees.length ? `${nonPlacees.length} ouverture${nonPlacees.length > 1 ? "s" : ""} non placée${nonPlacees.length > 1 ? "s" : ""} sur un mur, déduite${nonPlacees.length > 1 ? "s" : ""} du total` : undefined;

  const brutTotal = mursFinis.reduce((s, m) => s + m.brutPi2, 0);
  const ouvTotal = mursFinis.reduce((s, m) => s + m.ouverturesPi2, 0) + pi2(aireNonPlacees);
  const netTotal = r1(Math.max(0, brutTotal - ouvTotal));
  const fNet = fusion(fTousMurs, fNonPlacees);
  if (mursFinis.length) {
    totaux.surfaceMursBrute = quantite("Surface des murs (brute)", r1(brutTotal), "pi²", fTousMurs);
    totaux.surfaceOuvertures = quantite("Ouvertures déduites", r1(ouvTotal), "pi²", fNet, detailNonPlacees);
    totaux.surfaceMursNette = quantite("Surface des murs (nette)", netTotal, "pi²", fNet, detailNonPlacees);
    totaux.plinthes = quantite("Plinthes", r1(Math.max(0, mursFinis.reduce((s, m) => s + m.plinthesPi, 0) - pi(portesNonPlacees))), "pi lin.", fusion(...mursFinis.map((m) => noter(fiab(), f.murs[m.numero - 1].longueur)), fNonPlacees), "portes et passages déduits");
  }

  // ── Cadrages (un côté : celui de la pièce) et pièces à couper ──
  const wc = o.largeurCadrageMm ?? 64;
  const piecesCoupe: PieceDemandee[] = [];
  let cadPortes = 0, cadFenetres = 0;
  let fPortes = fiab(), fFenetres = fiab();
  const toutesOuvertures = [
    ...murs.filter((m) => m.finition).flatMap((m) => m.ouvertures.map((x) => ({ x, ou: m.nom }))),
    ...nonPlacees.map((e) => ({
      x: { ref: e.ref, type: e.type as OuvertureMur["type"], positionMm: 0, largeurMm: e.largeur.mm ?? DEFAUTS_MM.ouverture[e.type][0], hauteurMm: e.hauteur.mm ?? DEFAUTS_MM.ouverture[e.type][1], hauteurSolMm: 0, fiabilite: noter(noter(fiab(), e.largeur), e.hauteur) },
      ou: e.nom?.trim() || "non placée",
    })),
  ];
  for (const { x, ou } of toutesOuvertures) {
    const nom = parRef.get(x.ref)?.nom?.trim();
    const quoi = `${x.type === "FENETRE" ? "Fenêtre" : x.type === "PORTE" ? "Porte" : "Ouverture"}${nom ? ` « ${nom} »` : ""} (${ou})`;
    if (x.type === "FENETRE") {
      // Cadrage complet sur 4 côtés, 2 onglets par pièce.
      piecesCoupe.push({ libelle: `Cadrage montant, ${quoi}`, longueurMm: Math.round(x.hauteurMm + 2 * wc), quantite: 2, onglets: 2, jointPermis: false });
      piecesCoupe.push({ libelle: `Cadrage traverse, ${quoi}`, longueurMm: Math.round(x.largeurMm + 2 * wc), quantite: 2, onglets: 2, jointPermis: false });
      cadFenetres += 2 * (x.hauteurMm + 2 * wc) + 2 * (x.largeurMm + 2 * wc);
      fFenetres = fusion(fFenetres, x.fiabilite);
    } else {
      // Deux jambages (onglet en haut) et une tête (deux onglets).
      piecesCoupe.push({ libelle: `Cadrage jambage, ${quoi}`, longueurMm: Math.round(x.hauteurMm + wc), quantite: 2, onglets: 1, jointPermis: false });
      piecesCoupe.push({ libelle: `Cadrage tête, ${quoi}`, longueurMm: Math.round(x.largeurMm + 2 * wc), quantite: 1, onglets: 2, jointPermis: false });
      cadPortes += 2 * (x.hauteurMm + wc) + x.largeurMm + 2 * wc;
      fPortes = fusion(fPortes, x.fiabilite);
    }
  }
  if (cadPortes) totaux.cadragesPortes = quantite("Cadrages de portes et passages (un côté)", pi(cadPortes), "pi lin.", fPortes, `onglets compris (cadrage de ${wc} mm)`);
  if (cadFenetres) totaux.cadragesFenetres = quantite("Cadrages de fenêtres", pi(cadFenetres), "pi lin.", fFenetres, `4 côtés, onglets compris (cadrage de ${wc} mm)`);

  // Plinthes : un morceau par tronçon de mur entre les portes ; onglet aux coins de la pièce.
  const n = f.murs.length;
  murs.forEach((m, i) => {
    if (!m.finition) return;
    const coupures = m.ouvertures.filter((x) => x.type !== "FENETRE").map((x) => [x.positionMm, x.positionMm + x.largeurMm] as const).sort((a, b) => a[0] - b[0]);
    const troncons: [number, number][] = [];
    let debut = 0;
    for (const [a, b] of coupures) {
      if (a > debut) troncons.push([debut, Math.min(a, m.longueurMm)]);
      debut = Math.max(debut, b);
    }
    if (debut < m.longueurMm) troncons.push([debut, m.longueurMm]);
    const coinAvant = f.murs[(i - 1 + n) % n].genre !== "OUVERT";
    const coinApres = f.murs[(i + 1) % n].genre !== "OUVERT";
    const utiles = troncons.filter(([a, b]) => b - a >= 50);
    utiles.forEach(([a, b], k) => {
      const onglets = ((a <= 1 && coinAvant ? 1 : 0) + (b >= m.longueurMm - 1 && coinApres ? 1 : 0)) as 0 | 1 | 2;
      piecesCoupe.push({ libelle: `Plinthe, ${m.nom}${utiles.length > 1 ? ` (${k + 1}/${utiles.length})` : ""}`, longueurMm: Math.round(b - a), quantite: 1, onglets });
    });
  });

  // ── Peinture ──
  const p = o.peinture ?? {};
  const couverture = p.couverturePi2 && p.couverturePi2 > 0 ? p.couverturePi2 : 350;
  const couches = p.couches && p.couches > 0 ? Math.round(p.couches) : 2;
  const pertePeinture = 1 + Math.max(0, p.pertePct ?? 10) / 100;
  if (mursFinis.length) {
    totaux.peintureMursSurface = quantite("Murs à peindre", netTotal, "pi²", fNet);
    totaux.peintureMursGallons = quantite("Peinture des murs", Math.ceil((netTotal * couches * pertePeinture) / couverture), "gal", fNet, `${couches} couche${couches > 1 ? "s" : ""}, ${couverture} pi²/gal, pertes ${Math.round((pertePeinture - 1) * 100)} %`);
  }
  const plafond = totaux.surfacePlafond;
  if (plafond) {
    const fPl = fusion(fMurs);
    totaux.peinturePlafondGallons = { ...quantite("Peinture du plafond", Math.ceil((plafond.valeur * couches * pertePeinture) / couverture), "gal", fPl, `${plafond.valeur} pi², ${couches} couche${couches > 1 ? "s" : ""}`), etat: plafond.etat };
  }

  // ── Gypse ──
  const g = calepinerGypse(mursFinis.map((m) => ({ longueurMm: m.longueurMm, hauteurMm: m.hauteurMm })), o.gypse);
  let gPlafond = 0;
  if (o.gypse?.plafond && plafond) {
    const feuille = LARGEUR_GYPSE_MM * Math.round(12 * MM_PAR_PI);
    gPlafond = Math.ceil((plafond.valeur * MM2_PAR_PI2 / feuille) * (1 + Math.max(0, o.gypse.pertePct ?? 5) / 100));
    totaux.gypsePlafondFeuilles = { ...quantite("Gypse du plafond (4 × 12)", gPlafond, "feuilles", fMurs), etat: plafond.etat };
  }
  const gypse: ResultatGypse = { ...g, plafond: gPlafond };
  if (g.total) totaux.gypseFeuilles = quantite("Gypse des murs", g.total, "feuilles", fTousMurs, g.feuilles.map((x) => `${x.nombre} × 4 × ${x.formatPi}`).join(", ") + (g.chutesReutilisees ? ` (${g.chutesReutilisees} chute${g.chutesReutilisees > 1 ? "s" : ""} réutilisée${g.chutesReutilisees > 1 ? "s" : ""})` : ""));

  // ── Céramique de plancher ──
  let ceramiquePlancher: ResultatCeramique | null = null;
  if (o.ceramiquePlancher && f.murs.length >= 3) {
    const poly: Pt[] = plan.murs.map((m) => [m.debut[0], m.debut[1]]);
    const sansSous = new Set(o.ceramiquePlancher.sansSous ?? ["BAIN", "DOUCHE"]);
    const trous: Pt[][] = plan.elements.filter((e) => sansSous.has(e.type)).map((e) => e.coins.map((c) => [c[0], c[1]] as Pt));
    ceramiquePlancher = ceramique("Plancher", poly, trous, o.ceramiquePlancher);
    const fc = fusion(fMurs, ...f.elements.filter((e) => sansSous.has(e.type)).map((e) => noter(noter(fiab(), e.largeur), e.profondeur)));
    totaux.ceramiquePlancherSurface = quantite("Céramique de plancher (surface nette)", ceramiquePlancher.aireNettePi2, "pi²", fc, sansSous.size ? "sans le dessous du bain et de la douche" : undefined);
    totaux.ceramiquePlancherCarreaux = quantite("Céramique de plancher", ceramiquePlancher.carreauxACommander, "carreaux", fc,
      `${ceramiquePlancher.aireNettePi2} pi² nets, ${ceramiquePlancher.calepinage.entiers} entiers + ${ceramiquePlancher.calepinage.coupes} coupés, pertes ${ceramiquePlancher.pertePct} %`);
    if (ceramiquePlancher.boites !== null) totaux.ceramiquePlancherBoites = quantite("Céramique de plancher (boîtes)", ceramiquePlancher.boites, "boîtes", fc, `${ceramiquePlancher.carreauxParBoite} carreaux par boîte`);
  }

  // ── Céramique de mur ──
  const ceramiqueMur: ResultatCeramique[] = [];
  if (o.ceramiqueMur?.zones.length) {
    let fz = fiab();
    for (const z of o.ceramiqueMur.zones) {
      const m = murs.find((x) => x.ref === z.murRef);
      if (!m || !m.finition) continue;
      const bas = Math.max(0, z.basMm ?? 0);
      const haut = Math.min(m.hauteurMm, z.hautMm ?? m.hauteurMm);
      if (haut <= bas) continue;
      const poly: Pt[] = [[0, bas], [m.longueurMm, bas], [m.longueurMm, haut], [0, haut]];
      // Ouvertures dans la zone (rectangle de l'ouverture coupé à la zone).
      const trous: Pt[][] = m.ouvertures
        .map((x) => [Math.max(0, x.positionMm), Math.max(bas, x.hauteurSolMm), Math.min(m.longueurMm, x.positionMm + x.largeurMm), Math.min(haut, x.hauteurSolMm + x.hauteurMm)] as const)
        .filter(([x0, y0, x1, y1]) => x1 > x0 && y1 > y0)
        .map(([x0, y0, x1, y1]) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as Pt[]);
      ceramiqueMur.push(ceramique(`${m.nom}${bas || haut < m.hauteurMm ? ` (${Math.round(bas)} à ${Math.round(haut)} mm)` : ""}`, poly, trous, o.ceramiqueMur));
      noter(fz, f.murs[m.numero - 1].longueur);
      if (z.hautMm == null) for (const x of fPlafondListe(f)) noter(fz, x);
      fz = fusion(fz, ...m.ouvertures.map((x) => x.fiabilite));
    }
    if (ceramiqueMur.length) {
      const total = ceramiqueMur.reduce((s, c) => s + c.carreauxACommander, 0);
      totaux.ceramiqueMurSurface = quantite("Céramique de mur (surface nette)", r1(ceramiqueMur.reduce((s, c) => s + c.aireNettePi2, 0)), "pi²", fz, "ouvertures déduites");
      totaux.ceramiqueMurCarreaux = quantite("Céramique de mur", total, "carreaux", fz, `${r1(ceramiqueMur.reduce((s, c) => s + c.aireNettePi2, 0))} pi² nets sur ${ceramiqueMur.length} zone${ceramiqueMur.length > 1 ? "s" : ""}`);
      const parBoite = ceramiqueMur[0].carreauxParBoite;
      if (parBoite) totaux.ceramiqueMurBoites = quantite("Céramique de mur (boîtes)", Math.ceil(total / parBoite), "boîtes", fz, `${parBoite} carreaux par boîte`);
    }
  }

  // ── Démolition et rebuts ──
  const d = o.demolition ?? {};
  const foison = d.foisonnement && d.foisonnement > 0 ? d.foisonnement : 1.3;
  let rebutsM3 = 0;
  const aDemolir = murs.filter((m) => f.murs[m.numero - 1].statut === "A_DEMOLIR" && f.murs[m.numero - 1].genre !== "OUVERT");
  if (aDemolir.length) {
    const s = aDemolir.reduce((t, m) => t + (m.longueurMm * m.hauteurMm) / 1e6, 0); // m² d'une face
    totaux.demolitionGypse = quantite("Gypse à arracher (murs démolis, 2 faces)", r1((2 * s * 1e6) / MM2_PAR_PI2), "pi²", fusion(...aDemolir.map((m) => noter(fiab(), f.murs[m.numero - 1].longueur)), fPlafond));
    rebutsM3 += s * 0.05; // gypse 2 faces + colombages, à plat
  }
  if (d.plancher && totaux.surfacePlancher) {
    totaux.demolitionPlancher = { ...totaux.surfacePlancher, libelle: "Revêtement de plancher à arracher" };
    rebutsM3 += (totaux.surfacePlancher.valeur * MM2_PAR_PI2 / 1e6) * 0.02;
  }
  const elementsADemolir: QuantitesFiche["elementsADemolir"] = [];
  if (d.amenagement) {
    const fe = fiab();
    const parType = new Map<TypeElementPiece, ElementSaisie[]>();
    for (const e of f.elements) if (DEMOLISSABLES[e.type]) parType.set(e.type, [...(parType.get(e.type) ?? []), e]);
    for (const [type, liste] of parType) {
      const info = DEMOLISSABLES[type]!;
      elementsADemolir.push({ type, libelle: info.libelle, nombre: liste.length });
      for (const e of liste) {
        noter(fe, e.largeur);
        if (info.m3 === "boite") {
          const l = (e.largeur.mm ?? 610) / 1000, pr = (e.profondeur.mm ?? (type === "ARMOIRE_HAUTE" ? 330 : 610)) / 1000, h = (e.hauteur.mm ?? (type === "ARMOIRE_HAUTE" ? 760 : type === "GARDE_MANGER" ? 2130 : 900)) / 1000;
          rebutsM3 += l * pr * h * 0.3; // caissons défaits : environ le tiers du volume
        } else rebutsM3 += info.m3;
      }
    }
    if (elementsADemolir.length) totaux.demolitionElements = quantite("Aménagement existant à démolir", elementsADemolir.reduce((s, x) => s + x.nombre, 0), "un.", fe, elementsADemolir.map((x) => `${x.libelle} : ${x.nombre}`).join(", "));
  }
  if (rebutsM3 > 0) {
    totaux.rebuts = { libelle: "Rebuts (volume foisonné)", valeur: r1((rebutsM3 * foison) / 0.7646), unite: "vg³", etat: "ESTIMEE", confiance: 30, detail: `approximation, foisonnement ${foison} ; à confirmer pour le conteneur` };
  }

  // Note de confiance du relevé : le moteur, même pour une pièce d'équerre.
  const forme = f.murs.length >= 3 ? calculerForme(f) : null;
  return { murs, totaux, gypse, ceramiquePlancher, ceramiqueMur, piecesCoupe, elementsADemolir, noteReleve: forme ? forme.moteur.confiance : null, manques: [...new Set(manques)] };
}

/** Fiabilité de la position d'un élément : mesurée, au coin (exacte), relative à un autre (déduite) ou inconnue. */
function positionMesuree(e: ElementSaisie): Mesure | null {
  if (e.position.mm !== null) return e.position;
  if (e.coin) return { mm: 0, etat: "CONFIRMEE" };
  if (e.relation && e.referenceRef) return { mm: 0, etat: "ESTIMEE" };
  return null;
}

/** Mesures qui portent la hauteur du plafond (haute, et basse si en pente). */
function fPlafondListe(f: FicheSaisie): Mesure[] {
  return f.plafond && f.plafond.forme !== "PLAT" ? [f.hauteurPlafond, f.plafond.bas] : [f.hauteurPlafond];
}

/** Ligne de texte d'une quantité (« Surface des murs (nette) : 312,4 pi², mesurée »). */
export function texteQuantite(q: Quantite): string {
  const v = String(q.valeur).replace(".", ",");
  return `${q.libelle} : ${v} ${q.unite}, ${q.etat === "MESUREE" ? "mesurée" : `estimée (confiance ${q.confiance} %)`}${q.detail ? ` (${q.detail})` : ""}`;
}

// ── Pont vers l'estimateur ───────────────────────────────────────────────────

/** Quantités au format de l'estimateur (lib/estimate/releve.ts, QuantiteReleve) : même forme que quantitesDepuisReleve. */
export function quantitesPourEstimateur(q: QuantitesFiche): Partial<Record<CleQuantite, { valeur: number; unite: string; etat: EtatQuantite; detail?: string }>> {
  const out: Partial<Record<CleQuantite, { valeur: number; unite: string; etat: EtatQuantite; detail?: string }>> = {};
  for (const [cle, x] of Object.entries(q.totaux) as [CleQuantite, Quantite][]) {
    out[cle] = { valeur: x.valeur, unite: x.unite, etat: x.etat, ...(x.detail ? { detail: x.detail } : {}) };
  }
  return out;
}

/**
 * Paramètres d'assemblage ← quantités du relevé, PROPOSITION pour remplacer / compléter PARAMETRES_DEPUIS_RELEVE de
 * lib/estimate/releve.ts (fichier d'un autre module : à brancher par l'intégrateur). Codes et paramètres vérifiés dans
 * lib/estimate/seed-donnees.ts.
 */
export const PARAMETRES_DEPUIS_QUANTITES: Record<string, Record<string, CleQuantite>> = {
  DEMOLITION_PLANCHER: { surface: "surfacePlancher" },
  DEMOLITION_INTERIEURE: { surfaceMurs: "demolitionGypse", surfacePlancher: "demolitionPlancher" },
  CERAMIQUE_PLANCHER: { surface: "ceramiquePlancherSurface" },
  CERAMIQUE_DOUCHE: { surface: "ceramiqueMurSurface" },
  PLANCHER_FLOTTANT: { surface: "surfacePlancher", plinthes: "plinthes" },
  GYPSE_JOINTS_PEINTURE: { surface: "surfaceMursNette" },
  PLAFOND_GYPSE: { surface: "surfacePlafond" },
  PEINTURE_MURS: { surface: "surfaceMursEtPlafond" },
  COMPTOIR_QUARTZ: { surface: "surfaceComptoir" },
};
