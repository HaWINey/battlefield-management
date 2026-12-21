/**
 * Relevé guidé (lot D) — OUVERTURES EN RAFALE. Module PUR (client et serveur).
 *
 * Une suite ordonnée de cibles pour relever une ouverture au ruban sans toucher l'écran : chaque mesure reçue
 * remplit l'étape en cours et passe à la suivante. Ordre sur place, face au mur, depuis l'intérieur :
 *   coin → début de l'ouverture, largeur, hauteur, allège (fenêtre, passe-plat), cadrage (facultatif).
 * Le sens d'ouverture se choisit d'un toucher (ce n'est pas une mesure).
 *
 * Conversion vers l'élément de la fiche au format EXISTANT (ElementSaisie) :
 *   porte → PORTE ; fenêtre → FENETRE ; porte-patio → PORTE nommée « Porte-patio » ;
 *   arche → OUVERTURE nommée « Arche » ; passe-plat → OUVERTURE nommée « Passe-plat » (hauteurSol = allège).
 * Sorte, sens et cadrage vont dans la marque de la note (./marques.ts). Positions depuis le DÉBUT du mur.
 */
import { positionDepuisDroite } from "../croquis-elements";
import { NON_MESUREE, type ElementSaisie, type Mesure, type TypeElementPiece } from "../types";
import { ecrireMarques, lireMarques } from "./marques";

export type SorteOuverture = "PORTE" | "FENETRE" | "PORTE_PATIO" | "ARCHE" | "PASSE_PLAT";
export const SORTES_OUVERTURE: readonly SorteOuverture[] = ["PORTE", "FENETRE", "PORTE_PATIO", "ARCHE", "PASSE_PLAT"];
export const LIBELLE_SORTE: Record<SorteOuverture, string> = {
  PORTE: "Porte", FENETRE: "Fenêtre", PORTE_PATIO: "Porte-patio", ARCHE: "Arche", PASSE_PLAT: "Passe-plat",
};

export type ChampRafale = "distance" | "largeur" | "hauteur" | "allege" | "cadrage";
export type DepuisCoin = "gauche" | "droite";

/**
 * Sens d'ouverture, vu de l'INTÉRIEUR de la pièce, face au mur :
 *   GAUCHE_* / DROITE_* : côté des charnières ; *_TIRANT = la porte s'ouvre vers soi (dans la pièce),
 *   *_POUSSANT = elle s'ouvre de l'autre côté du mur. COULISSANT_* : côté du panneau qui glisse.
 */
export type SensOuverture =
  | "GAUCHE_TIRANT" | "GAUCHE_POUSSANT" | "DROITE_TIRANT" | "DROITE_POUSSANT"
  | "COULISSANT_GAUCHE" | "COULISSANT_DROITE" | "POCHETTE" | "AUCUN";
export const LIBELLE_SENS: Record<SensOuverture, string> = {
  GAUCHE_TIRANT: "Charnières à gauche, s'ouvre vers moi",
  GAUCHE_POUSSANT: "Charnières à gauche, s'ouvre de l'autre côté",
  DROITE_TIRANT: "Charnières à droite, s'ouvre vers moi",
  DROITE_POUSSANT: "Charnières à droite, s'ouvre de l'autre côté",
  COULISSANT_GAUCHE: "Panneau mobile à gauche",
  COULISSANT_DROITE: "Panneau mobile à droite",
  POCHETTE: "Porte coulissante (pochette ou grange)",
  AUCUN: "Sans porte",
};
export function sensPossibles(s: SorteOuverture): SensOuverture[] {
  if (s === "PORTE") return ["GAUCHE_TIRANT", "GAUCHE_POUSSANT", "DROITE_TIRANT", "DROITE_POUSSANT", "POCHETTE"];
  if (s === "PORTE_PATIO") return ["COULISSANT_GAUCHE", "COULISSANT_DROITE"];
  return [];
}

export interface EtapeRafale {
  champ: ChampRafale;
  libelle: string;
  /** Ce qu'on fait avec le ruban, en une phrase. */
  consigne: string;
  facultative: boolean;
}

