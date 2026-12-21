/**
 * Géométrie du plan 2D d'une fiche de mesures — PURE (aucune dépendance).
 *
 * Repère : millimètres, origine = début du premier mur, x vers l'est, y vers le
 * SUD (comme l'écran). Murs parcourus en sens horaire, intérieur à DROITE du
 * sens de parcours : normale intérieure = (−dy, dx).
 *
 * Les valeurs manquantes ne sont JAMAIS inventées dans la fiche : pour DESSINER
 * seulement, une longueur de mur inconnue reçoit une longueur schématique (qui
 * referme le contour si possible) et une taille d'élément inconnue reçoit la
 * taille type du catalogue. Le plan marque ces valeurs comme telles.
 */

import { calculerForme, estEnBiais, estFormeLibre } from "./forme";
import type { ResultatMoteur } from "./moteur";
import { CATALOGUE_ELEMENTS, ELEMENTS_DE_MUR, type DirectionMur, type ElementSaisie, type EtatMesure, type FicheSaisie, type GenreMur, type StatutMur, type TypeElementPiece } from "./types";

export type EtatDessin = EtatMesure | "SCHEMATIQUE";

export type Point = [number, number];

export interface MurCalcule {
  ref: string;
  index: number;
  nom: string;
  direction: DirectionMur;
  debut: Point;
  fin: Point;
  /** Longueur dessinée (réelle si connue, sinon schématique). */
  longueurMm: number;
  etat: EtatDessin;
  /** Vecteur unitaire du sens de parcours et normale vers l'intérieur. */
  sens: Point;
  normale: Point;
  /** Sorte de mur et statut (absents = plein, existant) ; hauteur propre si elle diffère du plafond. */
  genre?: GenreMur;
  statut?: StatutMur;
  hauteurMm?: number | null;
  /** Mur courbe : flèche (mm), positive = bombé vers l'extérieur. */
  flecheMm?: number;
}

export interface ElementCalcule {
  ref: string;
  type: TypeElementPiece;
  libelle: string;
  court: string;
  murRef: string | null;
  deMur: boolean;
  /** Au-dessus du comptoir (armoire haute, hotte) : dessiné en pointillé. */
  enHauteur: boolean;
  /** Position/largeur DESSINÉES le long du mur (mm). */
  positionMm: number;
  largeurMm: number;
  profondeurMm: number;
  /** État pour l'affichage : mesure (CONFIRMEE/ESTIMEE), déduite (ESTIMEE) ou inconnue (SCHEMATIQUE). */
  etatPosition: EtatDessin;
  etatLargeur: EtatDessin;
  etatProfondeur: EtatDessin;
  /** Rectangle dans le plan : 4 coins. */
  coins: [Point, Point, Point, Point];
}

export interface PlanCalcule {
  murs: MurCalcule[];
  elements: ElementCalcule[];
  /** Éléments sans mur ni position libre : listés à côté du plan. */
  nonPlaces: ElementSaisie[];
  bornes: { minX: number; minY: number; maxX: number; maxY: number };
  /** Écart de fermeture du contour dessiné (0,0 = fermé). */
  ecart: Point;
  /** Pièce calculée par le moteur (mur en biais, angle relevé ou diagonale) ; absent pour une pièce d'équerre simple. */
  moteur?: ResultatMoteur;
}

const VECTEUR: Record<DirectionMur, Point> = { E: [1, 0], S: [0, 1], O: [-1, 0], N: [0, -1] };
const RANG_ETAT: Record<EtatDessin, number> = { CONFIRMEE: 0, ESTIMEE: 1, NON_MESUREE: 2, SCHEMATIQUE: 2 };
const LONGUEUR_MIN_SCHEMA = 1000;
const EN_HAUTEUR: ReadonlySet<TypeElementPiece> = new Set(["ARMOIRE_HAUTE", "HOTTE"]);
const LONGUEUR_DEFAUT_SCHEMA = 2000;

const ajoute = (p: Point, v: Point, k: number): Point => [p[0] + v[0] * k, p[1] + v[1] * k];

function largeurDessin(e: ElementSaisie): { mm: number; etat: EtatDessin } {
  return e.largeur.mm !== null
    ? { mm: e.largeur.mm, etat: e.largeur.etat }
    : { mm: CATALOGUE_ELEMENTS[e.type].largeurType, etat: "SCHEMATIQUE" };
}

function etatProfondeur(e: ElementSaisie): EtatDessin {
  if (ELEMENTS_DE_MUR.has(e.type) && e.type !== "RADIATEUR") return "CONFIRMEE"; // sans profondeur
  return e.profondeur.mm !== null ? e.profondeur.etat : "SCHEMATIQUE";
}

