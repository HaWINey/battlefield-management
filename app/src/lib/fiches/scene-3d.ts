/**
 * Scène 3D d'une fiche de mesures — PURE (aucune dépendance à three.js).
 *
 * UNE SEULE SOURCE DE VÉRITÉ pour la géométrie : on part de `calculerPlan`
 * (le même calcul que le plan 2D). Ce module ne fait qu'EXTRUDER : murs à la
 * hauteur du plafond (percés aux fenêtres, portes et ouvertures), meubles et
 * appareils en blocs. Le composant three.js ne fait que dessiner ces boîtes.
 *
 * Même discipline que le 2D : toute hauteur ou dimension non mesurée reçoit
 * une valeur TYPE pour le dessin seulement, et est marquée comme supposée
 * (état ESTIMEE ou SCHEMATIQUE) + listée dans `suppositions`.
 *
 * Repère : millimètres ; x = est, z = sud (= y du plan), y = hauteur.
 */

import { calculerPlan, type EtatDessin, type PlanCalcule, type Point } from "./geometrie";
import { CATALOGUE_ELEMENTS, type ElementSaisie, type FicheSaisie, type TypeElementPiece } from "./types";
import { HAUTEUR_DEMI_MUR_MM, HAUTEUR_MUR_NAIN_MM } from "./types";
import { mmEnTexte, type UniteAffichage } from "./unites";

/** Hauteur de plafond utilisée quand elle n'est pas mesurée : 8 pi, le standard résidentiel. */
export const PLAFOND_DEFAUT_MM = 2440;
const EPAISSEUR_MUR_MM = 100;
const COMPTOIR_MM = 40;
const HAUT_CAISSON_MM = 870; // armoire basse sous le comptoir
const DEBORD_COMPTOIR_MM = 25;

/** Hauteurs TYPES (mm) : au sol et hauteur propre — pour dessiner seulement. */
const HAUTEURS_TYPES: Record<TypeElementPiece, { sol: number; hauteur: number }> = {
  FENETRE: { sol: 900, hauteur: 1200 },
  PORTE: { sol: 0, hauteur: 2030 },
  OUVERTURE: { sol: 0, hauteur: 2030 },
  RADIATEUR: { sol: 150, hauteur: 600 },
  VENTILATION: { sol: 2100, hauteur: 150 },
  PLOMBERIE: { sol: 450, hauteur: 100 },
  ARMOIRE_BASSE: { sol: 0, hauteur: HAUT_CAISSON_MM },
  ARMOIRE_HAUTE: { sol: 1372, hauteur: 760 },
  ILOT: { sol: 0, hauteur: HAUT_CAISSON_MM },
  PENINSULE: { sol: 0, hauteur: HAUT_CAISSON_MM },
  EVIER: { sol: 0, hauteur: HAUT_CAISSON_MM },
  LAVE_VAISSELLE: { sol: 0, hauteur: HAUT_CAISSON_MM },
  CUISINIERE: { sol: 0, hauteur: 910 },
  HOTTE: { sol: 1650, hauteur: 300 },
  REFRIGERATEUR: { sol: 0, hauteur: 1780 },
  GARDE_MANGER: { sol: 0, hauteur: 2130 },
  BAIN: { sol: 0, hauteur: 510 },
  DOUCHE: { sol: 0, hauteur: 2000 },
  VANITE: { sol: 0, hauteur: 810 },
  TOILETTE: { sol: 0, hauteur: 760 },
  LINGERIE: { sol: 0, hauteur: 2130 },
  NICHE: { sol: 1200, hauteur: 300 },
  COLONNE: { sol: 0, hauteur: 2440 },
  GAINE: { sol: 0, hauteur: 2440 },
  POUTRE: { sol: 2130, hauteur: 300 },
  RETOMBEE: { sol: 2130, hauteur: 300 },
  PRISE: { sol: 300, hauteur: 115 },
  PRISE_240: { sol: 300, hauteur: 130 },
  INTERRUPTEUR: { sol: 1200, hauteur: 115 },
  DRAIN: { sol: 400, hauteur: 60 },
  GAZ: { sol: 300, hauteur: 60 },
  ESCALIER: { sol: 0, hauteur: 2440 },
  PLATEFORME: { sol: 0, hauteur: 180 },
};

/** Comptoir posé sur ces éléments (au même niveau, 910 mm). */
const SOUS_COMPTOIR: ReadonlySet<TypeElementPiece> = new Set(["ARMOIRE_BASSE", "EVIER", "LAVE_VAISSELLE", "ILOT", "PENINSULE"]);

export type Materiau =
  | "mur" | "armoire" | "comptoir" | "electro" | "cuve" | "sanitaire" | "radiateur" | "vitre" | "porte" | "technique";

