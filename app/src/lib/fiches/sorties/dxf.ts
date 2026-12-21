/**
 * Export DXF (ASCII, AutoCAD R12 / AC1009) du plan d'une fiche — module PUR. Plan mesures-reekon, § 12.
 *
 * Lisible par AutoCAD, LibreCAD, DraftSight, QCAD, SketchUp (import). Unités : millimètres ($INSUNITS = 4).
 * Calques : MURS (LINE, ARC pour un mur courbe), OUVERTURES (portes, fenêtres, passages : seuil et tableaux),
 * ELEMENTS (rectangles des armoires, appareils, obstacles), COTES (cotes DESSINÉES : ligne de cote, traits de rappel,
 * texte), TEXTES (nom des murs, des éléments, titre).
 *
 * Pourquoi des cotes dessinées et non des entités DIMENSION : une DIMENSION R12 renvoie à un bloc anonyme (*Dn) que
 * le fichier doit contenir ; sans lui, AutoCAD l'affiche vide ou refuse le fichier. Des lignes et des textes passent
 * partout, sans surprise. La géométrie vient de calculerPlan (même plan que l'écran et le PDF). Axe Y inversé : le
 * plan a Y vers le SUD (écran), le DXF Y vers le haut.
 */

import { calculerPlan, type MurCalcule, type PlanCalcule, type Point } from "../geometrie";
import { arcDeMur } from "../forme";
import type { FicheSaisie } from "../types";

export const CALQUES = { MURS: 7, OUVERTURES: 5, ELEMENTS: 3, COTES: 1, TEXTES: 8 } as const; // couleurs ACI
export type Calque = keyof typeof CALQUES;

export interface OptionsDxf {
  /** Distance de la ligne de cote au mur (mm). Défaut : 400. */
  decalageCoteMm?: number;
  /** Hauteur du texte des cotes (mm, à l'échelle du plan). Défaut : 100. */
  texteMm?: number;
  /** Titre écrit sous le plan (défaut : nom de la fiche). Passer un titre neutre pour un plan sans client. */
  titre?: string;
}

const f = (n: number) => (Math.round(n * 1000) / 1000).toString();
/** Texte DXF R12 : ASCII ; les accents passent en \U+XXXX (lu par AutoCAD et LibreCAD). */
export function texteDxf(s: string): string {
  return [...s.replace(/[\r\n]+/g, " ")].map((c) => (c.charCodeAt(0) < 128 ? c : `\\U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`)).join("");
}

class Ecrivain {
  lignes: string[] = [];
  paire(code: number, valeur: string | number) { this.lignes.push(String(code), typeof valeur === "number" ? f(valeur) : valeur); }
  ligne(calque: Calque, a: Point, b: Point) {
    this.paire(0, "LINE"); this.paire(8, calque);
    this.paire(10, a[0]); this.paire(20, -a[1]); this.paire(30, 0);
    this.paire(11, b[0]); this.paire(21, -b[1]); this.paire(31, 0);
  }
  /** Arc en coordonnées DXF (Y déjà inversé), angles en degrés, sens antihoraire. */
  arc(calque: Calque, centre: Point, rayon: number, deDeg: number, aDeg: number) {
    this.paire(0, "ARC"); this.paire(8, calque);
    this.paire(10, centre[0]); this.paire(20, centre[1]); this.paire(30, 0);
    this.paire(40, rayon); this.paire(50, deDeg); this.paire(51, aDeg);
  }
  /** Texte centré au point (plan, Y vers le sud), angle en degrés (DXF). */
  texte(calque: Calque, p: Point, hauteur: number, valeur: string, angleDeg = 0) {
    this.paire(0, "TEXT"); this.paire(8, calque);
    this.paire(10, p[0]); this.paire(20, -p[1]); this.paire(30, 0);
    this.paire(40, hauteur); this.paire(1, texteDxf(valeur));
    if (angleDeg) this.paire(50, angleDeg);
    this.paire(72, 1); this.paire(73, 2); // centré horizontalement et verticalement
    this.paire(11, p[0]); this.paire(21, -p[1]); this.paire(31, 0);
  }
  rectangle(calque: Calque, c: [Point, Point, Point, Point]) {
    for (let i = 0; i < 4; i++) this.ligne(calque, c[i], c[(i + 1) % 4]);
  }
}

