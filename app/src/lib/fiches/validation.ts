/**
 * Validation d'une fiche de mesures — PURE, partagée client/serveur.
 * L'éditeur l'exécute à chaque frappe (erreurs visibles pendant la saisie) et
 * le serveur la refait avant d'enregistrer (on ne fait jamais confiance au client).
 */

import { verifierEscalier } from "./escalier";
import { calculerForme, capDuMur, estEnBiais, estFormeLibre, segmentsSeCroisent } from "./forme";
import { TOLERANCE_ECART_MM, type RefMesure } from "./moteur";
import { z } from "zod";
import {
  ELEMENTS_DE_MUR,
  ELEMENTS_LIBRES,
  CATALOGUE_ELEMENTS,
  TYPES_PIECE,
  type TypePiece,
  type FicheSaisie,
  type Mesure,
  type DirectionMur,
} from "./types";

const MM_MAX = 100_000; // 100 m : au-delà, c'est une faute de frappe

const mesure = z.object({
  mm: z.number().int().min(0).max(MM_MAX).nullable(),
  etat: z.enum(["CONFIRMEE", "ESTIMEE", "NON_MESUREE"]),
});
const mesureOpt = mesure.optional();

/** Forme attendue (le serveur reçoit du JSON du navigateur). */
export const ficheSaisieSchema = z.object({
  type: z.enum(TYPES_PIECE as [TypePiece, ...TypePiece[]]),
  nom: z.string().trim().min(1).max(120),
  hauteurPlafond: mesure,
  notes: z.string().max(4000).nullable().optional(),
  murs: z.array(z.object({
    ref: z.string().min(1).max(40),
    direction: z.enum(["E", "S", "O", "N"]),
    longueur: mesure,
    nom: z.string().max(120).nullable().optional(),
    note: z.string().max(1000).nullable().optional(),
    cap: z.number().min(0).max(360).nullable().optional(),
    capFixe: z.boolean().optional(),
    genre: z.enum(["PLEIN", "DEMI", "OUVERT", "VITRE", "NAIN"]).optional(),
    statut: z.enum(["EXISTANT", "A_DEMOLIR", "A_CONSTRUIRE"]).optional(),
    hauteur: mesureOpt,
    epaisseur: mesureOpt,
    nature: z.enum(["CLOISON", "PORTEUR", "EXTERIEUR", "MITOYEN", "FONDATION"]).nullable().optional(),
    aplombMm: z.number().int().min(0).max(1000).nullable().optional(),
    flecheMm: z.number().int().min(-20000).max(20000).nullable().optional(),
    rampantMm: z.number().int().min(1).max(20000).nullable().optional(),
  })).max(40),
  controles: z.array(z.object({
    ref: z.string().min(1).max(40),
    deMurRef: z.string().min(1).max(40),
    aMurRef: z.string().min(1).max(40),
    longueur: mesure,
    note: z.string().max(1000).nullable().optional(),
  })).max(60).optional(),
  plafond: z.object({ forme: z.enum(["PLAT", "PENTE", "CATHEDRALE"]), bas: mesure }).optional(),
  plancherEcartMm: z.number().int().min(0).max(1000).nullable().optional(),
  elements: z.array(z.object({
    ref: z.string().min(1).max(40),
    type: z.enum(Object.keys(CATALOGUE_ELEMENTS) as [keyof typeof CATALOGUE_ELEMENTS, ...(keyof typeof CATALOGUE_ELEMENTS)[]]),
    nom: z.string().max(120).nullable().optional(),
    murRef: z.string().max(40).nullable(),
    position: mesure,
    coin: z.enum(["DEBUT", "FIN"]).nullable().optional(),
    relation: z.enum(["CENTRE_SUR", "A_GAUCHE_DE", "A_DROITE_DE"]).nullable().optional(),
    referenceRef: z.string().max(40).nullable().optional(),
    x: mesureOpt,
    y: mesureOpt,
    rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).nullable().optional(),
    largeur: mesure,
    profondeur: mesure,
    hauteur: mesure,
    hauteurSol: mesure,
    nbMarches: z.number().int().min(1).max(40).nullable().optional(),
    echappee: mesureOpt,
    note: z.string().max(1000).nullable().optional(),
  })).max(200),
});

export interface Probleme {
  /** Où regarder : "piece", "mur:m3", "element:e2". */
  cible: string;
  message: string;
}

export interface ResultatValidation {
  erreurs: Probleme[];
  avertissements: Probleme[];
}