export interface Boite3d {
  id: string;
  /** Centre (mm) dans le repère 3D. */
  centre: [number, number, number];
  /** Taille (mm) : le long de l'axe local x (sens du mur), hauteur, profondeur. */
  taille: [number, number, number];
  /** Rotation autour de la verticale (radians). */
  angle: number;
  materiau: Materiau;
  /** État pour le style des arêtes : confirmé (trait), estimé (ambre), supposé/non mesuré (gris pointillé). */
  etat: EtatDessin;
  /** Murs : normale VERS L'EXTÉRIEUR (x, z), pour les masquer quand ils cachent la pièce. */
  murRef?: string;
  normaleExterieure?: [number, number];
  transparent?: boolean;
  /** Élément PROPOSÉ dans une variante (pas une mesure) : arêtes dans le style « proposé ». */
  propose?: boolean;
}

export interface Scene3d {
  boites: Boite3d[];
  /** Contour du sol (mm, plan x/z). */
  sol: Point[];
  plafond: { mm: number; suppose: boolean; etat: EtatDessin };
  centre: [number, number, number];
  /** Plus grande dimension au sol (mm), pour cadrer la caméra. */
  taille: number;
  /** Étendue au sol (mm) : [largeur est-ouest, profondeur nord-sud], depuis les bornes de calculerPlan. */
  etendue: [number, number];
  /** Ce qui est supposé dans la vue, en clair, pour l'afficher à l'utilisateur. */
  suppositions: string[];
}

const RANG: Record<EtatDessin, number> = { CONFIRMEE: 0, ESTIMEE: 1, NON_MESUREE: 2, SCHEMATIQUE: 2 };
const pire = (...e: EtatDessin[]): EtatDessin => e.reduce((a, b) => (RANG[b] > RANG[a] ? b : a), "CONFIRMEE" as EtatDessin);

/** Boîte orientée le long d'un vecteur `sens` (plan), posée à `sol`, de hauteur `h`. */
function boiteOrientee(
  id: string, a: Point, sens: Point, longueur: number, profondeur: number, decalage: number, normale: Point,
  sol: number, h: number, materiau: Materiau, etat: EtatDessin, extra: Partial<Boite3d> = {},
): Boite3d {
  // Centre au sol : a + sens·L/2 + normale·(décalage + profondeur/2)
  const cx = a[0] + sens[0] * (longueur / 2) + normale[0] * (decalage + profondeur / 2);
  const cz = a[1] + sens[1] * (longueur / 2) + normale[1] * (decalage + profondeur / 2);
  return {
    id, materiau, etat,
    centre: [cx, sol + h / 2, cz],
    taille: [Math.max(longueur, 1), Math.max(h, 1), Math.max(profondeur, 1)],
    angle: -Math.atan2(sens[1], sens[0]),
    ...extra,
  };
}

