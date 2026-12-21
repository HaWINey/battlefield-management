/**
 * Plan 2D coté d'une fiche de mesures → SVG (chaîne). PUR, sans dépendance :
 * le même SVG sert à l'écran, au PDF (react-pdf) et en PNG (sharp).
 *
 * Lecture des états :
 *   confirmée   → trait plein noir, « 321 cm »
 *   estimée     → pointillé ambre, « ~299 cm »
 *   non mesurée → pointillé gris, « ? » (dimensions schématiques)
 *
 * Le DÉBUT de chaque mur est marqué (point vert) — c'est le repère de toutes
 * les positions « depuis le début du mur ». Le mur en cours de saisie est
 * surligné, avec « Début » et une flèche dans le sens de parcours : une
 * position mesurée depuis le mauvais bout se voit immédiatement.
 */

import { calculerPlan, type EtatDessin, type PlanCalcule, type Point } from "./geometrie";
import type { FicheSaisie } from "./types";
import { mmEnTexte, type UniteAffichage } from "./unites";

export type RotationAffichage = 0 | 90 | 180 | 270;

export interface OptionsPlan {
  unite: UniteAffichage;
  /** Rotation d'affichage seulement (pour suivre l'orientation d'un croquis) — ne change rien aux données. */
  rotation?: RotationAffichage;
  murSelectionne?: string | null;
  elementSelectionne?: string | null;
  /** Variante : murs retirés, dessinés en pointillé rouge « retiré » (absent = plan de la pièce, inchangé). */
  mursRetires?: ReadonlySet<string>;
  /** Variante : éléments PROPOSÉS (pas des mesures), dessinés dans un 3e style distinct (absent = inchangé). */
  elementsProposes?: ReadonlySet<string>;
}

/** Style « proposé » : fuchsia, trait long — ni le noir (confirmée), ni l'ambre (estimée), ni le gris (non mesurée). */
export const COULEUR_PROPOSE = "#c026d3";
const FOND_PROPOSE = "#fae8ff";

const COULEUR: Record<EtatDessin, string> = {
  CONFIRMEE: "#111827",
  ESTIMEE: "#b45309",
  NON_MESUREE: "#9ca3af",
  SCHEMATIQUE: "#9ca3af",
};
const RANG: Record<EtatDessin, number> = { CONFIRMEE: 0, ESTIMEE: 1, NON_MESUREE: 2, SCHEMATIQUE: 2 };
const pire = (...e: EtatDessin[]): EtatDessin => e.reduce((a, b) => (RANG[b] > RANG[a] ? b : a), "CONFIRMEE" as EtatDessin);

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Cote d'un élément proposé : valeur telle quelle (ni « ~ » ni « confirmée ») ; inconnue → « ? ». */
function libellePropose(mm: number, etat: EtatDessin, unite: UniteAffichage): string {
  return etat === "SCHEMATIQUE" || etat === "NON_MESUREE" ? "?" : mmEnTexte(mm, unite);
}

function libelleCote(mm: number, etat: EtatDessin, unite: UniteAffichage): string {
  if (etat === "SCHEMATIQUE" || etat === "NON_MESUREE") return "?";
  return (etat === "ESTIMEE" ? "~" : "") + mmEnTexte(mm, unite);
}

export function rendrePlanSvg(fiche: FicheSaisie, options: OptionsPlan): string {
  return rendrePlanCalculeSvg(calculerPlan(fiche), options);
}