const VECTEUR: Record<DirectionMur, [number, number]> = { E: [1, 0], S: [0, 1], O: [-1, 0], N: [0, -1] };
const perpendiculaires = (a: DirectionMur, b: DirectionMur) =>
  VECTEUR[a][0] * VECTEUR[b][0] + VECTEUR[a][1] * VECTEUR[b][1] === 0;

/** Écart (mm) au-delà duquel un contour entièrement mesuré qui ne se referme pas est une ERREUR. */
export const TOLERANCE_FERMETURE_MM = 20;

/**
 * Détecte les cycles de placement relatif (A à gauche de B, B à gauche de A…).
 * Retourne chaque cycle sous forme de liste de refs, sans doublons.
 */
export function cyclesDePlacement(fiche: Pick<FicheSaisie, "elements">): string[][] {
  const suivant = new Map<string, string>();
  for (const e of fiche.elements) if (e.relation && e.referenceRef) suivant.set(e.ref, e.referenceRef);
  const cycles: string[][] = [];
  const vus = new Set<string>();
  for (const depart of suivant.keys()) {
    if (vus.has(depart)) continue;
    const chemin: string[] = [];
    const indexDans = new Map<string, number>();
    let courant: string | undefined = depart;
    while (courant && !vus.has(courant) && !indexDans.has(courant)) {
      indexDans.set(courant, chemin.length);
      chemin.push(courant);
      courant = suivant.get(courant);
    }
    if (courant && indexDans.has(courant)) cycles.push(chemin.slice(indexDans.get(courant)!));
    chemin.forEach((r) => vus.add(r));
  }
  return cycles;
}

function verifierMesure(m: Mesure | undefined, cible: string, libelle: string, erreurs: Probleme[]) {
  if (!m) return;
  if (m.mm === null && m.etat !== "NON_MESUREE") erreurs.push({ cible, message: `${libelle} : valeur vide mais état « ${m.etat === "CONFIRMEE" ? "confirmée" : "estimée"} ». Une mesure sans valeur est « non mesurée ».` });
  if (m.mm !== null && m.etat === "NON_MESUREE") erreurs.push({ cible, message: `${libelle} : une valeur est saisie mais l'état est « non mesurée » — choisissez confirmée ou estimée.` });
}

/** Segments [a,b] et [c,d] axis-alignés se croisent-ils (hors extrémités partagées) ? */
function croisement(a: number[], b: number[], c: number[], d: number[]): boolean {
  const horiz1 = a[1] === b[1];
  const horiz2 = c[1] === d[1];
  if (horiz1 === horiz2) {
    // Colinéaires : chevauchement sur la même ligne
    if (horiz1 && a[1] === c[1]) {
      const [x1, x2] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
      const [x3, x4] = [Math.min(c[0], d[0]), Math.max(c[0], d[0])];
      return Math.min(x2, x4) - Math.max(x1, x3) > 0;
    }
    if (!horiz1 && a[0] === c[0]) {
      const [y1, y2] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
      const [y3, y4] = [Math.min(c[1], d[1]), Math.max(c[1], d[1])];
      return Math.min(y2, y4) - Math.max(y1, y3) > 0;
    }
    return false;
  }
  const [h0, h1, v0, v1] = horiz1 ? [a, b, c, d] : [c, d, a, b];
  const y = h0[1], x = v0[0];
  const dansH = x > Math.min(h0[0], h1[0]) && x < Math.max(h0[0], h1[0]);
  const dansV = y > Math.min(v0[1], v1[1]) && y < Math.max(v0[1], v1[1]);
  return dansH && dansV;
}