function profondeurDessin(e: ElementSaisie): number {
  if (ELEMENTS_DE_MUR.has(e.type) && e.type !== "RADIATEUR") return 0;
  return e.profondeur.mm ?? CATALOGUE_ELEMENTS[e.type].profondeurType;
}

/**
 * Longueurs de murs à dessiner. Connues → telles quelles. Inconnues → au moins
 * ce que demandent leurs éléments, puis ajustées pour refermer chaque axe
 * (ΣE = ΣO, ΣS = ΣN) quand c'est possible.
 */
function longueursDessin(fiche: FicheSaisie): { mm: number; etat: EtatDessin }[] {
  const res = fiche.murs.map((m) => {
    if (m.longueur.mm !== null) return { mm: m.longueur.mm, etat: m.longueur.etat as EtatDessin, min: m.longueur.mm, fixe: true };
    const surCeMur = fiche.elements.filter((e) => e.murRef === m.ref);
    // Au sol, les meubles se suivent (leurs largeurs s'additionnent) ; une fenêtre ou une
    // armoire haute se superpose à eux (on prend la plus large).
    const auSol = surCeMur.filter((e) => !ELEMENTS_DE_MUR.has(e.type) && !EN_HAUTEUR.has(e.type));
    const besoin = Math.max(
      LONGUEUR_MIN_SCHEMA,
      auSol.reduce((s, e) => s + largeurDessin(e).mm, 0),
      ...surCeMur.map((e) => largeurDessin(e).mm),
      ...surCeMur.map((e) => (e.position.mm ?? 0) + largeurDessin(e).mm),
    );
    // Bain seul au sol sur un mur non mesuré : bain d'alcôve (mur à mur), le cas le plus
    // courant. Hypothèse de DESSIN seulement — la fiche garde « non mesurée ».
    const bainAlcove = auSol.length === 1 && auSol[0].type === "BAIN" && auSol[0].largeur.mm !== null;
    const mm = bainAlcove ? auSol[0].largeur.mm! : Math.max(besoin, LONGUEUR_DEFAUT_SCHEMA);
    return { mm, etat: "SCHEMATIQUE" as EtatDessin, min: besoin, fixe: bainAlcove };
  });

  for (const [plus, moins] of [["E", "O"], ["S", "N"]] as const) {
    // Un mur en biais n'appartient à aucun axe : il ne sert pas à refermer le schéma.
    const idxPlus = fiche.murs.map((m, i) => (m.direction === plus && !estEnBiais(m) ? i : -1)).filter((i) => i >= 0);
    const idxMoins = fiche.murs.map((m, i) => (m.direction === moins && !estEnBiais(m) ? i : -1)).filter((i) => i >= 0);
    const somme = (idx: number[]) => idx.reduce((s, i) => s + res[i].mm, 0);
    let delta = somme(idxPlus) - somme(idxMoins); // > 0 : le côté « moins » est trop court
    // Ajustables : murs non mesurés qui ne portent pas d'hypothèse (ex. bain d'alcôve).
    const inconnus = (idx: number[]) => idx.filter((i) => res[i].etat === "SCHEMATIQUE" && !res[i].fixe);
    // 1) Allonger les murs inconnus du côté trop court.
    const allonger = delta > 0 ? inconnus(idxMoins) : inconnus(idxPlus);
    if (delta !== 0 && allonger.length) {
      const part = Math.abs(delta) / allonger.length;
      allonger.forEach((i) => (res[i].mm += part));
      delta = 0;
    }
    // 2) Sinon raccourcir les murs inconnus de l'autre côté (sans passer sous leur minimum).
    if (delta !== 0) {
      const raccourcir = delta > 0 ? inconnus(idxPlus) : inconnus(idxMoins);
      for (const i of raccourcir) {
        const marge = res[i].mm - res[i].min;
        const pris = Math.min(marge, Math.abs(delta));
        res[i].mm -= pris;
        delta = delta > 0 ? delta - pris : delta + pris;
        if (delta === 0) break;
      }
    }
  }
  return res.map((r) => ({ mm: Math.round(r.mm), etat: r.etat }));
}

