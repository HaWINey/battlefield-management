/**
 * Salle de bain (plan mesures-reekon § 7, lot F) — PUR :
 *   - position du drain par rapport aux murs (et à l'axe de la toilette : 10, 12 ou 14 po) ;
 *   - bases de douche standards possibles dans l'alcôve mesurée, avec les jeux ;
 *   - bain de 60 po dans l'alcôve (jeu ou manque) ;
 *   - pente du plancher de douche vers le drain.
 *
 * Drain AU PLANCHER : un élément DRAIN libre (x, y), ou posé sur un mur avec sa distance au mur dans « profondeur »,
 * ou posé à la hauteur 0. Un drain à une hauteur sur le mur (évier, vanité) n'est pas un drain de plancher.
 * Les formats et jeux sont des repères usuels de fabricants, à valider.
 */

import { calculerPlan, type ElementCalcule, type Point } from "../geometrie";
import type { FicheSaisie } from "../types";
import { enPo, graviteParSeuils, MM_PAR_PI, MM_PAR_PO, nombre, po, type Constat, type Gravite, type LigneProposee, type MesureManquante, type ResultatVerification } from "./commun";
import { construireEspace, distancePointSegment, lancerRayon, type Espace } from "./espace";
import { MARGE_JUSTESSE_MM } from "./passage";

/** Bases de douche standards (po) : largeur le long du mur du fond × profondeur. */
export const BASES_DOUCHE_PO: readonly [number, number][] = [
  [32, 32], [36, 36], [42, 36], [48, 32], [48, 36], [54, 32], [60, 30], [60, 32], [60, 36],
];
/** Jeu de pose d'une base d'alcôve : 1/8 po de chaque côté (repère de fabricant). */
export const JEU_BASE_COTE_MM = po(1 / 8);
/** Bain d'alcôve : 60 po. Jeu accepté avant de fourrer le mur : 1/2 po (repère usuel). */
export const LARGEUR_BAIN_MM = po(60);
export const JEU_BAIN_MAX_MM = po(0.5);
/** Distances de raccordement de toilette (mur fini → centre du drain) offertes sur le marché : 10, 12 (courant) et 14 po. */
export const RACCORDEMENTS_TOILETTE_PO = [12, 10, 14] as const;
/** Pente d'un plancher de douche vers le drain : 1/4 po par pi (repère usuel de membrane, à valider). */
export const PENTE_DOUCHE_MM_PAR_PI = MM_PAR_PO / 4;
/** Drain de douche : ≤ 1 po du centre → base à drain central ; > 3 po → déplacement à prévoir. */
export const DRAIN_CENTRE_OK_MM = po(1);
export const DRAIN_CENTRE_CORRIGER_MM = po(3);
/** Main-d'œuvre proposée pour déplacer un drain de plancher (repère interne à valider). */
export const HEURES_DEPLACEMENT_DRAIN = 4;

export interface DrainPlancher { ref: string; point: Point }

/** Drains au plancher placés (voir l'en-tête pour la convention). */
export function drainsAuPlancher(fiche: FicheSaisie, espace: Espace): DrainPlancher[] {
  const res: DrainPlancher[] = [];
  for (const e of fiche.elements.filter((x) => x.type === "DRAIN")) {
    if (e.x?.mm != null && e.y?.mm != null && !e.murRef) { res.push({ ref: e.ref, point: [e.x.mm, e.y.mm] }); continue; }
    const calc = espace.plan.elements.find((x) => x.ref === e.ref);
    const mur = espace.plan.murs.find((m) => m.ref === e.murRef);
    if (!calc || !mur || calc.etatPosition === "SCHEMATIQUE") continue;
    const auSol = e.hauteurSol.mm === 0 || (e.profondeur.mm !== null && e.profondeur.mm > 0);
    if (!auSol) continue;
    const le = calc.positionMm + calc.largeurMm / 2;
    const dist = e.profondeur.mm ?? 0;
    res.push({ ref: e.ref, point: [mur.debut[0] + mur.sens[0] * le + mur.normale[0] * dist, mur.debut[1] + mur.sens[1] * le + mur.normale[1] * dist] });
  }
  return res;
}

