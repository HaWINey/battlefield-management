/**
 * « Remplir à partir de photos » — VALIDATION de la réponse du modèle et APPLICATION à la saisie.
 * Module PUR (aucun accès serveur) : la route s'en sert pour valider, l'écran de révision pour
 * revalider après une correction d'Jean, l'éditeur pour appliquer les éléments cochés.
 *
 * Règles (décisions de l'admin, 2026-10-09) :
 *   - rien de ce qui existe n'est touché : la proposition ne contient QUE des ajouts ;
 *   - murs proposés SEULEMENT si la fiche n'en a aucun. Fiche qui a des murs : une longueur lue
 *     sur le plan est PROPOSÉE pour un mur SANS AUCUNE MESURE (révisée par Jean, entre en
 *     estimée) ; un mur qui porte déjà une mesure (estimée ou confirmée) n'est JAMAIS touché — un
 *     désaccord devient une NOTE. AUCUN mur n'est jamais supprimé (décision de l'admin, 2026-10-09) ;
 *   - tout ce qui vient des photos est ESTIMÉ, quoi que le modèle écrive ;
 *   - rejet dur (avec la raison) : type inconnu, mur inexistant, largeur nulle ou négative,
 *     élément qui dépasse son mur ; chevauchement = AVERTISSEMENT (Jean tranche).
 */

import { calculerPlan } from "../geometrie";
import {
  CATALOGUE_ELEMENTS,
  libelleTypePiece,
  NON_MESUREE,
  type DirectionMur,
  type ElementSaisie,
  type FicheSaisie,
  type Mesure,
  type MurSaisie,
  type TypeElementPiece,
  type TypePiece,
} from "../types";
import { validerFiche, TOLERANCE_FERMETURE_MM } from "../validation";

export const MAX_ELEMENTS_PROPOSES = 60;
const MM_MAX = 100_000;

/** Élément proposé : une ElementSaisie NOUVELLE (ref neuve), plus de quoi l'expliquer à Jean. */
export interface ElementPropose extends ElementSaisie {
  /** Numéro du mur tel que le modèle l'a donné (1 = premier mur). */
  numeroMur: number | null;
  /** Ce que le modèle dit avoir vu (« photo 2 : … »). */
  indice: string | null;
}
export interface Rejet {
  /** Description lisible de ce que le modèle proposait. */
  quoi: string;
  raison: string;
}
export interface Avertissement {
  /** chevauchement = même hauteur (à trancher) ; superposition = l'un au-dessus de l'autre (souvent normal). */
  niveau: "chevauchement" | "superposition";
  refs: string[];
  message: string;
}
/** Longueur lue sur le plan pour un mur de la fiche qui n'avait AUCUNE mesure. */
export interface LongueurProposee {
  murRef: string;
  numero: number;
  longueur: Mesure;
}
export interface Proposition {
  /** Murs proposés — UNIQUEMENT si la fiche n'avait aucun mur. */
  murs: MurSaisie[];
  /** Longueurs proposées pour des murs EXISTANTS sans mesure (jamais pour un mur mesuré). */
  longueursMurs: LongueurProposee[];
  elements: ElementPropose[];
  rejetes: Rejet[];
  avertissements: Avertissement[];
  notes: string[];
}

// ── Lecture prudente de ce que renvoie le modèle ─────────────────────────────

/** Nombre entier en mm, ou null. Accepte 610, "610", { mm: 610 }. Le reste → null. */
function lireMm(v: unknown): number | null {
  const x = v && typeof v === "object" && "mm" in (v as object) ? (v as { mm: unknown }).mm : v;
  const n = typeof x === "string" && x.trim() !== "" ? Number(x) : x;
  return typeof n === "number" && Number.isFinite(n) ? Math.round(n) : null;
}
const texte = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
/** Toute mesure venue d'une photo : ESTIMÉE, quoi que dise le modèle ; absente → non mesurée. */
export const estimee = (mm: number | null): Mesure => (mm === null ? NON_MESUREE : { mm, etat: "ESTIMEE" });
const positifOuNul = (mm: number | null) => (mm !== null && mm > 0 && mm <= MM_MAX ? mm : null);
const fmt = (mm: number) => new Intl.NumberFormat("fr-CA").format(mm);

export function typePermis(type: string, piece: TypePiece): type is TypeElementPiece {
  const info = (CATALOGUE_ELEMENTS as Record<string, (typeof CATALOGUE_ELEMENTS)[TypeElementPiece] | undefined>)[type];
  return !!info && (info.pieces === "toutes" || info.pieces.includes(piece));
}