/** Étapes de la rafale, dans l'ordre où on les prend sur place. */
export function etapesRafale(sorte: SorteOuverture, depuis: DepuisCoin = "gauche"): EtapeRafale[] {
  const coin = depuis === "gauche" ? "gauche" : "droite";
  const e: EtapeRafale[] = [
    { champ: "distance", libelle: `Coin de ${coin} → début`, consigne: `Du coin de ${coin} jusqu'au bord ${sorte === "ARCHE" || sorte === "PASSE_PLAT" ? "de l'ouverture" : "du cadre (sans la moulure)"}.`, facultative: false },
    { champ: "largeur", libelle: "Largeur", consigne: sorte === "ARCHE" ? "Largeur de l'arche, d'un côté à l'autre." : "Largeur de l'ouverture brute, d'un montant à l'autre.", facultative: false },
    { champ: "hauteur", libelle: sorte === "ARCHE" ? "Hauteur sous l'arche" : "Hauteur", consigne: sorte === "FENETRE" || sorte === "PASSE_PLAT" ? "Du bas au haut de l'ouverture." : "Du plancher au haut de l'ouverture.", facultative: false },
  ];
  if (sorte === "FENETRE" || sorte === "PASSE_PLAT") e.push({ champ: "allege", libelle: "Allège", consigne: "Du plancher au bas de l'ouverture.", facultative: false });
  if (sorte !== "PASSE_PLAT") e.push({ champ: "cadrage", libelle: "Cadrage", consigne: "Largeur de la moulure du cadrage (facultatif).", facultative: true });
  return e;
}

export interface EtatRafale {
  murRef: string;
  sorte: SorteOuverture;
  depuis: DepuisCoin;
  valeurs: Partial<Record<ChampRafale, number>>;
  /** Étapes facultatives passées sans mesure. */
  passees: ChampRafale[];
  /** Index de l'étape en cours ; = nombre d'étapes quand la rafale est finie. */
  etape: number;
  sens: SensOuverture | null;
  /** Pour « Annuler » : chaque mesure posée, avec ce qu'il y avait avant. */
  historique: { champ: ChampRafale; avant: number | undefined; etapeAvant: number }[];
}

export function demarrerRafale(murRef: string, sorte: SorteOuverture, depuis: DepuisCoin = "gauche"): EtatRafale {
  return { murRef, sorte, depuis, valeurs: {}, passees: [], etape: 0, sens: sensPossibles(sorte).length ? null : "AUCUN", historique: [] };
}

export function etapeCourante(etat: EtatRafale): EtapeRafale | null {
  return etapesRafale(etat.sorte, etat.depuis)[etat.etape] ?? null;
}
export const estTerminee = (etat: EtatRafale): boolean => etat.etape >= etapesRafale(etat.sorte, etat.depuis).length;

/** Prochaine étape sans valeur (et pas passée) après `depuis` ; la fin si tout est rempli. */
function prochaine(etat: EtatRafale, apres: number): number {
  const etapes = etapesRafale(etat.sorte, etat.depuis);
  for (let i = apres + 1; i < etapes.length; i++) {
    const c = etapes[i].champ;
    if (etat.valeurs[c] === undefined && !etat.passees.includes(c)) return i;
  }
  // Une étape obligatoire laissée vide plus tôt (touchée puis sautée) : on y revient.
  const vide = etapes.findIndex((x) => !x.facultative && etat.valeurs[x.champ] === undefined);
  return vide >= 0 && vide !== apres ? vide : etapes.length;
}

/** Une mesure reçue (ruban ou pavé) remplit l'étape en cours et avance toute seule. Rafale finie : rien ne change. */
export function recevoirMesure(etat: EtatRafale, mm: number): EtatRafale {
  const e = etapeCourante(etat);
  if (!e || !Number.isFinite(mm) || mm < 0) return etat;
  const v = Math.round(mm);
  const valeurs = { ...etat.valeurs, [e.champ]: v };
  const suivant: EtatRafale = { ...etat, valeurs, passees: etat.passees.filter((c) => c !== e.champ), historique: [...etat.historique, { champ: e.champ, avant: etat.valeurs[e.champ], etapeAvant: etat.etape }] };
  return { ...suivant, etape: prochaine(suivant, etat.etape) };
}

/** Passer une étape FACULTATIVE (cadrage). Une étape obligatoire ne se passe pas. */
export function passerEtape(etat: EtatRafale): EtatRafale {
  const e = etapeCourante(etat);
  if (!e || !e.facultative) return etat;
  const suivant = { ...etat, passees: [...etat.passees.filter((c) => c !== e.champ), e.champ] };
  return { ...suivant, etape: prochaine(suivant, etat.etape) };
}