export function calculerPlan(fiche: FicheSaisie): PlanCalcule {
  const longueurs = longueursDessin(fiche);

  // ── Murs ──
  const murs: MurCalcule[] = [];
  let p: Point = [0, 0];
  // Mur en biais, angle relevé ou diagonale : les coins viennent du moteur (ajustés à toutes les mesures).
  const forme = estFormeLibre(fiche) ? calculerForme(fiche, (i) => longueurs[i].mm) : null;
  if (forme) {
    const { coins } = forme.moteur;
    fiche.murs.forEach((m, i) => {
      const debut = coins[i], fin = coins[(i + 1) % coins.length];
      const L = Math.hypot(fin[0] - debut[0], fin[1] - debut[1]) || 1;
      const sens: Point = [(fin[0] - debut[0]) / L, (fin[1] - debut[1]) / L];
      murs.push({ ref: m.ref, index: i, nom: m.nom || `Mur ${i + 1}`, direction: m.direction, debut, fin, longueurMm: Math.round(L), etat: longueurs[i].etat, sens, normale: [-sens[1], sens[0]] });
    });
  }
  if (!forme) fiche.murs.forEach((m, i) => {
    const sens = VECTEUR[m.direction];
    const fin = ajoute(p, sens, longueurs[i].mm);
    murs.push({
      ref: m.ref,
      index: i,
      nom: m.nom || `Mur ${i + 1}`,
      direction: m.direction,
      debut: p,
      fin,
      longueurMm: longueurs[i].mm,
      etat: longueurs[i].etat,
      sens,
      normale: [-sens[1], sens[0]],
    });
    p = fin;
  });
  // Pièce passée par le moteur : le contour ajusté est fermé ; ses écarts sont dans `moteur.ecarts`.
  murs.forEach((mc, i) => {
    const m = fiche.murs[i];
    if (m.genre && m.genre !== "PLEIN") mc.genre = m.genre;
    if (m.statut && m.statut !== "EXISTANT") mc.statut = m.statut;
    if (m.hauteur?.mm != null) mc.hauteurMm = m.hauteur.mm;
    if (m.flecheMm) mc.flecheMm = m.flecheMm;
  });
  const ecart: Point = forme ? [0, 0] : murs.length ? [murs[murs.length - 1].fin[0], murs[murs.length - 1].fin[1]] : [0, 0];

  // ── Éléments posés sur un mur : résolution des positions (relatif en profondeur) ──
  const parRef = new Map(fiche.elements.map((e) => [e.ref, e]));
  const resolus = new Map<string, { pos: number; etat: EtatDessin } | null>();
  const enCours = new Set<string>();

  function positionDe(e: ElementSaisie): { pos: number; etat: EtatDessin } | null {
    if (resolus.has(e.ref)) return resolus.get(e.ref)!;
    if (enCours.has(e.ref)) return null; // cycle (refusé à la saisie) : on ne boucle pas
    enCours.add(e.ref);
    const mur = murs.find((m) => m.ref === e.murRef);
    const w = largeurDessin(e).mm;
    let r: { pos: number; etat: EtatDessin } | null = null;
    if (mur && e.position.mm !== null) r = { pos: e.position.mm, etat: e.position.etat };
    else if (mur && e.coin) {
      // Coin de début : position exacte (0). Coin de fin : longueur du mur − largeur → hérite de leurs états.
      const lw = largeurDessin(e).etat;
      const etat: EtatDessin = e.coin === "DEBUT" ? "CONFIRMEE" : RANG_ETAT[mur.etat] >= RANG_ETAT[lw] ? mur.etat : lw;
      r = { pos: e.coin === "DEBUT" ? 0 : mur.longueurMm - w, etat };
    }
    else if (mur && e.relation && e.referenceRef) {
      const ref = parRef.get(e.referenceRef);
      const pr = ref ? positionDe(ref) : null;
      if (ref && pr) {
        const wr = largeurDessin(ref).mm;
        const pos = e.relation === "CENTRE_SUR" ? pr.pos + wr / 2 - w / 2 : e.relation === "A_GAUCHE_DE" ? pr.pos - w : pr.pos + wr;
        r = { pos, etat: pr.etat === "SCHEMATIQUE" ? "SCHEMATIQUE" : "ESTIMEE" };
      }
    }
    enCours.delete(e.ref);
    resolus.set(e.ref, r);
    return r;
  }

  const elements: ElementCalcule[] = [];
  const nonPlaces: ElementSaisie[] = [];
  const sansPosition = new Map<string, ElementSaisie[]>(); // par mur

  for (const e of fiche.elements) {
    const libre = e.x?.mm != null && e.y?.mm != null && !e.murRef;
    if (libre) continue;
    if (!e.murRef || !murs.some((m) => m.ref === e.murRef)) { nonPlaces.push(e); continue; }
    if (!positionDe(e)) {
      const l = sansPosition.get(e.murRef) ?? [];
      l.push(e);
      sansPosition.set(e.murRef, l);
    }
  }

  // Position inconnue : répartis schématiquement le long du mur, en évitant les coins
  // occupés par les meubles des murs voisins (ex. le bain au fond d'une salle de bain).
  const profondeurAuSol = (murRef: string | undefined) =>
    Math.max(0, ...fiche.elements
      .filter((e) => e.murRef === murRef && !ELEMENTS_DE_MUR.has(e.type) && !EN_HAUTEUR.has(e.type))
      .map((e) => profondeurDessin(e)));
  for (const [murRef, liste] of sansPosition) {
    const mur = murs.find((m) => m.ref === murRef)!;
    const auMur = liste.filter((e) => ELEMENTS_DE_MUR.has(e.type) || EN_HAUTEUR.has(e.type));
    const auSol = liste.filter((e) => !auMur.includes(e));
    const n = murs.length;
    let debut = profondeurAuSol(murs[(mur.index - 1 + n) % n]?.ref);
    let fin = mur.longueurMm - profondeurAuSol(murs[(mur.index + 1) % n]?.ref);
    const total = auSol.reduce((s, e) => s + largeurDessin(e).mm, 0);
    if (fin - debut < total) { debut = 0; fin = mur.longueurMm; }
    // Meubles au sol : côte à côte, centrés dans l'espace libre.
    let curseur = debut + Math.max(0, (fin - debut - total) / 2);
    for (const e of auSol) {
      resolus.set(e.ref, { pos: curseur, etat: "SCHEMATIQUE" });
      curseur += largeurDessin(e).mm;
    }
    // Fenêtres, portes, armoires hautes : réparties sur le mur.
    auMur.forEach((e, k) => {
      const w = largeurDessin(e).mm;
      resolus.set(e.ref, { pos: Math.max(0, (mur.longueurMm * (k + 1)) / (auMur.length + 1) - w / 2), etat: "SCHEMATIQUE" });
    });
  }

  for (const e of fiche.elements) {
    const info = CATALOGUE_ELEMENTS[e.type];
    const larg = largeurDessin(e);
    const prof = profondeurDessin(e);
    const enHauteur = EN_HAUTEUR.has(e.type);
    const libre = e.x?.mm != null && e.y?.mm != null && !e.murRef;
    if (libre) {
      const tourne = e.rotation === 90 || e.rotation === 270;
      const [lx, ly] = tourne ? [prof, larg.mm] : [larg.mm, prof];
      const x = e.x!.mm!, y = e.y!.mm!;
      elements.push({
        ref: e.ref, type: e.type, libelle: e.nom || info.libelle, court: info.court, murRef: null, deMur: false, enHauteur,
        positionMm: 0, largeurMm: larg.mm, profondeurMm: prof,
        etatPosition: e.x!.etat === "ESTIMEE" || e.y!.etat === "ESTIMEE" ? "ESTIMEE" : "CONFIRMEE",
        etatLargeur: larg.etat,
        etatProfondeur: etatProfondeur(e),
        coins: [[x, y], [x + lx, y], [x + lx, y + ly], [x, y + ly]],
      });
      continue;
    }
    const mur = murs.find((m) => m.ref === e.murRef);
    const pos = resolus.get(e.ref);
    if (!mur || !pos) continue;
    const a = ajoute(mur.debut, mur.sens, pos.pos);
    const b = ajoute(mur.debut, mur.sens, pos.pos + larg.mm);
    const c = ajoute(b, mur.normale, prof);
    const d = ajoute(a, mur.normale, prof);
    elements.push({
      ref: e.ref, type: e.type, libelle: e.nom || info.libelle, court: info.court, murRef: mur.ref,
      deMur: ELEMENTS_DE_MUR.has(e.type) && e.type !== "RADIATEUR", enHauteur,
      positionMm: pos.pos, largeurMm: larg.mm, profondeurMm: prof,
      etatPosition: pos.etat, etatLargeur: larg.etat,
        etatProfondeur: etatProfondeur(e),
      coins: [a, b, c, d],
    });
  }

  const xs = murs.flatMap((m) => [m.debut[0], m.fin[0]]).concat(elements.flatMap((e) => e.coins.map((c) => c[0])));
  const ys = murs.flatMap((m) => [m.debut[1], m.fin[1]]).concat(elements.flatMap((e) => e.coins.map((c) => c[1])));
  const bornes = xs.length
    ? { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
    : { minX: 0, minY: 0, maxX: 1000, maxY: 1000 };

  return { murs, elements, nonPlaces, bornes, ecart, ...(forme ? { moteur: forme.moteur } : {}) };
}