// ── Vérification d'un élément (aussi utilisée par l'écran de révision après correction) ──

/** Raison de rejet dur, ou null. `murs` = murs de la fiche (ou proposés si elle n'en avait aucun). */
export function raisonDeRejet(e: Pick<ElementSaisie, "type" | "murRef" | "position" | "largeur">, murs: MurSaisie[], piece: TypePiece): string | null {
  if (!typePermis(e.type, piece)) {
    return (CATALOGUE_ELEMENTS as Record<string, unknown>)[e.type]
      ? `Type « ${CATALOGUE_ELEMENTS[e.type as TypeElementPiece].libelle} » non prévu pour ${piece === "CUISINE" ? "une cuisine" : piece === "SALLE_DE_BAIN" ? "une salle de bain" : `ce type de pièce (${libelleTypePiece(piece)})`}.`
      : `Type inconnu : « ${String(e.type).slice(0, 40)} ».`;
  }
  if (e.largeur.mm !== null && e.largeur.mm <= 0) return `Largeur nulle ou négative (${fmt(e.largeur.mm)} mm).`;
  if (e.murRef === null) return null;
  const i = murs.findIndex((m) => m.ref === e.murRef);
  if (i < 0) return "Mur inexistant.";
  const L = murs[i].longueur.mm;
  const p = e.position.mm;
  if (p !== null && p < 0) return `Dépasse le mur ${i + 1} : position négative (${fmt(p)} mm).`;
  if (L !== null && p !== null && p > L) return `Dépasse le mur ${i + 1} : position ${fmt(p)} mm > longueur ${fmt(L)} mm.`;
  if (L !== null && p !== null && e.largeur.mm !== null && p + e.largeur.mm > L) {
    return `Dépasse le mur ${i + 1} : ${fmt(p)} + ${fmt(e.largeur.mm)} = ${fmt(p + e.largeur.mm)} mm > ${fmt(L)} mm.`;
  }
  if (L !== null && p === null && e.largeur.mm !== null && e.largeur.mm > L) {
    return `Plus large (${fmt(e.largeur.mm)} mm) que le mur ${i + 1} (${fmt(L)} mm).`;
  }
  return null;
}

// ── Chevauchements : AVERTISSEMENTS, jamais des rejets ───────────────────────

type Couche = "bas" | "haut" | "plein" | "fenetre" | "point";
const COUCHE: Record<TypeElementPiece, Couche> = {
  ARMOIRE_BASSE: "bas", LAVE_VAISSELLE: "bas", CUISINIERE: "bas", EVIER: "bas", RADIATEUR: "bas", PENINSULE: "bas", ILOT: "bas",
  ARMOIRE_HAUTE: "haut", HOTTE: "haut",
  REFRIGERATEUR: "plein", GARDE_MANGER: "plein", PORTE: "plein", OUVERTURE: "plein",
  FENETRE: "fenetre",
  VENTILATION: "point", PLOMBERIE: "point",
  BAIN: "bas", DOUCHE: "plein", VANITE: "bas", TOILETTE: "bas", LINGERIE: "plein", NICHE: "point",
  COLONNE: "plein", GAINE: "plein", POUTRE: "haut", RETOMBEE: "haut",
  PRISE: "point", PRISE_240: "point", INTERRUPTEUR: "point", DRAIN: "point", GAZ: "point",
  ESCALIER: "plein", PLATEFORME: "bas",
};
/** Paires attendues l'une dans l'autre (évier dans une armoire basse). */
const IMBRIQUES = new Set(["ARMOIRE_BASSE|EVIER", "EVIER|ARMOIRE_BASSE"]);

function niveauEntre(a: TypeElementPiece, b: TypeElementPiece): Avertissement["niveau"] | null {
  const ca = COUCHE[a], cb = COUCHE[b];
  if (ca === "point" || cb === "point") return null;
  if (IMBRIQUES.has(`${a}|${b}`)) return "superposition";
  if (ca === "plein" || cb === "plein" || ca === cb) return "chevauchement";
  if ((ca === "fenetre" && cb === "haut") || (ca === "haut" && cb === "fenetre")) return "chevauchement";
  return "superposition"; // haut au-dessus de bas, fenêtre au-dessus du comptoir…
}

interface Intervalle { ref: string; type: TypeElementPiece; murRef: string; debut: number; fin: number; nom: string }

/**
 * Chevauchements des éléments PROPOSÉS entre eux et avec les éléments EXISTANTS de la fiche.
 * Un existant n'est pris en compte que si sa position ET sa largeur sont connues (pas de valeur type).
 */