/** Largeur libre d'une alcôve autour d'un élément posé sur un mur : obstacle à gauche + obstacle à droite. */
export function largeurAlcove(e: ElementCalcule, espace: Espace): { largeurMm: number; gaucheMm: number; droiteMm: number } | null {
  const mur = espace.plan.murs.find((m) => m.ref === e.murRef);
  if (!mur) return null;
  // Rayon pris à mi-profondeur, depuis le milieu de l'élément, le long du mur dans les deux sens.
  const milieuLe = e.positionMm + e.largeurMm / 2;
  const prof = Math.min(e.profondeurMm, po(30)) / 2;
  const o: Point = [mur.debut[0] + mur.sens[0] * milieuLe + mur.normale[0] * prof, mur.debut[1] + mur.sens[1] * milieuLe + mur.normale[1] * prof];
  const ignorer = new Set([`element:${e.ref}`]);
  const g = lancerRayon(espace.segments, o, [-mur.sens[0], -mur.sens[1]], ignorer);
  const d = lancerRayon(espace.segments, o, mur.sens, ignorer);
  if (!g || !d) return null;
  return { largeurMm: Math.round(g.mm + d.mm), gaucheMm: Math.round(g.mm), droiteMm: Math.round(d.mm) };
}

export interface BasePossible { largeurPo: number; profondeurPo: number; jeuLargeurMm: number; jeuProfondeurMm: number; justesse: boolean }

/** Bases standards qui entrent dans une alcôve (largeur × profondeur), jeux de pose compris ; la plus grande d'abord. */
export function basesPossibles(largeurAlcoveMm: number, profondeurAlcoveMm: number, bases = BASES_DOUCHE_PO, jeuCoteMm = JEU_BASE_COTE_MM): BasePossible[] {
  return bases
    .map(([l, p]) => ({ largeurPo: l, profondeurPo: p, jeuLargeurMm: Math.round(largeurAlcoveMm - po(l) - 2 * jeuCoteMm), jeuProfondeurMm: Math.round(profondeurAlcoveMm - po(p)) }))
    .filter((b) => b.jeuLargeurMm >= 0 && b.jeuProfondeurMm >= 0)
    // Le devant d'une base est ouvert : seul le jeu en largeur peut être « de justesse ».
    .map((b) => ({ ...b, justesse: b.jeuLargeurMm < MARGE_JUSTESSE_MM }))
    .sort((a, b) => b.largeurPo * b.profondeurPo - a.largeurPo * a.profondeurPo);
}

/** Épaisseur de la forme de pente au point le plus loin du drain. */
export function hauteurPente(distanceMaxMm: number, penteMmParPi = PENTE_DOUCHE_MM_PAR_PI): number {
  return Math.round((distanceMaxMm / MM_PAR_PI) * penteMmParPi);
}

const dedans = (p: Point, c: [Point, Point, Point, Point]) => {
  const xs = c.map((q) => q[0]), ys = c.map((q) => q[1]);
  return p[0] >= Math.min(...xs) - 1 && p[0] <= Math.max(...xs) + 1 && p[1] >= Math.min(...ys) - 1 && p[1] <= Math.max(...ys) + 1;
};