export function validerFiche(fiche: FicheSaisie): ResultatValidation {
  const erreurs: Probleme[] = [];
  const avertissements: Probleme[] = [];
  const nomMur = (i: number) => fiche.murs[i]?.nom || `Mur ${i + 1}`;

  if (!fiche.nom.trim()) erreurs.push({ cible: "piece", message: "Donnez un nom à la pièce." });
  verifierMesure(fiche.hauteurPlafond, "piece", "Hauteur de plafond", erreurs);
  if (fiche.plafond && fiche.plafond.forme !== "PLAT") {
    verifierMesure(fiche.plafond.bas, "piece", "Hauteur basse du plafond", erreurs);
    if (fiche.plafond.bas.mm !== null && fiche.hauteurPlafond.mm !== null && fiche.plafond.bas.mm > fiche.hauteurPlafond.mm) erreurs.push({ cible: "piece", message: "Plafond en pente : la hauteur basse dépasse la hauteur haute." });
  }

  // ── Références uniques ──
  const refsMurs = new Set<string>();
  fiche.murs.forEach((m) => {
    if (refsMurs.has(m.ref)) erreurs.push({ cible: `mur:${m.ref}`, message: `Référence de mur en double : ${m.ref}.` });
    refsMurs.add(m.ref);
  });
  const elements = new Map(fiche.elements.map((e) => [e.ref, e]));
  if (elements.size !== fiche.elements.length) erreurs.push({ cible: "piece", message: "Références d'éléments en double." });

  // ── Murs : boucle fermée ; angles à 90° sauf pour un mur en biais ──
  const n = fiche.murs.length;
  const libre = estFormeLibre(fiche);
  const avecBiais = fiche.murs.some((m) => estEnBiais(m));
  if (avecBiais ? n < 3 : n < 4) erreurs.push({ cible: "piece", message: avecBiais ? "Une pièce fermée a au moins 3 murs." : "Une pièce fermée à angles droits a au moins 4 murs." });
  else if (!avecBiais && n % 2 !== 0) erreurs.push({ cible: "piece", message: "Une pièce à angles droits a un nombre PAIR de murs." });
  fiche.murs.forEach((m, i) => {
    verifierMesure(m.longueur, `mur:${m.ref}`, `${nomMur(i)} — longueur`, erreurs);
    verifierMesure(m.hauteur, `mur:${m.ref}`, `${nomMur(i)} — hauteur`, erreurs);
    verifierMesure(m.epaisseur, `mur:${m.ref}`, `${nomMur(i)} — épaisseur`, erreurs);
    if (m.flecheMm && m.longueur.mm !== null && Math.abs(m.flecheMm) > m.longueur.mm / 2) erreurs.push({ cible: `mur:${m.ref}`, message: `${nomMur(i)} : la flèche d'un mur courbe ne peut pas dépasser la moitié de sa corde.` });
    if (m.genre === "NAIN") {
      const hPlafond = fiche.hauteurPlafond.mm;
      if (m.hauteur?.mm == null) avertissements.push({ cible: `mur:${m.ref}`, message: `${nomMur(i)} est un mur nain : sa hauteur n'est pas mesurée (4 pi supposés).` });
      else if (hPlafond !== null && m.hauteur.mm >= hPlafond) avertissements.push({ cible: `mur:${m.ref}`, message: `${nomMur(i)} : un mur nain est plus bas que le plafond.` });
      if (!m.rampantMm) avertissements.push({ cible: `mur:${m.ref}`, message: `${nomMur(i)} : rampant non mesuré (la longueur de la pente au-dessus du mur nain).` });
      else if (m.hauteur?.mm != null && hPlafond !== null && hPlafond > m.hauteur.mm && m.rampantMm <= hPlafond - m.hauteur.mm)
        avertissements.push({ cible: `mur:${m.ref}`, message: `${nomMur(i)} : le rampant est plus court que la montée entre le mur nain et le plafond — une des trois mesures est fausse.` });
    }
    if (m.genre === "OUVERT" && fiche.elements.some((e) => e.murRef === m.ref)) avertissements.push({ cible: `mur:${m.ref}`, message: `${nomMur(i)} est une limite ouverte (pas de mur), mais des éléments y sont posés.` });
    if (m.statut === "A_DEMOLIR" && m.nature === "PORTEUR") avertissements.push({ cible: `mur:${m.ref}`, message: `${nomMur(i)} est PORTEUR et à démolir : poutre et ingénieur à prévoir.` });
    if (m.longueur.mm === 0) erreurs.push({ cible: `mur:${m.ref}`, message: `${nomMur(i)} : longueur nulle.` });
    if (n >= 2) {
      const suivant = fiche.murs[(i + 1) % n];
      // Un mur en biais se raccorde à n'importe quel angle ; seul le demi-tour reste impossible.
      const biais = estEnBiais(m) || estEnBiais(suivant);
      if (biais && Math.abs(((capDuMur(suivant) - capDuMur(m) + 540) % 360) - 180) > 179) {
        erreurs.push({ cible: `mur:${suivant.ref}`, message: `${nomMur((i + 1) % n)} fait demi-tour sur ${nomMur(i)} : impossible.` });
      } else if (!biais && !perpendiculaires(m.direction, suivant.direction)) {
        erreurs.push({
          cible: `mur:${suivant.ref}`,
          message: `${nomMur((i + 1) % n)} doit tourner à 90° par rapport à ${nomMur(i)} (pas de mur dans le prolongement ni de demi-tour).`,
        });
      }
    }
  });

  // ── Diagonales (mesures de contrôle) ──
  const refsControles = new Set<string>();
  (fiche.controles ?? []).forEach((c, k) => {
    const nomC = `Diagonale ${k + 1}`;
    if (refsControles.has(c.ref)) erreurs.push({ cible: "piece", message: `Référence de diagonale en double : ${c.ref}.` });
    refsControles.add(c.ref);
    verifierMesure(c.longueur, "piece", nomC, erreurs);
    const a = fiche.murs.findIndex((m) => m.ref === c.deMurRef), b = fiche.murs.findIndex((m) => m.ref === c.aMurRef);
    if (a < 0 || b < 0) erreurs.push({ cible: "piece", message: `${nomC} : coin inconnu.` });
    else if (a === b) erreurs.push({ cible: "piece", message: `${nomC} : les deux bouts sont le même coin.` });
    else if (Math.abs(a - b) === 1 || Math.abs(a - b) === n - 1) avertissements.push({ cible: "piece", message: `${nomC} relie deux coins voisins : c'est la longueur d'un mur, pas une diagonale.` });
  });

  const longueursConnues = fiche.murs.every((m) => m.longueur.mm !== null);
  if (libre && n >= 3) {
    // Mur en biais, angle relevé ou diagonale : c'est le moteur qui juge la concordance des mesures.
    const forme = calculerForme(fiche);
    if (forme) {
      const { moteur } = forme;
      const nomRef = (r: RefMesure) => (r.genre === "mur" ? nomMur(r.index) : `Diagonale ${r.index + 1}`);
      const cibleRef = (r: RefMesure) => (r.genre === "mur" ? `mur:${fiche.murs[r.index].ref}` : "piece");
      if (moteur.suspecte) {
        avertissements.push({ cible: cibleRef(moteur.suspecte.ref), message: `${nomRef(moteur.suspecte.ref)} ne concorde pas avec les autres mesures : ${Math.abs(moteur.suspecte.ecartMm)} mm de ${moteur.suspecte.ecartMm > 0 ? "trop" : "moins"}. À reprendre.` });
      } else if (longueursConnues && moteur.pireEcart > TOLERANCE_ECART_MM) {
        const pire = moteur.ecarts.reduce((a, b) => (Math.abs(b.mm) > Math.abs(a.mm) ? b : a));
        avertissements.push({ cible: "piece", message: `Les mesures ne concordent pas tout à fait : jusqu'à ${Math.round(moteur.pireEcart)} mm d'écart (${nomRef(pire.ref)}). ${moteur.prochaine ? "Une diagonale de plus dira laquelle reprendre." : "Reprenez les mesures."}` });
      }
      const pts = moteur.coins;
      for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        if (segmentsSeCroisent(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) erreurs.push({ cible: `mur:${fiche.murs[j].ref}`, message: `${nomMur(i)} et ${nomMur(j)} se croisent : la forme est impossible.` });
      }
    }
  } else if (n >= 4 && longueursConnues) {
    const somme = (d: DirectionMur) => fiche.murs.filter((m) => m.direction === d).reduce((s, m) => s + (m.longueur.mm ?? 0), 0);
    const ecartEO = Math.abs(somme("E") - somme("O"));
    const ecartNS = Math.abs(somme("N") - somme("S"));
    for (const [ecart, axe] of [[ecartEO, "est-ouest"], [ecartNS, "nord-sud"]] as const) {
      if (ecart > TOLERANCE_FERMETURE_MM) {
        erreurs.push({ cible: "piece", message: `Le contour ne se referme pas sur l'axe ${axe} : écart de ${ecart} mm. Vérifiez les longueurs et les directions des murs.` });
      } else if (ecart > 0) {
        avertissements.push({ cible: "piece", message: `Petit écart de fermeture sur l'axe ${axe} : ${ecart} mm (tolérance ${TOLERANCE_FERMETURE_MM} mm).` });
      }
    }
    // Murs qui se croisent (forme impossible, ex. U mal mesuré)
    const pts: number[][] = [[0, 0]];
    fiche.murs.forEach((m) => {
      const [dx, dy] = VECTEUR[m.direction];
      const p = pts[pts.length - 1];
      pts.push([p[0] + dx * (m.longueur.mm ?? 0), p[1] + dy * (m.longueur.mm ?? 0)]);
    });
    for (let i = 0; i < n; i++) {
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue; // adjacents par la boucle
        if (croisement(pts[i], pts[i + 1], pts[j], pts[j + 1])) {
          erreurs.push({ cible: `mur:${fiche.murs[j].ref}`, message: `${nomMur(i)} et ${nomMur(j)} se croisent : la forme est impossible.` });
        }
      }
    }
  }
  const nonMesures = fiche.murs.filter((m) => m.longueur.mm === null).length;
  if (nonMesures > 0) avertissements.push({ cible: "piece", message: `${nonMesures} mur${nonMesures > 1 ? "s" : ""} non mesuré${nonMesures > 1 ? "s" : ""} : le plan est schématique (« ? »).` });

  // ── Éléments ──
  for (const e of fiche.elements) {
    const cible = `element:${e.ref}`;
    const nomE = e.nom || CATALOGUE_ELEMENTS[e.type].libelle;
    for (const [m, lib] of [[e.position, "position"], [e.largeur, "largeur"], [e.profondeur, "profondeur"], [e.hauteur, "hauteur"], [e.hauteurSol, "hauteur au sol"], [e.x, "x"], [e.y, "y"]] as const) {
      verifierMesure(m, cible, `${nomE} — ${lib}`, erreurs);
    }
    if (e.type === "ESCALIER") {
      if (e.echappee) verifierMesure(e.echappee, cible, `${nomE} — échappée`, erreurs);
      const v = verifierEscalier({ hauteurMm: e.hauteur.mm, courseMm: e.largeur.mm, largeurMm: e.profondeur.mm, echappeeMm: e.echappee?.mm ?? null, nbContremarches: e.nbMarches ?? null });
      for (const a of v.alertes) avertissements.push({ cible, message: `${nomE} : ${a}` });
    }
    const mur = e.murRef ? fiche.murs.find((m) => m.ref === e.murRef) : null;
    if (e.murRef && !mur) erreurs.push({ cible, message: `${nomE} : mur « ${e.murRef} » introuvable.` });

    const libre = e.x?.mm != null || e.y?.mm != null;
    const modes = [e.position.mm !== null, !!e.coin, !!e.relation, libre].filter(Boolean).length;
    if (modes > 1) erreurs.push({ cible, message: `${nomE} : choisissez UN seul placement (mesure, coin, relatif ou libre).` });
    if ((e.position.mm !== null || e.coin || e.relation) && !e.murRef) {
      erreurs.push({ cible, message: `${nomE} : ce placement exige un mur.` });
    }
    if (libre) {
      if (!ELEMENTS_LIBRES.has(e.type)) erreurs.push({ cible, message: `${nomE} : seuls l'îlot et la péninsule peuvent être placés librement.` });
      if (e.murRef) erreurs.push({ cible, message: `${nomE} : un élément libre n'est rattaché à aucun mur.` });
      if (e.x?.mm == null || e.y?.mm == null) erreurs.push({ cible, message: `${nomE} : donnez x ET y.` });
    }
    if (ELEMENTS_DE_MUR.has(e.type) && libre) erreurs.push({ cible, message: `${nomE} : un élément de mur ne peut pas être libre.` });

    if (e.relation) {
      const ref = e.referenceRef ? elements.get(e.referenceRef) : undefined;
      if (!ref) erreurs.push({ cible, message: `${nomE} : élément de référence manquant.` });
      else if (ref.ref === e.ref) erreurs.push({ cible, message: `${nomE} ne peut pas être placé par rapport à lui-même.` });
      else if (ref.murRef !== e.murRef) erreurs.push({ cible, message: `${nomE} : la référence doit être sur le même mur.` });
    }

    // Tient dans son mur ?
    const L = mur?.longueur.mm ?? null;
    if (L !== null && e.position.mm !== null && e.position.mm > L) {
      erreurs.push({ cible, message: `${nomE} : position (${e.position.mm} mm) au-delà de la longueur du mur (${L} mm).` });
    }
    if (L !== null && e.position.mm !== null && e.largeur.mm !== null && e.position.mm + e.largeur.mm > L) {
      erreurs.push({ cible, message: `${nomE} dépasse le mur : ${e.position.mm} + ${e.largeur.mm} = ${e.position.mm + e.largeur.mm} mm > ${L} mm.` });
    }
    if (L !== null && e.coin && e.largeur.mm !== null && e.largeur.mm > L) {
      erreurs.push({ cible, message: `${nomE} est plus large (${e.largeur.mm} mm) que son mur (${L} mm).` });
    }
    if (!e.murRef && !libre) avertissements.push({ cible, message: `${nomE} : non placé (mur à relever sur place).` });
  }

  // ── Placement relatif : pas de cycle (refusé à la SAISIE) ──
  for (const cycle of cyclesDePlacement(fiche)) {
    const noms = cycle.map((r) => {
      const e = elements.get(r);
      return e ? e.nom || CATALOGUE_ELEMENTS[e.type].libelle : r;
    });
    erreurs.push({
      cible: `element:${cycle[0]}`,
      message: `Placement circulaire : ${[...noms, noms[0]].join(" → ")}. Un élément doit dépendre d'un élément placé autrement.`,
    });
  }

  return { erreurs, avertissements };
}