/** Annule la dernière mesure posée et revient à son étape. */
export function annulerEtape(etat: EtatRafale): EtatRafale {
  const d = etat.historique[etat.historique.length - 1];
  if (!d) return etat;
  const valeurs = { ...etat.valeurs };
  if (d.avant === undefined) delete valeurs[d.champ];
  else valeurs[d.champ] = d.avant;
  return { ...etat, valeurs, etape: d.etapeAvant, historique: etat.historique.slice(0, -1) };
}

/** Reprendre une étape précise (toucher sa ligne dans le résumé). */
export function allerA(etat: EtatRafale, champ: ChampRafale): EtatRafale {
  const i = etapesRafale(etat.sorte, etat.depuis).findIndex((x) => x.champ === champ);
  return i < 0 ? etat : { ...etat, etape: i, passees: etat.passees.filter((c) => c !== champ) };
}

/** Change la sorte en gardant les mesures qui ont encore un sens (l'allège disparaît pour une porte). */
export function changerSorte(etat: EtatRafale, sorte: SorteOuverture): EtatRafale {
  const champs = new Set(etapesRafale(sorte, etat.depuis).map((x) => x.champ));
  const valeurs = Object.fromEntries(Object.entries(etat.valeurs).filter(([c]) => champs.has(c as ChampRafale))) as EtatRafale["valeurs"];
  const sens = sensPossibles(sorte).includes(etat.sens as SensOuverture) ? etat.sens : sensPossibles(sorte).length ? null : "AUCUN";
  const base: EtatRafale = { ...etat, sorte, valeurs, sens, passees: etat.passees.filter((c) => champs.has(c)), historique: [] };
  return { ...base, etape: prochaine(base, -1) };
}

/** Compter depuis l'autre coin : la distance déjà prise n'a plus le même sens, elle est effacée. */
export function changerDepuis(etat: EtatRafale, depuis: DepuisCoin): EtatRafale {
  if (depuis === etat.depuis) return etat;
  const valeurs = { ...etat.valeurs };
  delete valeurs.distance;
  return { ...etat, depuis, valeurs, etape: 0, historique: [] };
}

export const choisirSens = (etat: EtatRafale, sens: SensOuverture): EtatRafale => ({ ...etat, sens });

// ── Cohérence ───────────────────────────────────────────────────────────────────────────────────

export interface AutreOuverture { ref: string; libelle: string; debutMm: number; finMm: number }
export interface ContexteMur {
  longueurMm: number | null;
  /** Hauteur disponible : hauteur propre du mur, sinon le plafond (null = pas mesurée). */
  hauteurMm: number | null;
  /** Ouvertures déjà posées sur ce mur (sans celle qu'on relève). */
  autres: AutreOuverture[];
}
export interface ProblemeRafale { gravite: "erreur" | "avertissement"; champ?: ChampRafale; message: string }

const TOLERANCE_MM = 3;

/** Début et fin de l'ouverture depuis le DÉBUT du mur, si on peut les calculer. */
export function bornesRafale(etat: EtatRafale, longueurMurMm: number | null): { debutMm: number; finMm: number } | null {
  const d = etat.valeurs.distance, l = etat.valeurs.largeur;
  if (d === undefined || l === undefined) return null;
  if (etat.depuis === "gauche") return { debutMm: d, finMm: d + l };
  const p = positionDepuisDroite(d, l, longueurMurMm);
  return p === null ? null : { debutMm: p, finMm: p + l };
}