export function chevauchements(fiche: FicheSaisie, proposes: ElementSaisie[]): Avertissement[] {
  const nom = (e: ElementSaisie) => e.nom || CATALOGUE_ELEMENTS[e.type].libelle;
  const existants: Intervalle[] = calculerPlan(fiche).elements
    .filter((c) => c.murRef && c.etatPosition !== "SCHEMATIQUE" && c.etatLargeur !== "SCHEMATIQUE")
    .map((c) => ({ ref: c.ref, type: c.type, murRef: c.murRef!, debut: c.positionMm, fin: c.positionMm + c.largeurMm, nom: `${c.libelle} (déjà dans la fiche)` }));
  const nouveaux: Intervalle[] = proposes
    .filter((e) => e.murRef && e.position.mm !== null && e.largeur.mm !== null)
    .map((e) => ({ ref: e.ref, type: e.type, murRef: e.murRef!, debut: e.position.mm!, fin: e.position.mm! + e.largeur.mm!, nom: nom(e) }));
  const sortie: Avertissement[] = [];
  nouveaux.forEach((a, i) => {
    for (const b of [...nouveaux.slice(i + 1), ...existants]) {
      if (a.murRef !== b.murRef) continue;
      const commun = Math.min(a.fin, b.fin) - Math.max(a.debut, b.debut);
      if (commun <= 0) continue; // bord à bord : pas un chevauchement
      const niveau = niveauEntre(a.type, b.type);
      if (!niveau) continue;
      sortie.push({
        niveau,
        refs: [a.ref, b.ref],
        message: niveau === "chevauchement"
          ? `${a.nom} chevauche ${b.nom} sur ${fmt(commun)} mm.`
          : `${a.nom} et ${b.nom} se superposent sur ${fmt(commun)} mm (normal si l'un est au-dessus de l'autre).`,
      });
    }
  });
  return sortie;
}

// ── Validation complète de la réponse du modèle ─────────────────────────────

const DIRECTIONS: DirectionMur[] = ["E", "S", "O", "N"];

/**
 * Transforme la réponse BRUTE du modèle en proposition sûre. `nouvelleRef` fabrique les refs
 * des ajouts (jamais celles de la fiche, jamais celles écrites par le modèle).
 */