export function verifierSalleDeBain(fiche: FicheSaisie, espace: Espace = construireEspace(fiche, calculerPlan(fiche))): ResultatVerification {
  const constats: Constat[] = [];
  const manquantes: MesureManquante[] = [];
  const { plan } = espace;
  const drains = drainsAuPlancher(fiche, espace);
  const places = espace.places;
  const bains = places.filter((e) => e.type === "BAIN" && e.murRef);
  const douches = places.filter((e) => e.type === "DOUCHE" && e.murRef);
  const toilettes = places.filter((e) => e.type === "TOILETTE" && e.murRef);

  if (!drains.length && (bains.length || douches.length || toilettes.length)) {
    manquantes.push({ id: "sdb:drain", domaine: "salle-de-bain", cible: "piece", message: "Position du drain au plancher non relevée : raccordement de la toilette et pente de la douche non vérifiés." });
  }

  // ── Drains : distance aux murs ──────────────────────────────────────────────────────────────────
  for (const d of drains) {
    const parMur = plan.murs
      .map((m, i) => ({ nom: m.nom, mm: Math.round(distancePointSegment(d.point, m.debut, m.fin)), ouvert: fiche.murs[i]?.genre === "OUVERT" }))
      .filter((x) => !x.ouvert)
      .sort((a, b) => a.mm - b.mm);
    if (!parMur.length) continue;
    constats.push({
      id: `drain:${d.ref}`, domaine: "salle-de-bain", gravite: "ok",
      titre: "Position du drain",
      phrase: `Drain à ${enPo(parMur[0].mm)} de ${parMur[0].nom}${parMur[1] ? ` et à ${enPo(parMur[1].mm)} de ${parMur[1].nom}` : ""}.`,
      details: parMur.slice(0, 4).map((x) => `${x.nom} : ${enPo(x.mm)}.`),
      cible: `element:${d.ref}`, valeurMm: parMur[0].mm, lignes: [],
    });
  }

  // ── Toilette : raccordement (mur → centre du drain) ─────────────────────────────────────────────
  for (const t of toilettes) {
    const mur = plan.murs.find((m) => m.ref === t.murRef)!;
    const axe = t.positionMm + t.largeurMm / 2;
    // Drain dans l'axe de la toilette (à 2 po près de côté) et devant le mur.
    const cand = drains
      .map((d) => {
        const v: Point = [d.point[0] - mur.debut[0], d.point[1] - mur.debut[1]];
        return { d, le: v[0] * mur.sens[0] + v[1] * mur.sens[1], dist: v[0] * mur.normale[0] + v[1] * mur.normale[1] };
      })
      .filter((x) => Math.abs(x.le - axe) <= po(2) && x.dist > 0 && x.dist < po(24));
    if (!cand.length) continue;
    const r = Math.round(cand[0].dist);
    const proche = RACCORDEMENTS_TOILETTE_PO.map((p) => ({ p, ecart: r - po(p) })).reduce((a, b) => (Math.abs(b.ecart) < Math.abs(a.ecart) ? b : a));
    const gravite: Gravite = Math.abs(proche.ecart) > po(1) ? "corriger" : proche.p !== 12 ? "surveiller" : "ok";
    const lignes: LigneProposee[] = gravite === "corriger"
      ? [{ code: "MO_DEPLACEMENT_DRAIN", libelle: "Main-d'œuvre : déplacer le drain de la toilette", quantite: HEURES_DEPLACEMENT_DRAIN, unite: "h", raison: `raccordement de ${enPo(r)}, aucune toilette standard (10, 12 ou 14 po)` }]
      : [];
    constats.push({
      id: `raccordement:${t.ref}`, domaine: "salle-de-bain", gravite,
      titre: "Raccordement de la toilette",
      phrase: gravite === "ok"
        ? `Drain de la toilette à ${enPo(r)} du mur : raccordement standard de 12 po.`
        : gravite === "surveiller"
          ? `Drain de la toilette à ${enPo(r)} du mur : il faut une toilette à raccordement de ${proche.p} po (moins courante).`
          : `Drain de la toilette à ${enPo(r)} du mur : aucune toilette standard (10, 12 ou 14 po) ne s'y raccorde.`,
      details: [`Mesure du mur fini au centre du drain ; décalage de côté de ${enPo(Math.round(cand[0].le - axe))} par rapport à l'axe dessiné.`],
      cible: `element:${t.ref}`, valeurMm: r, lignes,
    });
  }

  // ── Douche : bases possibles, drain, pente ──────────────────────────────────────────────────────
  for (const d of douches) {
    const alc = largeurAlcove(d, espace);
    const saisie = fiche.elements.find((x) => x.ref === d.ref);
    const prof = saisie?.profondeur.mm ?? null;
    if (!alc || prof === null) {
      manquantes.push({ id: `douche:${d.ref}`, domaine: "salle-de-bain", cible: `element:${d.ref}`, message: `Douche : ${prof === null ? "profondeur" : "largeur de l'alcôve"} non mesurée, bases de douche possibles impossibles à trouver.` });
    } else {
      const bases = basesPossibles(alc.largeurMm, prof);
      const gravite: Gravite = bases.length === 0 ? "corriger" : "ok";
      constats.push({
        id: `bases:${d.ref}`, domaine: "salle-de-bain", gravite,
        titre: "Bases de douche possibles",
        phrase: bases.length
          ? `Alcôve de ${enPo(alc.largeurMm)} × ${enPo(prof)} : bases possibles ${bases.map((b) => `${b.largeurPo} × ${b.profondeurPo}${b.justesse ? " (de justesse)" : ""}`).join(", ")}.`
          : `Alcôve de ${enPo(alc.largeurMm)} × ${enPo(prof)} : aucune base standard n'entre ; base sur mesure ou douche en céramique.`,
        details: [
          ...bases.slice(0, 4).map((b) => `${b.largeurPo} × ${b.profondeurPo} po : jeu de ${enPo(b.jeuLargeurMm)} en largeur, ${enPo(b.jeuProfondeurMm)} en profondeur.`),
          `Jeu de pose de ${enPo(JEU_BASE_COTE_MM)} de chaque côté compris (repère de fabricant, à valider).`,
        ],
        cible: `element:${d.ref}`, valeurMm: bases[0] ? bases[0].jeuLargeurMm : undefined, lignes: [],
      });
    }
    // Drain et pente.
    const drain = drains.find((x) => dedans(x.point, d.coins));
    const centre: Point = [(d.coins[0][0] + d.coins[2][0]) / 2, (d.coins[0][1] + d.coins[2][1]) / 2];
    const point = drain?.point ?? centre;
    if (drain) {
      const dc = Math.round(Math.hypot(point[0] - centre[0], point[1] - centre[1]));
      const g = graviteParSeuils(dc, DRAIN_CENTRE_OK_MM, DRAIN_CENTRE_CORRIGER_MM);
      constats.push({
        id: `drain-douche:${d.ref}`, domaine: "salle-de-bain", gravite: g,
        titre: g === "ok" ? "Drain de douche centré" : "Drain de douche décentré",
        phrase: g === "ok" ? "Le drain est au centre de la douche : base à drain central." : `Le drain est à ${enPo(dc)} du centre de la douche : base à drain décalé, douche en céramique, ou drain à déplacer.`,
        details: [],
        cible: `element:${drain.ref}`, valeurMm: dc,
        lignes: g === "corriger" ? [{ code: "MO_DEPLACEMENT_DRAIN", libelle: "Main-d'œuvre : déplacer le drain de douche", quantite: HEURES_DEPLACEMENT_DRAIN, unite: "h", raison: `drain à ${enPo(dc)} du centre, si une base à drain central est choisie` }] : [],
      });
    }
    const loin = Math.max(...d.coins.map((c) => Math.hypot(c[0] - point[0], c[1] - point[1])));
    const h = hauteurPente(loin);
    const airePi2 = (d.largeurMm * d.profondeurMm) / (MM_PAR_PI * MM_PAR_PI);
    constats.push({
      id: `pente:${d.ref}`, domaine: "salle-de-bain", gravite: "ok",
      titre: "Pente vers le drain",
      phrase: `Douche en céramique : forme de pente de ${enPo(h)} au coin le plus loin du drain (1/4 po par pi sur ${enPo(Math.round(loin))})${drain ? "" : ", drain supposé au centre"}.`,
      details: [`Pente de 1/4 po par pi : repère usuel de membrane, à valider.`],
      cible: `element:${d.ref}`, valeurMm: h,
      lignes: [{ code: "FORME_PENTE_DOUCHE", libelle: "Forme de pente de douche (si céramique)", quantite: Math.round(airePi2 * 10) / 10, unite: "pi²", raison: `${nombre(airePi2, 1)} pi², ${enPo(h)} au plus loin` }],
    });
  }

  // ── Bain de 60 po dans l'alcôve ─────────────────────────────────────────────────────────────────
  for (const b of bains) {
    const alc = largeurAlcove(b, espace);
    if (!alc) { manquantes.push({ id: `bain:${b.ref}`, domaine: "salle-de-bain", cible: `element:${b.ref}`, message: "Bain : largeur de l'alcôve impossible à mesurer sur le plan (murs de côté non relevés)." }); continue; }
    const jeu = alc.largeurMm - LARGEUR_BAIN_MM;
    const gravite: Gravite = jeu < 0 ? "corriger" : jeu > JEU_BAIN_MAX_MM ? "surveiller" : "ok";
    const lignes: LigneProposee[] = gravite === "surveiller"
      ? [{ code: "FOURRURES_MUR", libelle: "Fourrure au bout du bain (combler le jeu)", quantite: Math.max(1, Math.ceil(b.profondeurMm / MM_PAR_PI)), unite: "pi lin.", raison: `jeu de ${enPo(jeu)} au bout d'un bain de 60 po` }]
      : [];
    constats.push({
      id: `bain60:${b.ref}`, domaine: "salle-de-bain", gravite,
      titre: "Bain de 60 po dans l'alcôve",
      phrase: gravite === "corriger"
        ? `Alcôve de ${enPo(alc.largeurMm)} : il manque ${enPo(-jeu)} pour un bain de 60 po (ouvrir un mur de côté ou bain plus court).`
        : gravite === "surveiller"
          ? `Alcôve de ${enPo(alc.largeurMm)} : un bain de 60 po laisse ${enPo(jeu)} de jeu à combler (fourrure au bout).`
          : `Alcôve de ${enPo(alc.largeurMm)} : un bain de 60 po entre${jeu < MARGE_JUSTESSE_MM ? " de justesse" : ""} (${enPo(jeu)} de jeu).`,
      details: [`Côtés mesurés depuis le milieu du bain : ${enPo(alc.gaucheMm)} et ${enPo(alc.droiteMm)}.`],
      cible: `element:${b.ref}`, valeurMm: jeu, lignes,
    });
  }

  return { constats, manquantes };
}