/** Vérifie la rafale contre le mur : ce qui dépasse, ce qui chevauche, ce qui ne tient pas sous le plafond. */
export function verifierRafale(etat: EtatRafale, ctx: ContexteMur): ProblemeRafale[] {
  const p: ProblemeRafale[] = [];
  const v = etat.valeurs;
  const L = ctx.longueurMm;
  if (etat.depuis === "droite" && L === null && v.distance !== undefined) {
    p.push({ gravite: "erreur", champ: "distance", message: "Compter depuis la droite exige la longueur du mur : mesurez d'abord le mur." });
  }
  if (etat.depuis === "droite" && L !== null && v.distance !== undefined && v.largeur !== undefined && v.distance + v.largeur > L + TOLERANCE_MM) {
    p.push({ gravite: "erreur", champ: "distance", message: "L'ouverture dépasse le mur : distance et largeur font plus que la longueur du mur." });
  }
  const b = bornesRafale(etat, L);
  if (b && L !== null && b.finMm > L + TOLERANCE_MM) {
    p.push({ gravite: "erreur", champ: "largeur", message: `L'ouverture dépasse le mur de ${b.finMm - L} mm.` });
  }
  if (b && L !== null && v.cadrage !== undefined && (b.debutMm - v.cadrage < -TOLERANCE_MM || b.finMm + v.cadrage > L + TOLERANCE_MM)) {
    p.push({ gravite: "avertissement", champ: "cadrage", message: "Le cadrage déborde sur le mur voisin : à vérifier." });
  }
  if (b) {
    for (const a of ctx.autres) {
      if (b.debutMm < a.finMm - TOLERANCE_MM && a.debutMm < b.finMm - TOLERANCE_MM) {
        p.push({ gravite: "erreur", champ: "distance", message: `Chevauche « ${a.libelle} » déjà posée sur ce mur.` });
      }
    }
  }
  const bas = v.allege ?? 0;
  if (v.hauteur !== undefined && ctx.hauteurMm !== null && bas + v.hauteur > ctx.hauteurMm + TOLERANCE_MM) {
    p.push({ gravite: "erreur", champ: v.allege !== undefined ? "allege" : "hauteur", message: v.allege !== undefined ? "Allège + hauteur dépassent le plafond." : "Plus haute que le plafond." });
  }
  if (v.hauteur !== undefined && v.cadrage !== undefined && ctx.hauteurMm !== null && bas + v.hauteur + v.cadrage > ctx.hauteurMm + TOLERANCE_MM) {
    p.push({ gravite: "avertissement", champ: "cadrage", message: "Le cadrage du haut touche le plafond." });
  }
  // Valeurs étonnantes (mauvaise unité, mauvaise cible) : avertissements seulement.
  if (v.largeur !== undefined && (v.largeur < 300 || v.largeur > 6000)) p.push({ gravite: "avertissement", champ: "largeur", message: "Largeur étonnante : bonne unité ?" });
  if ((etat.sorte === "PORTE" || etat.sorte === "PORTE_PATIO") && v.hauteur !== undefined && v.hauteur < 1800) p.push({ gravite: "avertissement", champ: "hauteur", message: "Porte de moins de 6 pi : bonne mesure ?" });
  if (etat.sorte === "PORTE" && v.largeur !== undefined && v.largeur > 1300) p.push({ gravite: "avertissement", champ: "largeur", message: "Porte de plus de 51 po : porte double ? Choisissez plutôt « Arche » ou notez-le." });
  if ((etat.sorte === "FENETRE" || etat.sorte === "PASSE_PLAT") && v.allege !== undefined && v.allege < 150) p.push({ gravite: "avertissement", champ: "allege", message: "Allège presque au plancher : est-ce plutôt une porte-patio ?" });
  if (v.cadrage !== undefined && v.cadrage > 250) p.push({ gravite: "avertissement", champ: "cadrage", message: "Cadrage de plus de 10 po : bonne mesure ?" });
  if (etat.sens === null && sensPossibles(etat.sorte).length) p.push({ gravite: "avertissement", message: "Sens d'ouverture pas choisi." });
  return p;
}

/** Vrai = assez de mesures, sans erreur, pour ajouter l'ouverture au plan. */
export function peutAjouter(etat: EtatRafale, ctx: ContexteMur): boolean {
  const obligatoires = etapesRafale(etat.sorte, etat.depuis).filter((x) => !x.facultative).every((x) => etat.valeurs[x.champ] !== undefined);
  return obligatoires && !verifierRafale(etat, ctx).some((x) => x.gravite === "erreur");
}

// ── Conversion vers la fiche ────────────────────────────────────────────────────────────────────

const TYPE_DE: Record<SorteOuverture, TypeElementPiece> = { PORTE: "PORTE", FENETRE: "FENETRE", PORTE_PATIO: "PORTE", ARCHE: "OUVERTURE", PASSE_PLAT: "OUVERTURE" };
const NOM_DE: Record<SorteOuverture, string | null> = { PORTE: null, FENETRE: null, PORTE_PATIO: "Porte-patio", ARCHE: "Arche", PASSE_PLAT: "Passe-plat" };
const ok = (mm: number | undefined): Mesure => (mm === undefined ? NON_MESUREE : { mm, etat: "CONFIRMEE" });

/**
 * La rafale → un élément de la fiche (format existant), ou null s'il manque une mesure obligatoire ou si la
 * position ne peut pas se calculer. `noteExistante` : la note d'un élément repris (son texte libre est gardé).
 */