const ajoute = (p: Point, v: Point, k: number): Point => [p[0] + v[0] * k, p[1] + v[1] * k];

/** Angle de lecture d'un texte le long d'un mur, ramené entre −90 et 90 (jamais à l'envers). */
function angleLisible(m: MurCalcule): number {
  let a = (Math.atan2(-m.sens[1], m.sens[0]) * 180) / Math.PI;
  if (a > 90) a -= 180;
  if (a <= -90) a += 180;
  return Math.round(a * 100) / 100;
}

/** Mur courbe : centre, rayon et angles (DXF) d'un arc qui passe par le début, la fin et le sommet de la flèche. */
export function arcDuMur(m: MurCalcule): { centre: Point; rayon: number; de: number; a: number } | null {
  if (!m.flecheMm) return null;
  const corde = Math.hypot(m.fin[0] - m.debut[0], m.fin[1] - m.debut[1]);
  const s = Math.min(Math.abs(m.flecheMm), corde / 2);
  const { rayonMm } = arcDeMur(corde, s);
  if (!rayonMm) return null;
  const milieu: Point = [(m.debut[0] + m.fin[0]) / 2, (m.debut[1] + m.fin[1]) / 2];
  // Flèche positive = bombé vers l'EXTÉRIEUR (à l'opposé de la normale intérieure) : le centre est du côté intérieur.
  const versCentre = m.flecheMm > 0 ? m.normale : ([-m.normale[0], -m.normale[1]] as Point);
  const sommet = ajoute(milieu, versCentre, -s);
  const centre = ajoute(sommet, versCentre, rayonMm);
  const dxf = (p: Point): Point => [p[0], -p[1]];
  const c = dxf(centre);
  const ang = (p: Point) => { const q = dxf(p); return ((Math.atan2(q[1] - c[1], q[0] - c[0]) * 180) / Math.PI + 360) % 360; };
  const a1 = ang(m.debut), a2 = ang(m.fin), as = ang(sommet);
  // L'arc DXF va dans le sens antihoraire de `de` à `a` : on choisit le sens qui passe par le sommet.
  const dans = (x: number, de: number, a: number) => ((x - de + 360) % 360) <= ((a - de + 360) % 360);
  const [de, a] = dans(as, a1, a2) ? [a1, a2] : [a2, a1];
  return { centre: c, rayon: rayonMm, de: Math.round(de * 1000) / 1000, a: Math.round(a * 1000) / 1000 };
}

function entete(w: Ecrivain, plan: PlanCalcule) {
  const { minX, minY, maxX, maxY } = plan.bornes;
  w.paire(0, "SECTION"); w.paire(2, "HEADER");
  w.paire(9, "$ACADVER"); w.paire(1, "AC1009");
  w.paire(9, "$INSUNITS"); w.paire(70, "4");
  w.paire(9, "$MEASUREMENT"); w.paire(70, "1");
  w.paire(9, "$EXTMIN"); w.paire(10, minX - 1000); w.paire(20, -maxY - 1000); w.paire(30, 0);
  w.paire(9, "$EXTMAX"); w.paire(10, maxX + 1000); w.paire(20, -minY + 1000); w.paire(30, 0);
  w.paire(0, "ENDSEC");
  w.paire(0, "SECTION"); w.paire(2, "TABLES");
  w.paire(0, "TABLE"); w.paire(2, "LTYPE"); w.paire(70, "1");
  w.paire(0, "LTYPE"); w.paire(2, "CONTINUOUS"); w.paire(70, "0"); w.paire(3, "Solid line"); w.paire(72, "65"); w.paire(73, "0"); w.paire(40, 0);
  w.paire(0, "ENDTAB");
  w.paire(0, "TABLE"); w.paire(2, "LAYER"); w.paire(70, String(Object.keys(CALQUES).length));
  for (const [nom, couleur] of Object.entries(CALQUES)) {
    w.paire(0, "LAYER"); w.paire(2, nom); w.paire(70, "0"); w.paire(62, String(couleur)); w.paire(6, "CONTINUOUS");
  }
  w.paire(0, "ENDTAB");
  w.paire(0, "ENDSEC");
}