export function construireScene3d(
  fiche: FicheSaisie,
  plan: PlanCalcule = calculerPlan(fiche),
  unite: UniteAffichage = "cm",
  /** Variante : murs retirés, OMIS de la vue (absent = pièce, inchangé). */
  options: { mursRetires?: ReadonlySet<string>; elementsProposes?: ReadonlySet<string> } = {},
): Scene3d {
  const saisieParRef = new Map(fiche.elements.map((e) => [e.ref, e]));
  const plafondMesure = fiche.hauteurPlafond.mm;
  const H = plafondMesure ?? PLAFOND_DEFAUT_MM;
  const plafondEtat: EtatDessin = plafondMesure === null ? "SCHEMATIQUE" : fiche.hauteurPlafond.etat;
  const boites: Boite3d[] = [];
  const suppositions: string[] = [];

  if (plafondMesure === null) suppositions.push(`Hauteur de plafond : ~${mmEnTexte(PLAFOND_DEFAUT_MM, unite)} (valeur par défaut, non mesurée)`);
  else if (fiche.hauteurPlafond.etat === "ESTIMEE") suppositions.push(`Hauteur de plafond : ~${mmEnTexte(plafondMesure, unite)} (estimée)`);

  const hauteurs = (e: ElementSaisie) => {
    const t = HAUTEURS_TYPES[e.type];
    return {
      sol: e.hauteurSol.mm ?? t.sol,
      h: e.hauteur.mm ?? t.hauteur,
      etat: pire(e.hauteur.mm === null ? "SCHEMATIQUE" : e.hauteur.etat, e.hauteurSol.mm === null && t.sol > 0 ? "SCHEMATIQUE" : "CONFIRMEE"),
    };
  };

  // ── Murs : extrudés à la hauteur du plafond, percés aux ouvertures ──
  const n = plan.murs.length;
  for (const m of plan.murs) {
    if (options.mursRetires?.has(m.ref)) continue; // retiré dans cette variante : pas de mur, pas d'ouverture
    if (m.genre === "OUVERT") continue; // limite ouverte (aire ouverte) : aucun mur à dessiner
    // Hauteur de CE mur : sa hauteur propre (demi-mur, mur nain) ou, à défaut, celle du plafond.
    const Hm = m.hauteurMm != null ? Math.min(m.hauteurMm, H) : m.genre === "DEMI" ? Math.min(HAUTEUR_DEMI_MUR_MM, H) : m.genre === "NAIN" ? Math.min(HAUTEUR_MUR_NAIN_MM, H) : H;
    const ext: Point = [-m.normale[0], -m.normale[1]];
    // Coin convexe à la fin du mur (virage à droite, sens horaire) : on prolonge pour fermer l'angle.
    const suivant = plan.murs[(m.index + 1) % n];
    const convexe = n > 1 && m.sens[0] * suivant.sens[1] - m.sens[1] * suivant.sens[0] > 0;
    const L = m.longueurMm + (convexe ? EPAISSEUR_MUR_MM : 0);
    const etatMur = pire(m.etat, plafondEtat);

    // Intervalles percés (fenêtres, portes, ouvertures posées sur ce mur), triés.
    const trous = plan.elements
      .filter((e) => e.murRef === m.ref && e.deMur && ["FENETRE", "PORTE", "OUVERTURE"].includes(e.type))
      .map((e) => {
        const hs = hauteurs(saisieParRef.get(e.ref)!);
        const bas = e.type === "FENETRE" ? Math.min(hs.sol, Hm - 100) : 0;
        return { e, debut: Math.max(0, e.positionMm), fin: Math.min(m.longueurMm, e.positionMm + e.largeurMm), bas, haut: Math.min(Hm, bas + hs.h) };
      })
      .filter((t) => t.fin > t.debut)
      .sort((a, b) => a.debut - b.debut);

    const morceau = (id: string, d0: number, d1: number, sol: number, h: number, extra: Partial<Boite3d> = {}) => {
      if (d1 - d0 <= 0 || h <= 0) return;
      const a: Point = [m.debut[0] + m.sens[0] * d0, m.debut[1] + m.sens[1] * d0];
      boites.push(boiteOrientee(id, a, m.sens, d1 - d0, EPAISSEUR_MUR_MM, 0, ext, sol, h, "mur", etatMur, {
        murRef: m.ref, normaleExterieure: ext, ...extra,
      }));
    };

    let curseur = 0;
    trous.forEach((t, i) => {
      morceau(`mur-${m.ref}-plein-${i}`, curseur, Math.max(curseur, t.debut), 0, Hm);
      if (t.bas > 0) morceau(`mur-${m.ref}-allege-${i}`, t.debut, t.fin, 0, t.bas);
      if (t.haut < Hm) morceau(`mur-${m.ref}-linteau-${i}`, t.debut, t.fin, t.haut, Hm - t.haut);
      const elEtat = pire(t.e.etatPosition, t.e.etatLargeur);
      const a: Point = [m.debut[0] + m.sens[0] * t.debut, m.debut[1] + m.sens[1] * t.debut];
      const proposeOuv = options.elementsProposes?.has(t.e.ref) ? { propose: true } : {};
      if (t.e.type === "FENETRE") {
        boites.push(boiteOrientee(`vitre-${t.e.ref}`, a, m.sens, t.fin - t.debut, 20, EPAISSEUR_MUR_MM / 2 - 10, ext, t.bas, t.haut - t.bas, "vitre", elEtat, { transparent: true, ...proposeOuv }));
      } else if (t.e.type === "PORTE") {
        boites.push(boiteOrientee(`porte-${t.e.ref}`, a, m.sens, t.fin - t.debut, 35, EPAISSEUR_MUR_MM / 2 - 17, ext, 0, t.haut, "porte", elEtat, { transparent: true, ...proposeOuv }));
      }
      curseur = Math.max(curseur, t.fin);
    });
    morceau(`mur-${m.ref}-plein-fin`, curseur, L, 0, Hm);
  }

  // ── Meubles et appareils : blocs posés sur leur empreinte au sol (calculée par calculerPlan) ──
  for (const e of plan.elements.filter((x) => !x.deMur)) {
    const s = saisieParRef.get(e.ref);
    if (!s) continue;
    const [a, b, , d] = e.coins;
    const lx = b[0] - a[0], lz = b[1] - a[1];
    const longueur = Math.hypot(lx, lz);
    const prof = Math.hypot(d[0] - a[0], d[1] - a[1]);
    if (longueur <= 0) continue;
    const sens: Point = [lx / longueur, lz / longueur];
    const normale: Point = prof > 0 ? [(d[0] - a[0]) / prof, (d[1] - a[1]) / prof] : [-sens[1], sens[0]];
    const hs = hauteurs(s);
    const etat = pire(e.etatPosition, e.etatLargeur, e.etatProfondeur, hs.etat);
    const materiau: Materiau =
      ["ARMOIRE_BASSE", "ARMOIRE_HAUTE", "ILOT", "PENINSULE", "GARDE_MANGER", "VANITE", "LINGERIE", "EVIER"].includes(e.type) ? "armoire"
        : ["LAVE_VAISSELLE", "CUISINIERE", "HOTTE", "REFRIGERATEUR"].includes(e.type) ? "electro"
          : ["BAIN", "DOUCHE", "TOILETTE"].includes(e.type) ? "sanitaire"
            : e.type === "RADIATEUR" ? "radiateur" : "technique";
    const propose = options.elementsProposes?.has(e.ref) ? { propose: true } : {};
    boites.push(boiteOrientee(`el-${e.ref}`, a, sens, longueur, Math.max(prof, 20), 0, normale, hs.sol, Math.min(hs.h, H - hs.sol), materiau, etat, {
      transparent: e.type === "DOUCHE",
      ...propose,
    }));
    if (SOUS_COMPTOIR.has(e.type)) {
      boites.push(boiteOrientee(`comptoir-${e.ref}`, a, sens, longueur, Math.max(prof, 20) + DEBORD_COMPTOIR_MM, 0, normale, hs.sol + hs.h, COMPTOIR_MM, "comptoir", etat, propose));
    }
    if (e.type === "EVIER") {
      // Cuve : creux sombre dans le comptoir.
      const c: Point = [a[0] + sens[0] * longueur * 0.15, a[1] + sens[1] * longueur * 0.15];
      boites.push(boiteOrientee(`cuve-${e.ref}`, c, sens, longueur * 0.7, Math.max(prof, 20) * 0.6, Math.max(prof, 20) * 0.2, normale, hs.sol + hs.h + COMPTOIR_MM - 5, 8, "cuve", etat, propose));
    }
    if (e.type === "VANITE") {
      boites.push(boiteOrientee(`comptoir-${e.ref}`, a, sens, longueur, Math.max(prof, 20) + 10, 0, normale, hs.sol + hs.h, 25, "comptoir", etat, propose));
    }
  }

  // ── Ce qui est supposé, en clair ──
  const mursSupposes = plan.murs.filter((m) => m.etat !== "CONFIRMEE");
  if (mursSupposes.length) {
    suppositions.push(`${mursSupposes.length} mur${mursSupposes.length > 1 ? "s" : ""} non confirmé${mursSupposes.length > 1 ? "s" : ""} : ${mursSupposes.map((m) => `${m.index + 1}${m.etat === "ESTIMEE" ? " (estimé)" : " (non mesuré)"}`).join(", ")}`);
  }
  // Un élément proposé n'est pas « supposé » : il est proposé (listé à part).
  const elementsSupposes = plan.elements.filter((e) => !e.deMur && !options.elementsProposes?.has(e.ref) && boites.find((b) => b.id === `el-${e.ref}`)?.etat !== "CONFIRMEE");
  if (elementsSupposes.length) {
    suppositions.push(`${elementsSupposes.length} élément${elementsSupposes.length > 1 ? "s" : ""} en dimensions types (hauteur, profondeur ou position non mesurée) : ${[...new Set(elementsSupposes.map((e) => CATALOGUE_ELEMENTS[e.type].libelle.toLowerCase()))].join(", ")}`);
  }
  const proposes = plan.elements.filter((e) => options.elementsProposes?.has(e.ref));
  if (proposes.length) suppositions.push(`${proposes.length} élément${proposes.length > 1 ? "s" : ""} proposé${proposes.length > 1 ? "s" : ""} dans cette variante (arêtes fuchsia) — dimensions proposées, pas mesurées`);
  const retires = plan.murs.filter((m) => options.mursRetires?.has(m.ref));
  if (retires.length) suppositions.push(`${retires.length} mur${retires.length > 1 ? "s" : ""} retiré${retires.length > 1 ? "s" : ""} dans cette variante (absent${retires.length > 1 ? "s" : ""} de la vue) : ${retires.map((m) => m.index + 1).join(", ")}`);
  if (plan.nonPlaces.length) suppositions.push(`${plan.nonPlaces.length} élément${plan.nonPlaces.length > 1 ? "s" : ""} non placé${plan.nonPlaces.length > 1 ? "s" : ""}, absent${plan.nonPlaces.length > 1 ? "s" : ""} de la vue`);

  const { minX, minY, maxX, maxY } = plan.bornes;
  return {
    boites,
    sol: plan.murs.map((m) => m.debut),
    plafond: { mm: H, suppose: plafondMesure === null, etat: plafondEtat },
    centre: [(minX + maxX) / 2, H / 2, (minY + maxY) / 2],
    taille: Math.max(maxX - minX, maxY - minY, 1000),
    etendue: [maxX - minX, maxY - minY],
    suppositions,
  };
}