export function versElement(etat: EtatRafale, ref: string, longueurMurMm: number | null, noteExistante?: string | null): ElementSaisie | null {
  if (!etapesRafale(etat.sorte, etat.depuis).filter((x) => !x.facultative).every((x) => etat.valeurs[x.champ] !== undefined)) return null;
  const b = bornesRafale(etat, longueurMurMm);
  if (!b) return null;
  const v = etat.valeurs;
  const avecAllege = etat.sorte === "FENETRE" || etat.sorte === "PASSE_PLAT";
  return {
    ref,
    type: TYPE_DE[etat.sorte],
    nom: NOM_DE[etat.sorte],
    murRef: etat.murRef,
    position: { mm: Math.max(0, Math.round(b.debutMm)), etat: "CONFIRMEE" },
    coin: null,
    relation: null,
    referenceRef: null,
    largeur: ok(v.largeur),
    profondeur: NON_MESUREE,
    hauteur: ok(v.hauteur),
    hauteurSol: avecAllege ? ok(v.allege) : NON_MESUREE,
    note: ecrireMarques(noteExistante, {
      sorte: etat.sorte === "PORTE" || etat.sorte === "FENETRE" ? null : etat.sorte,
      sens: etat.sens && etat.sens !== "AUCUN" ? etat.sens : null,
      cadrage: v.cadrage ?? null,
    }),
  };
}

/** Sorte d'une ouverture déjà dans la fiche (marque, sinon nom, sinon type). null = pas une ouverture. */
export function sorteDeElement(e: Pick<ElementSaisie, "type" | "nom" | "note">): SorteOuverture | null {
  const m = lireMarques(e.note).sorte as SorteOuverture | undefined;
  if (m && SORTES_OUVERTURE.includes(m)) return m;
  const nom = (e.nom ?? "").toLowerCase();
  if (e.type === "PORTE") return /patio/.test(nom) ? "PORTE_PATIO" : "PORTE";
  if (e.type === "FENETRE") return "FENETRE";
  if (e.type === "OUVERTURE") return /passe/.test(nom) ? "PASSE_PLAT" : "ARCHE";
  return null;
}

/** Sens d'ouverture et cadrage d'un élément (lus dans sa marque). */
export function detailsOuverture(e: Pick<ElementSaisie, "note">): { sens: SensOuverture | null; cadrageMm: number | null } {
  const m = lireMarques(e.note);
  const sens = m.sens && m.sens in LIBELLE_SENS ? (m.sens as SensOuverture) : null;
  const c = m.cadrage !== undefined ? Number(m.cadrage) : NaN;
  return { sens, cadrageMm: Number.isInteger(c) && c >= 0 ? c : null };
}

/** Reprend un élément existant dans une rafale (pour le corriger), mesures confirmées seulement. */
export function rafaleDepuisElement(e: ElementSaisie): EtatRafale | null {
  const sorte = sorteDeElement(e);
  if (!sorte || !e.murRef) return null;
  const { sens, cadrageMm } = detailsOuverture(e);
  const conf = (m: Mesure) => (m.mm !== null && m.etat === "CONFIRMEE" ? m.mm : undefined);
  const valeurs: EtatRafale["valeurs"] = {};
  const set = (c: ChampRafale, x: number | undefined | null) => { if (x !== undefined && x !== null) valeurs[c] = x; };
  set("distance", conf(e.position));
  set("largeur", conf(e.largeur));
  set("hauteur", conf(e.hauteur));
  if (sorte === "FENETRE" || sorte === "PASSE_PLAT") set("allege", conf(e.hauteurSol));
  if (sorte !== "PASSE_PLAT") set("cadrage", cadrageMm);
  const base: EtatRafale = { ...demarrerRafale(e.murRef, sorte, "gauche"), valeurs, sens: sens ?? (sensPossibles(sorte).length ? null : "AUCUN") };
  return { ...base, etape: prochaine(base, -1) };
}

/** Ouvertures déjà posées sur un mur, pour la vérification de chevauchement (sans `saufRef`). */
export function autresOuvertures(elements: readonly ElementSaisie[], murRef: string, saufRef?: string | null): AutreOuverture[] {
  return elements
    .filter((e) => e.murRef === murRef && e.ref !== saufRef && (e.type === "PORTE" || e.type === "FENETRE" || e.type === "OUVERTURE") && e.position.mm !== null && e.largeur.mm !== null)
    .map((e) => ({ ref: e.ref, libelle: e.nom?.trim() || LIBELLE_SORTE[sorteDeElement(e) ?? "PORTE"], debutMm: e.position.mm!, finMm: e.position.mm! + e.largeur.mm! }));
}