export function validerProposition(brut: unknown, fiche: FicheSaisie, nouvelleRef: () => string): Proposition {
  const r = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const rejetes: Rejet[] = [];
  const notes: string[] = [];
  const piece = fiche.type;
  const ficheAvaitDesMurs = fiche.murs.length > 0;

  // 1. Murs.
  let murs: MurSaisie[] = [];
  const longueursMurs: LongueurProposee[] = [];
  if (ficheAvaitDesMurs) {
    if (Array.isArray(r.murs_proposes) && r.murs_proposes.length) {
      notes.push("Le modèle a proposé des murs, mais la fiche en a déjà : aucun mur n'est proposé ni modifié.");
    }
    // Mur SANS mesure → longueur proposée (à réviser) ; mur MESURÉ → jamais touché, un désaccord = note.
    for (const lu of Array.isArray(r.murs_lus_sur_le_plan) ? r.murs_lus_sur_le_plan.slice(0, 40) : []) {
      const o = (lu ?? {}) as Record<string, unknown>;
      const n = lireMm(o.numero), L = lireMm(o.longueur_mm);
      if (n === null || L === null || n < 1 || n > fiche.murs.length || L <= 0) continue;
      const m = fiche.murs[n - 1];
      if (m.longueur.mm === null) {
        if (L <= MM_MAX && !longueursMurs.some((x) => x.numero === n)) longueursMurs.push({ murRef: m.ref, numero: n, longueur: estimee(L) });
      } else if (Math.abs(m.longueur.mm - L) > TOLERANCE_FERMETURE_MM) {
        notes.push(`Mur ${n} : le plan indique ${fmt(L)} mm, la fiche dit ${fmt(m.longueur.mm)} mm (${m.longueur.etat === "CONFIRMEE" ? "confirmée" : "estimée"}). Rien n'a été modifié.`);
      }
    }
  } else if (Array.isArray(r.murs_proposes) && r.murs_proposes.length) {
    const candidats: MurSaisie[] = [];
    let illisible = false;
    for (const brutMur of r.murs_proposes.slice(0, 40)) {
      const o = (brutMur ?? {}) as Record<string, unknown>;
      const d = typeof o.direction === "string" ? o.direction.trim().toUpperCase().replace(/^W$/, "O") : "";
      const L = lireMm(o.longueur_mm);
      if (!DIRECTIONS.includes(d as DirectionMur) || L === null || L <= 0 || L > MM_MAX) { illisible = true; continue; }
      candidats.push({ ref: nouvelleRef(), direction: d as DirectionMur, longueur: estimee(L), nom: null, note: "Estimé d'après le plan" });
    }
    const erreurs = illisible ? [{ message: "un mur sans direction (E, S, O, N) ou sans longueur valable" }] : validerFiche({ ...fiche, murs: candidats, elements: [] }).erreurs;
    if (erreurs.length) {
      rejetes.push({ quoi: `Contour proposé (${r.murs_proposes.length} murs)`, raison: `Murs refusés : ${erreurs.map((e) => e.message).slice(0, 3).join(" ; ")}` });
    } else {
      murs = candidats;
    }
  }
  // Murs contre lesquels on valide : ceux de la fiche, avec les longueurs proposées pour les murs vides.
  const mursDeReference = ficheAvaitDesMurs ? avecLongueurs(fiche.murs, longueursMurs) : murs;
  if (longueursMurs.length) {
    const contour = validerFiche({ ...fiche, murs: mursDeReference, elements: [] }).erreurs.filter((e) => e.cible === "piece" || e.cible.startsWith("mur:"));
    if (contour.length) notes.push(`Avec les longueurs lues sur le plan : ${contour.map((e) => e.message).slice(0, 2).join(" ")}`);
  }

  // 2. Éléments.
  const elements: ElementPropose[] = [];
  const bruts = Array.isArray(r.elements) ? r.elements : [];
  if (bruts.length > MAX_ELEMENTS_PROPOSES) {
    rejetes.push({ quoi: `${bruts.length - MAX_ELEMENTS_PROPOSES} éléments de plus`, raison: `Au plus ${MAX_ELEMENTS_PROPOSES} éléments par analyse.` });
  }
  for (const brutEl of bruts.slice(0, MAX_ELEMENTS_PROPOSES)) {
    const o = (brutEl ?? {}) as Record<string, unknown>;
    const type = typeof o.type === "string" ? o.type.trim().toUpperCase() : String(o.type ?? "");
    const numeroMur = o.mur === null || o.mur === undefined || o.mur === "" ? null : lireMm(o.mur);
    const largeurMm = lireMm(o.largeur_mm);
    const quoi = `${typePermis(type, piece) ? CATALOGUE_ELEMENTS[type as TypeElementPiece].libelle : type || "(sans type)"}${numeroMur !== null ? ` — mur ${numeroMur}` : ""}${largeurMm !== null ? ` — ${fmt(largeurMm)} mm` : ""}`;

    let murRef: string | null = null;
    if (numeroMur !== null) {
      const m = Number.isInteger(numeroMur) ? mursDeReference[numeroMur - 1] : undefined;
      if (!m) {
        rejetes.push({ quoi, raison: `Mur ${numeroMur} inexistant (${mursDeReference.length ? `la fiche a ${mursDeReference.length} murs` : "aucun mur"}).` });
        continue;
      }
      murRef = m.ref;
    }
    const indice = texte(o.indice, 300);
    const e: ElementPropose = {
      ref: nouvelleRef(),
      type: type as TypeElementPiece,
      nom: texte(o.nom, 120),
      murRef,
      position: estimee(murRef ? lireMm(o.position_mm) : null),
      coin: null,
      relation: null,
      referenceRef: null,
      largeur: estimee(largeurMm),
      profondeur: estimee(positifOuNul(lireMm(o.profondeur_mm))),
      hauteur: estimee(positifOuNul(lireMm(o.hauteur_mm))),
      hauteurSol: estimee(lireMm(o.hauteur_sol_mm) !== null && lireMm(o.hauteur_sol_mm)! >= 0 ? lireMm(o.hauteur_sol_mm) : null),
      note: `Estimé d'après photo${indice ? ` — ${indice}` : ""}`.slice(0, 1000),
      numeroMur,
      indice,
    };
    const raison = raisonDeRejet(e, mursDeReference, piece);
    if (raison) { rejetes.push({ quoi, raison }); continue; }
    elements.push(e);
  }

  for (const n of Array.isArray(r.notes) ? r.notes.slice(0, 10) : []) {
    const t = texte(n, 300);
    if (t) notes.push(t);
  }

  const ficheDeComparaison = { ...fiche, murs: mursDeReference };
  return { murs, longueursMurs, elements, rejetes, avertissements: chevauchements(ficheDeComparaison, elements), notes };
}

/**
 * Murs avec les longueurs proposées appliquées — SEULEMENT aux murs sans mesure. Ne retire ni
 * n'ajoute aucun mur : même nombre, même ordre, mêmes refs.
 */