export function rendrePlanCalculeSvg(plan: PlanCalcule, options: OptionsPlan): string {
  const rot = options.rotation ?? 0;
  // Rotation horaire à l'écran (y vers le bas).
  const tourne = (p: Point): Point =>
    rot === 90 ? [-p[1], p[0]] : rot === 180 ? [-p[0], -p[1]] : rot === 270 ? [p[1], -p[0]] : [p[0], p[1]];

  const tous = [...plan.murs.flatMap((m) => [m.debut, m.fin]), ...plan.elements.flatMap((e) => e.coins)].map(tourne);
  if (!tous.length) tous.push([0, 0], [1000, 1000]);
  const minX = Math.min(...tous.map((p) => p[0])), maxX = Math.max(...tous.map((p) => p[0]));
  const minY = Math.min(...tous.map((p) => p[1])), maxY = Math.max(...tous.map((p) => p[1]));
  const taille = Math.max(maxX - minX, maxY - minY, 1000);
  const police = Math.min(220, Math.max(90, taille / 30));
  const marge = police * 7;
  const vb = [minX - marge, minY - marge, maxX - minX + 2 * marge, maxY - minY + 2 * marge + police * 2.5];
  // La légende (≈ 38 caractères + pastilles) ne doit jamais déborder : on élargit le cadre au besoin.
  const largeurLegende = police * (30 + (plan.elements.some((e) => options.elementsProposes?.has(e.ref)) ? 10 : 0));
  if (vb[2] < largeurLegende) { vb[0] -= (largeurLegende - vb[2]) / 2; vb[2] = largeurLegende; }
  const T = (p: Point) => { const q = tourne(p); return `${r1(q[0])},${r1(q[1])}`; };
  const TV = (p: Point): Point => tourne(p);
  const epMur = police * 0.55;
  const estPropose = (ref: string) => options.elementsProposes?.has(ref) ?? false;
  const tiretPropose = ` stroke-dasharray="${r1(police * 1.1)} ${r1(police * 0.25)}"`;
  const tiret = (etat: EtatDessin) =>
    etat === "ESTIMEE" ? ` stroke-dasharray="${r1(police * 0.6)} ${r1(police * 0.35)}"` : etat === "CONFIRMEE" ? "" : ` stroke-dasharray="${r1(police * 0.15)} ${r1(police * 0.3)}"`;

  const out: string[] = [];
  // Les textes sont dessinés APRÈS toutes les formes (jamais cachés par un meuble), avec un halo blanc.
  const textes: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.map(r1).join(" ")}" width="100%" font-family="Arial, Helvetica, sans-serif">`);
  out.push(`<rect x="${r1(vb[0])}" y="${r1(vb[1])}" width="${r1(vb[2])}" height="${r1(vb[3])}" fill="#ffffff"/>`);

  // Sol
  if (plan.murs.length) {
    out.push(`<polygon points="${plan.murs.map((m) => T(m.debut)).join(" ")}" fill="#f8fafc" stroke="none"/>`);
  }

  // Texte aligné sur un segment (reste lisible : jamais à l'envers).
  const texte = (p: Point, txt: string, opts: { couleur?: string; taille?: number; angle?: number; gras?: boolean } = {}) => {
    const q = TV(p);
    const a = opts.angle ?? 0;
    textes.push(
      `<text x="${r1(q[0])}" y="${r1(q[1])}" font-size="${r1(opts.taille ?? police)}" fill="${opts.couleur ?? "#111827"}" text-anchor="middle" dominant-baseline="central" paint-order="stroke" stroke="#ffffff" stroke-width="${r1(police * 0.22)}" stroke-linejoin="round"${opts.gras ? ' font-weight="bold"' : ""}${a ? ` transform="rotate(${a} ${r1(q[0])} ${r1(q[1])})"` : ""}>${esc(txt)}</text>`,
    );
  };
  const angleTexte = (a: Point, b: Point) => {
    const qa = TV(a), qb = TV(b);
    return Math.abs(qa[0] - qb[0]) < 1 ? -90 : 0;
  };

  // Cote : ligne décalée vers l'extérieur, traits d'extrémité, libellé.
  const cote = (a: Point, b: Point, ext: Point, decal: number, etat: EtatDessin, txt: string, propose = false) => {
    const a2: Point = [a[0] + ext[0] * decal, a[1] + ext[1] * decal];
    const b2: Point = [b[0] + ext[0] * decal, b[1] + ext[1] * decal];
    const c = propose ? COULEUR_PROPOSE : COULEUR[etat];
    const tic = police * 0.35;
    out.push(`<line x1="${T(a2).split(",")[0]}" y1="${T(a2).split(",")[1]}" x2="${T(b2).split(",")[0]}" y2="${T(b2).split(",")[1]}" stroke="${c}" stroke-width="${r1(police * 0.06)}"${propose ? tiretPropose : tiret(etat)}/>`);
    for (const p of [a2, b2]) {
      const p1: Point = [p[0] - ext[0] * tic, p[1] - ext[1] * tic], p2: Point = [p[0] + ext[0] * tic, p[1] + ext[1] * tic];
      out.push(`<line x1="${T(p1).split(",")[0]}" y1="${T(p1).split(",")[1]}" x2="${T(p2).split(",")[0]}" y2="${T(p2).split(",")[1]}" stroke="${c}" stroke-width="${r1(police * 0.06)}"/>`);
    }
    const mil: Point = [(a2[0] + b2[0]) / 2 + ext[0] * police * 0.75, (a2[1] + b2[1]) / 2 + ext[1] * police * 0.75];
    texte(mil, txt, { couleur: c, angle: angleTexte(a, b), taille: police * 0.9 });
  };

  // ── Murs ──
  for (const m of plan.murs) {
    const sel = options.murSelectionne === m.ref;
    if (options.mursRetires?.has(m.ref)) {
      // Retiré dans cette variante : pointillé rouge + mention, la cote (mesure de la pièce) reste.
      out.push(`<line x1="${T(m.debut).split(",")[0]}" y1="${T(m.debut).split(",")[1]}" x2="${T(m.fin).split(",")[0]}" y2="${T(m.fin).split(",")[1]}" stroke="#dc2626" stroke-width="${r1(epMur * 0.35)}" stroke-dasharray="${r1(police * 0.5)} ${r1(police * 0.35)}"/>`);
      const mil: Point = [(m.debut[0] + m.fin[0]) / 2 - m.normale[0] * police * 0.9, (m.debut[1] + m.fin[1]) / 2 - m.normale[1] * police * 0.9];
      texte(mil, "retiré", { couleur: "#dc2626", gras: true, taille: police * 0.75, angle: angleTexte(m.debut, m.fin) });
      continue;
    }
    // Sorte et statut du mur : à démolir en rouge pointillé, à construire en vert, limite ouverte en trait fin
    // pointillé, demi-mur plus mince, mur vitré en bleu. La cote reste la même.
    const special = m.statut === "A_DEMOLIR" ? { c: "#dc2626", k: 0.7, d: `${r1(epMur * 1.6)} ${r1(epMur)}`, mot: "à démolir" }
      : m.statut === "A_CONSTRUIRE" ? { c: "#16a34a", k: 1, d: "", mot: "à construire" }
      : m.genre === "OUVERT" ? { c: "#6b7280", k: 0.2, d: `${r1(epMur * 0.8)} ${r1(epMur * 0.8)}`, mot: "ouvert" }
      : m.genre === "DEMI" ? { c: COULEUR[m.etat], k: 0.5, d: "", mot: "demi-mur" }
      : m.genre === "NAIN" ? { c: COULEUR[m.etat], k: 0.7, d: "", mot: "mur nain" }
      : m.genre === "VITRE" ? { c: "#0ea5e9", k: 0.5, d: "", mot: "vitré" } : null;
    const c = sel ? "#2563eb" : special?.c ?? COULEUR[m.etat];
    const dash = special ? (special.d ? ` stroke-dasharray="${special.d}"` : "") : tiret(m.etat);
    if (m.flecheMm) {
      // Mur courbe : arc passant par les deux bouts, sommet à la flèche (côté extérieur si elle est positive).
      const sommet: Point = [(m.debut[0] + m.fin[0]) / 2 - m.normale[0] * m.flecheMm * 2, (m.debut[1] + m.fin[1]) / 2 - m.normale[1] * m.flecheMm * 2];
      out.push(`<path d="M ${T(m.debut).replace(",", " ")} Q ${T(sommet).replace(",", " ")} ${T(m.fin).replace(",", " ")}" fill="none" stroke="${c}" stroke-width="${r1((sel ? epMur * 1.7 : epMur) * (special?.k ?? 1))}" stroke-linecap="round"${dash}/>`);
      const lab: Point = [(m.debut[0] + m.fin[0]) / 2 + m.normale[0] * police * 0.9, (m.debut[1] + m.fin[1]) / 2 + m.normale[1] * police * 0.9];
      if (!special) texte(lab, "courbe", { couleur: c, gras: true, taille: police * 0.7, angle: angleTexte(m.debut, m.fin) });
    } else
    out.push(`<line x1="${T(m.debut).split(",")[0]}" y1="${T(m.debut).split(",")[1]}" x2="${T(m.fin).split(",")[0]}" y2="${T(m.fin).split(",")[1]}" stroke="${c}" stroke-width="${r1((sel ? epMur * 1.7 : epMur) * (special?.k ?? 1))}" stroke-linecap="${special?.d ? "butt" : "square"}"${dash}/>`);
    if (special) {
      const mil: Point = [(m.debut[0] + m.fin[0]) / 2 + m.normale[0] * police * 0.9, (m.debut[1] + m.fin[1]) / 2 + m.normale[1] * police * 0.9];
      texte(mil, special.mot, { couleur: special.c, gras: true, taille: police * 0.7, angle: angleTexte(m.debut, m.fin) });
    }
  }

  // ── Éléments posés dans le mur (fenêtre, porte, ouverture…) ──
  for (const e of plan.elements.filter((x) => x.deMur)) {
    const [a, b] = e.coins;
    const sel = options.elementSelectionne === e.ref;
    const [x1, y1] = T(a).split(","), [x2, y2] = T(b).split(",");
    if (e.type === "OUVERTURE") {
      out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#ffffff" stroke-width="${r1(epMur * 1.2)}"/>`);
    } else {
      const coul = e.type === "FENETRE" ? "#0ea5e9" : e.type === "PORTE" ? "#92400e" : "#7c3aed";
      out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#ffffff" stroke-width="${r1(epMur * 1.1)}"/>`);
      out.push(estPropose(e.ref)
        ? `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${sel ? "#2563eb" : COULEUR_PROPOSE}" stroke-width="${r1(epMur * 0.45)}"${tiretPropose}/>`
        : `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${sel ? "#2563eb" : coul}" stroke-width="${r1(epMur * 0.45)}"${tiret(pire(e.etatPosition, e.etatLargeur))}/>`);
    }
    const mur = plan.murs.find((m) => m.ref === e.murRef)!;
    const mil: Point = [(a[0] + b[0]) / 2 + mur.normale[0] * police * 0.9, (a[1] + b[1]) / 2 + mur.normale[1] * police * 0.9];
    texte(mil, e.court, { taille: police * 0.7, couleur: estPropose(e.ref) ? COULEUR_PROPOSE : "#374151", angle: angleTexte(a, b) });
  }

  // ── Meubles et appareils ──
  for (const e of plan.elements.filter((x) => !x.deMur)) {
    const sel = options.elementSelectionne === e.ref;
    // Le contour reflète aussi la profondeur : non mesurée → trait gris (dimension type).
    const etat = pire(e.etatPosition, e.etatLargeur, e.etatProfondeur);
    const propose = estPropose(e.ref);
    const fond = e.enHauteur ? "none" : propose ? FOND_PROPOSE : e.type === "RADIATEUR" ? "#fecaca" : ["BAIN", "DOUCHE", "VANITE", "TOILETTE", "EVIER"].includes(e.type) ? "#e0f2fe" : "#f3f4f6";
    const trait = sel ? "#2563eb" : propose ? COULEUR_PROPOSE : COULEUR[etat];
    out.push(`<polygon points="${e.coins.map(T).join(" ")}" fill="${fond}" stroke="${trait}" stroke-width="${r1(police * (sel ? 0.12 : propose ? 0.09 : 0.06))}"${e.enHauteur ? ` stroke-dasharray="${r1(police * 0.3)} ${r1(police * 0.2)}"` : propose ? tiretPropose : tiret(etat)}/>`);
    const larg = e.etatLargeur === "SCHEMATIQUE" ? "" : ` ${propose ? libellePropose(e.largeurMm, e.etatLargeur, options.unite) : libelleCote(e.largeurMm, e.etatLargeur, options.unite)}`;
    // En hauteur (hotte, armoire haute) : libellé contre le mur, pour ne pas couvrir le meuble dessous.
    const [a, b, c, d] = e.coins;
    const lieu: Point = e.enHauteur
      ? [(a[0] + b[0]) / 2 + (d[0] - a[0]) * 0.22, (a[1] + b[1]) / 2 + (d[1] - a[1]) * 0.22]
      : [(a[0] + b[0] + c[0] + d[0]) / 4, (a[1] + b[1] + c[1] + d[1]) / 4];
    texte(lieu, e.court + larg, { taille: police * 0.62, couleur: propose ? COULEUR_PROPOSE : "#374151" });
  }

  // ── Cotes des murs (1re rangée) et chaîne des ouvertures (2e rangée) ──
  for (const m of plan.murs) {
    const ext: Point = [-m.normale[0], -m.normale[1]];
    cote(m.debut, m.fin, ext, police * 2.2, m.etat, libelleCote(m.longueurMm, m.etat, options.unite));

    const surMur = plan.elements.filter((e) => e.murRef === m.ref && e.deMur && e.etatPosition !== "SCHEMATIQUE")
      .sort((a, b) => a.positionMm - b.positionMm);
    if (!surMur.length) continue;
    let curseur = 0;
    let etatCurseur: EtatDessin = "CONFIRMEE";
    const P = (d: number): Point => [m.debut[0] + m.sens[0] * d, m.debut[1] + m.sens[1] * d];
    for (const e of surMur) {
      // Élément proposé : sa position et sa largeur sont proposées, pas mesurées.
      const pr = estPropose(e.ref);
      const lib = (mm: number, et: EtatDessin) => (pr ? libellePropose(mm, et, options.unite) : libelleCote(mm, et, options.unite));
      if (e.positionMm > curseur) cote(P(curseur), P(e.positionMm), ext, police * 4.4, pire(etatCurseur, e.etatPosition), lib(e.positionMm - curseur, pire(etatCurseur, e.etatPosition)), pr);
      cote(P(e.positionMm), P(e.positionMm + e.largeurMm), ext, police * 4.4, e.etatLargeur, lib(e.largeurMm, e.etatLargeur), pr);
      curseur = e.positionMm + e.largeurMm;
      etatCurseur = pire(e.etatPosition, e.etatLargeur);
    }
    if (curseur < m.longueurMm) cote(P(curseur), P(m.longueurMm), ext, police * 4.4, pire(etatCurseur, m.etat), libelleCote(m.longueurMm - curseur, pire(etatCurseur, m.etat), options.unite));
  }

  // ── Repères de début de mur + numéros ──
  for (const m of plan.murs) {
    const sel = options.murSelectionne === m.ref;
    const k = police * 1.1;
    const pDebut: Point = [m.debut[0] + m.sens[0] * k + m.normale[0] * k, m.debut[1] + m.sens[1] * k + m.normale[1] * k];
    const q = TV(pDebut);
    out.push(`<circle cx="${r1(q[0])}" cy="${r1(q[1])}" r="${r1(police * (sel ? 0.42 : 0.22))}" fill="#16a34a"/>`);
    const mil: Point = [(m.debut[0] + m.fin[0]) / 2 + m.normale[0] * police * 1.6, (m.debut[1] + m.fin[1]) / 2 + m.normale[1] * police * 1.6];
    const qm = TV(mil);
    out.push(`<circle cx="${r1(qm[0])}" cy="${r1(qm[1])}" r="${r1(police * 0.62)}" fill="${sel ? "#2563eb" : "#ffffff"}" stroke="${sel ? "#2563eb" : "#6b7280"}" stroke-width="${r1(police * 0.06)}"/>`);
    texte(mil, String(m.index + 1), { taille: police * 0.75, couleur: sel ? "#ffffff" : "#374151", gras: true });
    if (sel) {
      // « Début » + flèche dans le sens de parcours.
      const lab: Point = [pDebut[0] + m.sens[0] * police * 4.6, pDebut[1] + m.sens[1] * police * 4.6];
      texte(lab, "Début", { couleur: "#16a34a", gras: true, taille: police * 0.8 });
      const f0: Point = [pDebut[0] + m.sens[0] * police * 0.8, pDebut[1] + m.sens[1] * police * 0.8];
      const f1: Point = [pDebut[0] + m.sens[0] * police * 3, pDebut[1] + m.sens[1] * police * 3];
      const ail = police * 0.45;
      const g1: Point = [f1[0] - m.sens[0] * ail + m.normale[0] * ail, f1[1] - m.sens[1] * ail + m.normale[1] * ail];
      const g2: Point = [f1[0] - m.sens[0] * ail - m.normale[0] * ail, f1[1] - m.sens[1] * ail - m.normale[1] * ail];
      out.push(`<polyline points="${T(f0)} ${T(f1)}" fill="none" stroke="#16a34a" stroke-width="${r1(police * 0.12)}"/>`);
      out.push(`<polygon points="${T(f1)} ${T(g1)} ${T(g2)}" fill="#16a34a"/>`);
    }
  }

  out.push(...textes);

  // ── Légende ──
  const ly = vb[1] + vb[3] - police * 1.4;
  let lx = vb[0] + police;
  const legende: [EtatDessin, string][] = [["CONFIRMEE", "confirmée"], ["ESTIMEE", "~ estimée"], ["SCHEMATIQUE", "? non mesurée"]];
  for (const [etat, txt] of legende) {
    out.push(`<line x1="${r1(lx)}" y1="${r1(ly)}" x2="${r1(lx + police * 2)}" y2="${r1(ly)}" stroke="${COULEUR[etat]}" stroke-width="${r1(police * 0.25)}"${tiret(etat)}/>`);
    out.push(`<text x="${r1(lx + police * 2.4)}" y="${r1(ly)}" font-size="${r1(police * 0.8)}" fill="#374151" dominant-baseline="central">${esc(txt)}</text>`);
    lx += police * (3 + txt.length * 0.55);
  }
  if (plan.elements.some((e) => estPropose(e.ref))) {
    out.push(`<line x1="${r1(lx)}" y1="${r1(ly)}" x2="${r1(lx + police * 2)}" y2="${r1(ly)}" stroke="${COULEUR_PROPOSE}" stroke-width="${r1(police * 0.25)}"${tiretPropose}/>`);
    out.push(`<text x="${r1(lx + police * 2.4)}" y="${r1(ly)}" font-size="${r1(police * 0.8)}" fill="${COULEUR_PROPOSE}" dominant-baseline="central">proposé</text>`);
    lx += police * (3 + "proposé".length * 0.55);
  }
  out.push(`<circle cx="${r1(lx + police * 0.3)}" cy="${r1(ly)}" r="${r1(police * 0.25)}" fill="#16a34a"/>`);
  out.push(`<text x="${r1(lx + police * 0.9)}" y="${r1(ly)}" font-size="${r1(police * 0.8)}" fill="#374151" dominant-baseline="central">début du mur</text>`);

  out.push("</svg>");
  return out.join("");
}