/** Plan de la fiche → texte DXF (fin de ligne CRLF, comme AutoCAD). */
export function exporterDxf(fiche: FicheSaisie, o: OptionsDxf = {}, plan: PlanCalcule = calculerPlan(fiche)): string {
  const dec = o.decalageCoteMm ?? 400;
  const ht = o.texteMm ?? 100;
  const w = new Ecrivain();
  entete(w, plan);
  w.paire(0, "SECTION"); w.paire(2, "ENTITIES");

  for (const m of plan.murs) {
    // Une limite ouverte (aire ouverte) n'est pas un mur : on la laisse sur le plan des cotes seulement.
    if (m.genre !== "OUVERT") {
      const arc = arcDuMur(m);
      if (arc) w.arc("MURS", arc.centre, arc.rayon, arc.de, arc.a);
      else w.ligne("MURS", m.debut, m.fin);
    }
    // Nom du mur, à l'intérieur de la pièce.
    const milieu: Point = [(m.debut[0] + m.fin[0]) / 2, (m.debut[1] + m.fin[1]) / 2];
    w.texte("TEXTES", ajoute(milieu, m.normale, ht * 2.5), ht * 0.8, `Mur ${m.index + 1}`, angleLisible(m));
    // Cote à l'extérieur : traits de rappel, ligne de cote, petits traits obliques aux bouts, valeur.
    if (m.etat === "SCHEMATIQUE" || m.etat === "NON_MESUREE") continue;
    const ext: Point = [-m.normale[0], -m.normale[1]];
    const a = ajoute(m.debut, ext, dec), b = ajoute(m.fin, ext, dec);
    w.ligne("COTES", ajoute(m.debut, ext, dec * 0.2), ajoute(m.debut, ext, dec * 1.15));
    w.ligne("COTES", ajoute(m.fin, ext, dec * 0.2), ajoute(m.fin, ext, dec * 1.15));
    w.ligne("COTES", a, b);
    const oblique: Point = [(m.sens[0] + ext[0]) * 0.7071, (m.sens[1] + ext[1]) * 0.7071];
    for (const p of [a, b]) w.ligne("COTES", ajoute(p, oblique, -ht * 0.6), ajoute(p, oblique, ht * 0.6));
    const valeur = `${m.etat === "ESTIMEE" ? "~" : ""}${Math.round(m.longueurMm)}`;
    w.texte("COTES", ajoute([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ext, ht * 0.9), ht, valeur, angleLisible(m));
  }

  for (const e of plan.elements) {
    if (e.deMur) {
      // Ouverture ou service dans le mur : seuil le long du mur et deux tableaux perpendiculaires (épaisseur dessinée 150 mm).
      const mur = plan.murs.find((x) => x.ref === e.murRef);
      if (!mur) continue;
      const [p0, p1] = [e.coins[0], e.coins[1]];
      const calque: "OUVERTURES" | "ELEMENTS" = e.type === "PORTE" || e.type === "FENETRE" || e.type === "OUVERTURE" ? "OUVERTURES" : "ELEMENTS";
      const ext: Point = [-mur.normale[0], -mur.normale[1]];
      w.ligne(calque, p0, p1);
      w.ligne(calque, p0, ajoute(p0, ext, 150));
      w.ligne(calque, p1, ajoute(p1, ext, 150));
      w.ligne(calque, ajoute(p0, ext, 150), ajoute(p1, ext, 150));
      if (calque === "OUVERTURES" && e.etatLargeur !== "SCHEMATIQUE" && e.etatLargeur !== "NON_MESUREE") {
        const milieu: Point = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
        w.texte("COTES", ajoute(milieu, mur.normale, ht * 1.2), ht * 0.8, `${e.etatLargeur === "ESTIMEE" ? "~" : ""}${Math.round(e.largeurMm)}`, angleLisible(mur));
      }
      w.texte("TEXTES", ajoute([(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2], ext, 150 + ht), ht * 0.7, e.court, angleLisible(mur));
      continue;
    }
    w.rectangle("ELEMENTS", e.coins);
    const c: Point = [(e.coins[0][0] + e.coins[2][0]) / 2, (e.coins[0][1] + e.coins[2][1]) / 2];
    w.texte("TEXTES", c, ht * 0.8, e.court);
  }

  const { minX, maxX, maxY } = plan.bornes;
  w.texte("TEXTES", [(minX + maxX) / 2, maxY + dec * 2.5], ht * 1.6, o.titre ?? fiche.nom);
  w.paire(0, "ENDSEC");
  w.paire(0, "EOF");
  return w.lignes.join("\r\n") + "\r\n";
}
