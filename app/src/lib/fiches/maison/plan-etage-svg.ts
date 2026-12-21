/**
 * Plan de maison — rendu SVG (chaîne) d'un étage (plan mesures-reekon, § 8). PUR, sans dépendance :
 * le même SVG sert à l'écran (éditeur), à l'export et plus tard au PDF / PNG (plan-png.ts).
 *
 * Dessine : les pièces (nom et aire), les murs avec leur épaisseur (vers l'extérieur de chaque pièce),
 * les portes, fenêtres et ouvertures, les murs à démolir en rouge pointillé et à construire en vert,
 * les cotes extérieures, une échelle graphique et, au besoin, le nord.
 * Modes : « avant » (existants + à démolir), « après » (existants + à construire), « superposé » (tout).
 * Couleurs et classes CSS paramétrables (classes `pm-…` sur chaque forme).
 */

import { mmEnTexte, type UniteAffichage } from "../unites";
import { MM2_PAR_PI2, bornesDe, fois, moins, plus, type Bornes, type Point } from "./commun";
import type { EtageAnalyse, GraviteConstat, MurPlace, OuverturePlacee } from "./assemblage";
import { LIBELLE_MODE_VUE, styleDansVue, type ModeVue, type StyleTrait } from "./avant-apres";

export interface CouleursPlanEtage {
  fond: string;
  fondPiece: string;
  fondPieceSelection: string;
  contourPiece: string;
  mur: string;
  murDemolir: string;
  fondDemolir: string;
  murConstruire: string;
  fondConstruire: string;
  porte: string;
  fenetre: string;
  texte: string;
  texteDiscret: string;
  cote: string;
  erreur: string;
  avertissement: string;
}

export const COULEURS_PLAN_ETAGE: CouleursPlanEtage = {
  fond: "#ffffff",
  fondPiece: "#f8fafc",
  fondPieceSelection: "#dbeafe",
  contourPiece: "#cbd5e1",
  mur: "#374151",
  murDemolir: "#dc2626",
  fondDemolir: "#fee2e2",
  murConstruire: "#16a34a",
  fondConstruire: "#bbf7d0",
  porte: "#92400e",
  fenetre: "#0ea5e9",
  texte: "#111827",
  texteDiscret: "#4b5563",
  cote: "#374151",
  erreur: "#dc2626",
  avertissement: "#d97706",
};

export interface MarquePlan { lieu: Point; gravite: GraviteConstat }

export interface OptionsPlanEtage {
  unite: UniteAffichage;
  mode: ModeVue;
  couleurs?: Partial<CouleursPlanEtage>;
  /** Préfixe des classes CSS (défaut « pm »). Chaîne vide = aucune classe. */
  prefixeClasse?: string;
  /** Nord : angle en degrés de la flèche (0 = haut de la page, sens horaire) ; null / absent = pas de nord. */
  nordDeg?: number | null;
  /** Échelle graphique (défaut : oui). */
  echelle?: boolean;
  /** Cotes extérieures (défaut : oui). */
  cotes?: boolean;
  /** Titre en haut à gauche (ex. « Rez-de-chaussée — après »). */
  titre?: string | null;
  /** Cadre imposé (mm) : l'éditeur le garde fixe pendant qu'on déplace une pièce. */
  cadre?: Bornes;
  /** Ajoute data-piece="<id>" sur chaque pièce (éditeur). */
  interactif?: boolean;
  pieceSelectionnee?: string | null;
  /** Repères d'incohérence (pastille « ! »). */
  marques?: MarquePlan[];
  /** Largeur de l'attribut width (défaut 100 %). */
  largeur?: string;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const r1 = (v: number) => Math.round(v * 10) / 10;
const pts = (p: Point[]) => p.map((q) => `${r1(q[0])},${r1(q[1])}`).join(" ");

/** Bornes de tout ce qui est dessiné d'un étage (pièces et murs), sans marge. */
export function bornesEtage(analyse: EtageAnalyse): Bornes {
  const tous: Point[] = [];
  for (const p of analyse.pieces) {
    tous.push(...p.contour);
    for (const m of p.murs) tous.push(plus(m.a, fois(m.nExt, m.epaisseurMm)), plus(m.b, fois(m.nExt, m.epaisseurMm)));
  }
  if (!tous.length) return { minX: 0, minY: 0, maxX: 4000, maxY: 3000 };
  return bornesDe(tous);
}

/** Taille de police (mm) adaptée à l'étage. */
export function policePour(b: Bornes): number {
  const taille = Math.max(b.maxX - b.minX, b.maxY - b.minY, 2000);
  return Math.min(260, Math.max(80, taille / 45));
}

/** Cadre conseillé (avec la place des cotes, de l'échelle et de la légende). */
export function cadreEtage(analyse: EtageAnalyse): Bornes {
  const b = bornesEtage(analyse);
  const police = policePour(b);
  const marge = police * 6;
  return { minX: b.minX - marge, minY: b.minY - marge, maxX: b.maxX + marge, maxY: b.maxY + marge + police * 3 };
}

function texteAire(mm2: number): string {
  const m2 = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 1 }).format(mm2 / 1e6);
  return `${m2} m² · ${Math.round(mm2 / MM2_PAR_PI2)} pi²`;
}