export function avecLongueurs(murs: MurSaisie[], longueurs: Pick<LongueurProposee, "murRef" | "longueur">[]): MurSaisie[] {
  if (!longueurs.length) return murs;
  return murs.map((m) => {
    const l = longueurs.find((x) => x.murRef === m.ref);
    return l && m.longueur.mm === null && l.longueur.mm !== null && l.longueur.mm > 0 ? { ...m, longueur: estimee(l.longueur.mm) } : m;
  });
}

/**
 * Écran de révision : poser (ou déplacer) un élément sur un mur. Changer de mur efface la
 * position (elle se mesurait sur l'autre mur). La validité se vérifie ensuite avec raisonDeRejet.
 */
export function poserSurMur<T extends ElementPropose>(e: T, murRef: string | null, murs: MurSaisie[]): T {
  if (murRef === e.murRef) return e;
  const i = murRef ? murs.findIndex((m) => m.ref === murRef) : -1;
  return { ...e, murRef: i >= 0 ? murRef : null, numeroMur: i >= 0 ? i + 1 : null, position: NON_MESUREE };
}

// ── Application dans l'éditeur (navigateur) ────────────────────────────────

export interface Application {
  saisie: FicheSaisie;
  ajoutes: number;
  ignores: string[];
}

/**
 * Ajoute à la saisie COURANTE de l'éditeur les murs (si elle n'en a aucun) et les éléments
 * choisis. Ne modifie et ne supprime JAMAIS un mur ni un élément existant : les tableaux existants
 * sont repris tels quels, les ajouts vont à la fin. Tout ajout est forcé ESTIMÉ. Revalide chaque
 * élément contre la saisie courante (Jean a pu changer la fiche pendant l'analyse).
 */
export function appliquerProposition(
  saisie: FicheSaisie,
  choix: { murs: MurSaisie[]; elements: ElementSaisie[]; longueurs?: Pick<LongueurProposee, "murRef" | "longueur">[] },
): Application {
  const ignores: string[] = [];
  let murs = saisie.murs;
  if (choix.murs.length) {
    if (saisie.murs.length === 0) murs = choix.murs.map((m) => ({ ...m, longueur: estimee(m.longueur.mm) }));
    else ignores.push("Murs proposés ignorés : la fiche a maintenant des murs.");
  }
  // Longueurs lues sur le plan : seulement pour un mur qui n'a TOUJOURS aucune mesure.
  for (const l of choix.longueurs ?? []) {
    const i = murs.findIndex((m) => m.ref === l.murRef);
    if (i < 0) ignores.push("Longueur proposée pour un mur qui n'existe plus — ignorée.");
    else if (murs[i].longueur.mm !== null) ignores.push(`Mur ${i + 1} : il porte maintenant une mesure — la longueur du plan est ignorée.`);
  }
  murs = avecLongueurs(murs, choix.longueurs ?? []);
  const refsPrises = new Set([...saisie.murs.map((m) => m.ref), ...saisie.elements.map((e) => e.ref)]);
  const nouveaux: ElementSaisie[] = [];
  for (const e of choix.elements) {
    const nom = e.nom || CATALOGUE_ELEMENTS[e.type]?.libelle || e.type;
    if (refsPrises.has(e.ref)) { ignores.push(`${nom} : identifiant déjà utilisé dans la fiche — ignoré.`); continue; }
    const propre: ElementSaisie = {
      ref: e.ref, type: e.type, nom: e.nom ?? null, murRef: e.murRef,
      position: estimee(e.position.mm), coin: null, relation: null, referenceRef: null,
      largeur: estimee(e.largeur.mm), profondeur: estimee(e.profondeur.mm), hauteur: estimee(e.hauteur.mm), hauteurSol: estimee(e.hauteurSol.mm),
      note: e.note ?? null,
    };
    const raison = raisonDeRejet(propre, murs, saisie.type);
    if (raison) { ignores.push(`${nom} : ${raison}`); continue; }
    refsPrises.add(e.ref);
    nouveaux.push(propre);
  }
  // Garde finale : AUCUN mur ni élément existant ne disparaît, quoi qu'il arrive plus haut.
  const refsMurs = new Set(murs.map((m) => m.ref));
  if (murs.length < saisie.murs.length || saisie.murs.some((m) => !refsMurs.has(m.ref))) {
    throw new Error("Application refusée : un mur existant aurait été supprimé.");
  }
  return { saisie: { ...saisie, murs, elements: [...saisie.elements, ...nouveaux] }, ajoutes: nouveaux.length, ignores };
}