/** Longueur ronde pour l'échelle graphique, au plus `max` mm. */
function longueurEchelle(max: number, unite: UniteAffichage): { mm: number; texte: string } {
  if (unite === "po") {
    const pieds = [1, 2, 5, 10, 20, 50].filter((p) => p * 304.8 <= max).pop() ?? 1;
    return { mm: pieds * 304.8, texte: `${pieds} pi` };
  }
  const m = [0.5, 1, 2, 5, 10, 20].filter((v) => v * 1000 <= max).pop() ?? 0.5;
  return { mm: m * 1000, texte: `${new Intl.NumberFormat("fr-CA").format(m)} m` };
}

export function rendrePlanEtageSvg(analyse: EtageAnalyse, options: OptionsPlanEtage): string {
  const C: CouleursPlanEtage = { ...COULEURS_PLAN_ETAGE, ...options.couleurs };
  const pre = options.prefixeClasse ?? "pm";
  const cl = (...noms: string[]) => (pre ? ` class="${noms.map((n) => `${pre}-${n}`).join(" ")}"` : "");
  const contenu = bornesEtage(analyse);
  const police = policePour(contenu);
  const cadre = options.cadre ?? cadreEtage(analyse);
  const vb = [cadre.minX, cadre.minY, cadre.maxX - cadre.minX, cadre.maxY - cadre.minY];
  const out: string[] = [];
  const textes: string[] = [];
  const texte = (p: Point, t: string, o: { taille?: number; couleur?: string; gras?: boolean; angle?: number; ancre?: "start" | "middle" | "end"; classe?: string } = {}) => {
    const a = o.angle ?? 0;
    textes.push(
      `<text${cl(o.classe ?? "texte")} x="${r1(p[0])}" y="${r1(p[1])}" font-size="${r1(o.taille ?? police)}" fill="${o.couleur ?? C.texte}" text-anchor="${o.ancre ?? "middle"}" dominant-baseline="central" paint-order="stroke" stroke="${C.fond}" stroke-width="${r1(police * 0.2)}" stroke-linejoin="round"${o.gras ? ' font-weight="bold"' : ""}${a ? ` transform="rotate(${r1(a)} ${r1(p[0])} ${r1(p[1])})"` : ""}>${esc(t)}</text>`,
    );
  };
  const ligne = (a: Point, b: Point, couleur: string, epaisseur: number, extra = "", classe = "trait") =>
    out.push(`<line${cl(classe)} x1="${r1(a[0])}" y1="${r1(a[1])}" x2="${r1(b[0])}" y2="${r1(b[1])}" stroke="${couleur}" stroke-width="${r1(epaisseur)}"${extra}/>`);
  const lisible = (u: Point) => { let a = (Math.atan2(u[1], u[0]) * 180) / Math.PI; if (a > 90) a -= 180; if (a < -90) a += 180; return a; };

  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.map(r1).join(" ")}" width="${options.largeur ?? "100%"}" font-family="Arial, Helvetica, sans-serif">`);
  out.push(`<rect${cl("fond")} x="${r1(vb[0])}" y="${r1(vb[1])}" width="${r1(vb[2])}" height="${r1(vb[3])}" fill="${C.fond}"/>`);

  // ── Pièces (sols) ──
  for (const p of analyse.pieces) {
    if (p.contour.length < 3) continue;
    const sel = options.pieceSelectionnee === p.id;
    out.push(`<polygon${cl("piece", ...(sel ? ["piece-choisie"] : []))}${options.interactif ? ` data-piece="${esc(p.id)}"` : ""} points="${pts(p.contour)}" fill="${sel ? C.fondPieceSelection : C.fondPiece}" stroke="${C.contourPiece}" stroke-width="${r1(police * 0.04)}"${options.interactif ? ' style="cursor:grab"' : ""}/>`);
  }

  // ── Murs ──
  const styleMur = (m: MurPlace): StyleTrait | null => styleDansVue(m.statut, options.mode);
  const quad = (m: { a: Point; b: Point; nExt: Point }, a: Point, b: Point, t: number): Point[] => [a, b, plus(b, fois(m.nExt, t)), plus(a, fois(m.nExt, t))];
  for (const p of analyse.pieces) {
    for (const m of p.murs) {
      const st = styleMur(m);
      if (!st) continue;
      if (m.genre === "OUVERT") {
        ligne(m.a, m.b, C.texteDiscret, police * 0.05, ` stroke-dasharray="${r1(police * 0.4)} ${r1(police * 0.3)}"`, "limite-ouverte");
        continue;
      }
      const t = Math.max(m.epaisseurMm, police * 0.15);
      const forme = quad(m, m.a, m.b, t);
      if (st === "existant") out.push(`<polygon${cl("mur")} points="${pts(forme)}" fill="${m.genre === "VITRE" ? C.fenetre : C.mur}" stroke="${m.genre === "VITRE" ? C.fenetre : C.mur}" stroke-width="${r1(police * 0.02)}"${m.genre === "DEMI" || m.genre === "NAIN" ? ' fill-opacity="0.45"' : ""}/>`);
      else if (st === "demolir") out.push(`<polygon${cl("mur", "mur-demolir")} points="${pts(forme)}" fill="${C.fondDemolir}" stroke="${C.murDemolir}" stroke-width="${r1(police * 0.08)}" stroke-dasharray="${r1(police * 0.35)} ${r1(police * 0.25)}"/>`);
      else out.push(`<polygon${cl("mur", "mur-construire")} points="${pts(forme)}" fill="${C.fondConstruire}" stroke="${C.murConstruire}" stroke-width="${r1(police * 0.08)}"/>`);
    }
  }

  // ── Portes, fenêtres, ouvertures ──
  const murDe = (o: OuverturePlacee) => analyse.pieces.find((p) => p.id === o.pieceId)?.murs.find((m) => m.ref === o.murRef);
  for (const p of analyse.pieces) {
    for (const o of p.ouvertures) {
      const m = murDe(o);
      if (!m || !styleMur(m) || m.genre === "OUVERT") continue;
      // Statut propre de l'ouverture, sinon celui de son mur (dans un mur neuf : percée ; dans un mur démoli : part avec lui).
      const statut = o.statut ?? m.statut;
      const st = styleDansVue(statut, options.mode);
      if (!st) continue; // ouverture pas encore percée (avant) ou déjà bouchée (après) : le mur reste plein
      const t = Math.max(m.epaisseurMm, police * 0.15);
      // Trou dans le mur (un peu plus large que le mur pour couvrir le trait).
      const marge = police * 0.03;
      const trou = [plus(o.a, fois(m.nExt, -marge)), plus(o.b, fois(m.nExt, -marge)), plus(o.b, fois(m.nExt, t + marge)), plus(o.a, fois(m.nExt, t + marge))];
      out.push(`<polygon${cl("trou")} points="${pts(trou)}" fill="${C.fond}" stroke="none"/>`);
      const couleurStatut = st === "demolir" ? C.murDemolir : st === "construire" ? C.murConstruire : null;
      const tiretStatut = st === "demolir" ? ` stroke-dasharray="${r1(police * 0.25)} ${r1(police * 0.2)}"` : "";
      // Jambages.
      for (const q of [o.a, o.b]) ligne(q, plus(q, fois(m.nExt, t)), couleurStatut ?? C.mur, police * 0.06, "", "jambage");
      if (o.type === "FENETRE") {
        const k1 = t * 0.35, k2 = t * 0.65;
        ligne(plus(o.a, fois(m.nExt, k1)), plus(o.b, fois(m.nExt, k1)), couleurStatut ?? C.fenetre, police * 0.05, tiretStatut, "fenetre");
        ligne(plus(o.a, fois(m.nExt, k2)), plus(o.b, fois(m.nExt, k2)), couleurStatut ?? C.fenetre, police * 0.05, tiretStatut, "fenetre");
      } else if (o.type === "PORTE") {
        if (o.charniere && o.ouvreVers) {
          // Battant dessiné seulement si les pentures et le sens d'ouverture sont relevés (rien d'inventé).
          const charn = o.charniere === "DEBUT" ? o.a : o.b;
          const libre = o.charniere === "DEBUT" ? o.b : o.a;
          const vers: Point = o.ouvreVers === "INTERIEUR" ? fois(m.nExt, -1) : m.nExt;
          const base = o.ouvreVers === "INTERIEUR" ? charn : plus(charn, fois(m.nExt, t));
          const baseLibre = o.ouvreVers === "INTERIEUR" ? libre : plus(libre, fois(m.nExt, t));
          const w = Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]);
          const bout = plus(base, fois(vers, w));
          ligne(base, bout, couleurStatut ?? C.porte, police * 0.07, tiretStatut, "battant");
          const v1 = moins(baseLibre, base), v2 = moins(bout, base);
          const balayage = v1[0] * v2[1] - v1[1] * v2[0] > 0 ? 1 : 0;
          out.push(`<path${cl("arc-porte")} d="M ${r1(baseLibre[0])} ${r1(baseLibre[1])} A ${r1(w)} ${r1(w)} 0 0 ${balayage} ${r1(bout[0])} ${r1(bout[1])}" fill="none" stroke="${couleurStatut ?? C.porte}" stroke-width="${r1(police * 0.04)}" stroke-dasharray="${r1(police * 0.2)} ${r1(police * 0.15)}"/>`);
        } else {
          const mi = t / 2;
          ligne(plus(o.a, fois(m.nExt, mi)), plus(o.b, fois(m.nExt, mi)), couleurStatut ?? C.porte, police * 0.06, tiretStatut || ` stroke-dasharray="${r1(police * 0.12)} ${r1(police * 0.12)}"`, "porte");
        }
      } else if (couleurStatut) {
        ligne(plus(o.a, fois(m.nExt, t / 2)), plus(o.b, fois(m.nExt, t / 2)), couleurStatut, police * 0.06, tiretStatut, "ouverture");
      }
      if (st === "demolir" && o.statut === "A_DEMOLIR" && m.statut !== "A_DEMOLIR") texte(plus(fois(plus(o.a, o.b), 0.5), fois(m.nExt, t + police * 0.8)), "à boucher", { taille: police * 0.55, couleur: C.murDemolir, gras: true, angle: lisible(m.u), classe: "statut" });
      if (st === "construire" && o.statut === "A_CONSTRUIRE" && m.statut !== "A_CONSTRUIRE") texte(plus(fois(plus(o.a, o.b), 0.5), fois(m.nExt, t + police * 0.8)), "à percer", { taille: police * 0.55, couleur: C.murConstruire, gras: true, angle: lisible(m.u), classe: "statut" });
    }
  }

  // ── Noms et aires ──
  for (const p of analyse.pieces) {
    if (p.contour.length < 3) continue;
    const larg = Math.min(p.bornes.maxX - p.bornes.minX, p.bornes.maxY - p.bornes.minY);
    const taille = Math.max(police * 0.6, Math.min(police * 1.1, larg / 8));
    texte([p.centre[0], p.centre[1] - taille * 0.65], p.nom, { taille, gras: true, classe: "nom-piece" });
    texte([p.centre[0], p.centre[1] + taille * 0.65], texteAire(p.aireMm2), { taille: taille * 0.75, couleur: C.texteDiscret, classe: "aire-piece" });
  }

  // ── Cotes extérieures ──
  const cote = (a: Point, b: Point, ext: Point, decal: number, libelle: string, taille: number) => {
    const a2 = plus(a, fois(ext, decal)), b2 = plus(b, fois(ext, decal));
    ligne(a2, b2, C.cote, police * 0.04, "", "cote");
    const tic = police * 0.3;
    for (const q of [a2, b2]) ligne(plus(q, fois(ext, -tic)), plus(q, fois(ext, tic)), C.cote, police * 0.04, "", "cote");
    const u: Point = [b[0] - a[0], b[1] - a[1]];
    texte(plus(fois(plus(a2, b2), 0.5), fois(ext, taille * 0.8)), libelle, { taille, couleur: C.cote, angle: lisible(u), classe: "cote-texte" });
  };
  if (options.cotes !== false && analyse.pieces.length) {
    // Murs non partagés : longueur de la face intérieure, posée à l'extérieur du mur.
    for (const p of analyse.pieces) {
      for (const m of p.murs) {
        if (m.partageMm > 1 || !styleMur(m) || m.longueurMm < police * 2) continue;
        cote(m.a, m.b, m.nExt, m.epaisseurMm + police * 1.1, mmEnTexte(Math.round(m.longueurMm), options.unite), police * 0.6);
      }
    }
    // Hors tout (murs compris).
    const b = contenu;
    cote([b.minX, b.minY], [b.maxX, b.minY], [0, -1], police * 3.2, mmEnTexte(Math.round(b.maxX - b.minX), options.unite), police * 0.85);
    cote([b.minX, b.maxY], [b.minX, b.minY], [-1, 0], police * 3.2, mmEnTexte(Math.round(b.maxY - b.minY), options.unite), police * 0.85);
  }

  // ── Repères d'incohérence ──
  for (const mq of options.marques ?? []) {
    const c = mq.gravite === "erreur" ? C.erreur : mq.gravite === "avertissement" ? C.avertissement : C.texteDiscret;
    out.push(`<circle${cl("marque")} cx="${r1(mq.lieu[0])}" cy="${r1(mq.lieu[1])}" r="${r1(police * 0.55)}" fill="${c}" stroke="${C.fond}" stroke-width="${r1(police * 0.08)}"/>`);
    texte(mq.lieu, "!", { taille: police * 0.8, couleur: "#ffffff", gras: true, classe: "marque-texte" });
  }

  out.push(...textes);

  // ── Titre, échelle, nord, légende ──
  const bas = cadre.maxY - police * 1.4;
  if (options.titre) texte([cadre.minX + police, cadre.minY + police * 1.2], options.titre, { taille: police * 0.95, gras: true, ancre: "start", classe: "titre" });
  if (options.echelle !== false) {
    const e = longueurEchelle((cadre.maxX - cadre.minX) / 4, options.unite);
    const x0 = cadre.minX + police, y0 = bas - police * 1.6, h = police * 0.3;
    for (let k = 0; k < 4; k++) {
      out.push(`<rect${cl("echelle")} x="${r1(x0 + (e.mm / 4) * k)}" y="${r1(y0)}" width="${r1(e.mm / 4)}" height="${r1(h)}" fill="${k % 2 ? C.fond : C.texte}" stroke="${C.texte}" stroke-width="${r1(police * 0.03)}"/>`);
    }
    out.push(`<text${cl("echelle-texte")} x="${r1(x0)}" y="${r1(y0 - police * 0.5)}" font-size="${r1(police * 0.6)}" fill="${C.texte}">0</text>`);
    out.push(`<text${cl("echelle-texte")} x="${r1(x0 + e.mm)}" y="${r1(y0 - police * 0.5)}" font-size="${r1(police * 0.6)}" fill="${C.texte}" text-anchor="middle">${esc(e.texte)}</text>`);
  }
  if (options.nordDeg != null && Number.isFinite(options.nordDeg)) {
    const c: Point = [cadre.maxX - police * 2, cadre.minY + police * 2.2];
    const r = police * 1.1;
    out.push(`<g${cl("nord")} transform="rotate(${r1(options.nordDeg)} ${r1(c[0])} ${r1(c[1])})"><polygon points="${r1(c[0])},${r1(c[1] - r)} ${r1(c[0] + r * 0.45)},${r1(c[1] + r * 0.6)} ${r1(c[0])},${r1(c[1] + r * 0.25)} ${r1(c[0] - r * 0.45)},${r1(c[1] + r * 0.6)}" fill="${C.texte}"/><text x="${r1(c[0])}" y="${r1(c[1] - r - police * 0.6)}" font-size="${r1(police * 0.8)}" font-weight="bold" fill="${C.texte}" text-anchor="middle">N</text></g>`);
  }
  // Légende selon le mode.
  const items: [string, string, string][] = [["existant", C.mur, C.mur]];
  if (options.mode !== "apres") items.push(["à démolir", C.murDemolir, C.fondDemolir]);
  if (options.mode !== "avant") items.push(["à construire", C.murConstruire, C.fondConstruire]);
  let lx = cadre.minX + police * 8;
  for (const [lib, trait, fond] of items) {
    out.push(`<rect${cl("legende")} x="${r1(lx)}" y="${r1(bas - police * 0.3)}" width="${r1(police * 1.6)}" height="${r1(police * 0.6)}" fill="${fond}" stroke="${trait}" stroke-width="${r1(police * 0.06)}"${lib === "à démolir" ? ` stroke-dasharray="${r1(police * 0.25)} ${r1(police * 0.15)}"` : ""}/>`);
    out.push(`<text${cl("legende-texte")} x="${r1(lx + police * 2)}" y="${r1(bas)}" font-size="${r1(police * 0.7)}" fill="${C.texte}" dominant-baseline="central">${esc(lib)}</text>`);
    lx += police * (2.6 + lib.length * 0.5);
  }
  out.push(`<text${cl("legende-texte")} x="${r1(lx)}" y="${r1(bas)}" font-size="${r1(police * 0.7)}" fill="${C.texteDiscret}" dominant-baseline="central">${esc(`Vue : ${LIBELLE_MODE_VUE[options.mode].toLowerCase()}`)}</text>`);

  out.push("</svg>");
  return out.join("");
}
