/**
 * Plans et élévations pour le fabricant (plan 26 §5.2) — module PUR (SVG). Modèle : exemples Milmonde du spec book
 * (p. 268-270) : vue en plan avec chaque caisson étiqueté (numéro de ligne + code complet), puis une élévation par mur
 * (et par face d'îlot) : largeurs cotées, hauteurs, plafond, ouvertures, électros nommés, sens des pentures.
 *
 * AUCUN nom de client, aucune note interne, aucun prix : le titre (référence « OPERATRICE-… », secteur) vient de l'appelant.
 */
import { construireBoites, coinsBoite, modulesActifs, type Boite } from "@/lib/configurateur-3d/build";
import { completerChoix, type Choix, type ConfigScene, type Module } from "@/lib/configurateur-3d/scene/schema";
import { dec, type GeoLigne, type LigneAccessoire, type LigneModule } from "./types";

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const POLICE = `font-family="DejaVu Sans, Helvetica, Arial, sans-serif"`;

const NOMS_ELECTROS: Partial<Record<Module["type"], string>> = {
  cuisiniere: "Cuisinière", laveVaisselle: "Lave-vaisselle", frigoEncastre: "Réfrigérateur", plaqueEtFour: "Plaque + four",
  hotteEncastree: "Hotte", hotteCheminee: "Hotte", microHotte: "Micro-hotte", refroidisseur: "Refroidisseur", tiroirElectro: "Tiroir électro", evier: "Évier",
};

/** Vers la droite de l'observateur placé devant une face (plan) : y+ → +x, y− → −x, x− → +y, x+ → −y. */
export function droiteDe(face: GeoLigne["face"]): [number, number] {
  return face === "y+" ? [1, 0] : face === "y-" ? [-1, 0] : face === "x-" ? [0, 1] : [0, -1];
}

interface Contexte {
  scene: ConfigScene;
  choix: Choix;
  boites: Boite[];
  moduleDe: Map<string, Module>;
}

function contexte(scene: ConfigScene, choixPartiel: Partial<Choix> | null | undefined): Contexte {
  const choix = completerChoix(scene, choixPartiel);
  const boites = construireBoites(scene, choix);
  const moduleDe = new Map<string, Module>();
  for (const a of modulesActifs(scene, choix)) moduleDe.set(a.module.id ?? a.chemin, a.module);
  return { scene, choix, boites, moduleDe };
}

function nomElectro(c: Contexte, b: Boite): string | null {
  const m = b.module ? c.moduleDe.get(b.module) : undefined;
  if (!m) return null;
  return NOMS_ELECTROS[m.type] ?? null;
}

/** Vue en plan : murs, ouvertures, électros nommés, caissons du bas (trait plein) et du haut (pointillé) étiquetés. */
export function planFabricantSvg(scene: ConfigScene, choix: Partial<Choix> | null | undefined, lignes: LigneModule[], opts: { titre: string; largeurPx?: number }): string {
  const c = contexte(scene, choix);
  const pieces = scene.pieces.filter((p) => !p.contexte);
  const pts = [...pieces.flatMap((p) => p.polygone), ...lignes.filter((l) => l.geo).flatMap((l) => [[l.geo!.x0, l.geo!.y0], [l.geo!.x1, l.geo!.y1]] as [number, number][])];
  if (!pts.length) return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="120"><text x="20" y="60" ${POLICE}>Aucun caisson</text></svg>`;
  const marge = 30;
  const x0 = Math.min(...pts.map((p) => p[0])) - marge, x1 = Math.max(...pts.map((p) => p[0])) + marge;
  const y0 = Math.min(...pts.map((p) => p[1])) - marge, y1 = Math.max(...pts.map((p) => p[1])) + marge;
  const W = opts.largeurPx ?? 1600;
  const k = W / (x1 - x0);
  const H = Math.round((y1 - y0) * k) + 70;
  const X = (x: number) => ((x - x0) * k).toFixed(1), Y = (y: number) => (60 + (y - y0) * k).toFixed(1);
  const out: string[] = [];
  out.push(`<rect width="100%" height="100%" fill="#fff"/>`);
  out.push(`<text x="12" y="30" font-size="22" font-weight="bold" ${POLICE}>${esc(opts.titre)} — vue en plan</text>`);
  out.push(`<text x="12" y="52" font-size="14" fill="#555" ${POLICE}>Numéro de ligne et code Milmonde. Trait plein : bas, colonnes ; pointillé : armoires du haut. Cotes en pouces.</text>`);
  for (const p of pieces) out.push(`<polygon points="${p.polygone.map((q) => `${X(q[0])},${Y(q[1])}`).join(" ")}" fill="#fafafa" stroke="none"/>`);
  for (const b of c.boites) {
    if (b.k === "mur" || b.estMur) out.push(`<polygon points="${coinsBoite(b).map((q) => `${X(q[0])},${Y(q[1])}`).join(" ")}" fill="#222"/>`);
    else if (b.k === "fenetre") out.push(`<polygon points="${coinsBoite(b).map((q) => `${X(q[0])},${Y(q[1])}`).join(" ")}" fill="#9cc7e6"/>`);
    else if (b.k === "porte" && b.z < 5) out.push(`<polygon points="${coinsBoite(b).map((q) => `${X(q[0])},${Y(q[1])}`).join(" ")}" fill="#fff" stroke="#888" stroke-width="1"/>`);
  }
  // électros (au plancher) : gris avec leur nom
  const vus = new Set<string>();
  for (const b of c.boites.filter((b) => b.k === "electro" && b.z < 40)) {
    const nom = nomElectro(c, b);
    out.push(`<polygon points="${coinsBoite(b).map((q) => `${X(q[0])},${Y(q[1])}`).join(" ")}" fill="#e5e7eb" stroke="#9ca3af" stroke-width="1"/>`);
    if (nom && b.module && !vus.has(b.module)) {
      vus.add(b.module);
      const cx = b.x + b.w / 2, cy = b.y + b.d / 2;
      const larg = Math.round(Math.max(b.w, b.d));
      out.push(`<text x="${X(cx)}" y="${Y(cy)}" font-size="13" text-anchor="middle" fill="#374151" ${POLICE}>${esc(`${nom} ${larg}"`)}</text>`);
    }
  }
  const haut = (l: LigneModule) => l.geo!.z0 > 40;
  for (const l of [...lignes.filter((l) => l.geo && !haut(l)), ...lignes.filter((l) => l.geo && haut(l))]) {
    const g = l.geo!;
    const h = haut(l);
    out.push(`<rect x="${X(g.x0)}" y="${Y(g.y0)}" width="${((g.x1 - g.x0) * k).toFixed(1)}" height="${((g.y1 - g.y0) * k).toFixed(1)}" fill="${h ? "none" : "#fff"}" stroke="${h ? "#b45309" : "#111"}" stroke-width="${h ? 1.6 : 1.4}"${h ? ` stroke-dasharray="6 4"` : ""}/>`);
    // étiquette : bas vers l'avant (face), haut vers le mur
    const cx = (g.x0 + g.x1) / 2, cy = (g.y0 + g.y1) / 2;
    const [nx, ny] = g.face === "y+" ? [0, 1] : g.face === "y-" ? [0, -1] : g.face === "x+" ? [1, 0] : [-1, 0];
    const dx = (g.x1 - g.x0) / 2, dy = (g.y1 - g.y0) / 2;
    const decal = h ? -0.45 : 0.25;
    const lx = cx + nx * dx * decal * 2, ly = cy + ny * dy * decal * 2;
    out.push(`<text x="${X(lx)}" y="${Y(ly)}" font-size="13" text-anchor="middle" dominant-baseline="middle" fill="${h ? "#92400e" : "#111"}" ${POLICE}><tspan font-weight="bold">${l.ligne}</tspan> ${esc(l.codeComplet)}</text>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${out.join("")}</svg>`;
}

export interface Elevation {
  /** « E1 », « E2 »… (colonne « voir croquis » du fabricant). */
  id: string;
  titre: string;
  svg: string;
  lignes: number[];
}

interface ItemElev {
  u0: number;
  u1: number;
  z0: number;
  z1: number;
  libelle: string;
  genre: "caisson" | "electro" | "ouverture" | "filler";
  ligne?: LigneModule;
}

function dessinerElevation(id: string, titre: string, longueur: number, plafond: number, items: ItemElev[], largeurPx: number): string {
  const margeG = 110, margeD = 40, haut = 90, bas = 120;
  const k = Math.min((largeurPx - margeG - margeD) / Math.max(longueur, 24), 620 / plafond);
  const W = Math.round(longueur * k + margeG + margeD), H = Math.round(plafond * k + haut + bas);
  const X = (u: number) => (margeG + u * k).toFixed(1), Z = (z: number) => (haut + (plafond - z) * k).toFixed(1);
  const o: string[] = [`<rect width="100%" height="100%" fill="#fff"/>`];
  o.push(`<text x="12" y="30" font-size="22" font-weight="bold" ${POLICE}>${esc(`${id} — ${titre}`)}</text>`);
  o.push(`<text x="12" y="52" font-size="14" fill="#555" ${POLICE}>Vue de face, cotes en pouces. Pentures : la pointe du V indique le côté des charnières.</text>`);
  // mur, plancher, plafond
  o.push(`<rect x="${X(0)}" y="${Z(plafond)}" width="${(longueur * k).toFixed(1)}" height="${(plafond * k).toFixed(1)}" fill="#fcfcfc" stroke="#9ca3af" stroke-width="1"/>`);
  o.push(`<line x1="${X(-6)}" y1="${Z(0)}" x2="${X(longueur + 6)}" y2="${Z(0)}" stroke="#111" stroke-width="2"/>`);
  o.push(`<text x="${(margeG - 8)}" y="${Z(plafond)}" font-size="12" text-anchor="end" dominant-baseline="middle" fill="#555" ${POLICE}>plafond ${dec(plafond)}</text>`);
  for (const it of items.filter((i) => i.genre === "ouverture")) {
    o.push(`<rect x="${X(it.u0)}" y="${Z(it.z1)}" width="${((it.u1 - it.u0) * k).toFixed(1)}" height="${((it.z1 - it.z0) * k).toFixed(1)}" fill="#dbeafe" stroke="#60a5fa" stroke-width="1"/>`);
    o.push(`<text x="${X((it.u0 + it.u1) / 2)}" y="${Z((it.z0 + it.z1) / 2)}" font-size="12" text-anchor="middle" fill="#1e40af" ${POLICE}>${esc(it.libelle)}</text>`);
  }
  for (const it of items.filter((i) => i.genre === "electro")) {
    o.push(`<rect x="${X(it.u0)}" y="${Z(it.z1)}" width="${((it.u1 - it.u0) * k).toFixed(1)}" height="${((it.z1 - it.z0) * k).toFixed(1)}" fill="#eef0f3" stroke="#9ca3af" stroke-width="1"/>`);
    o.push(`<text x="${X((it.u0 + it.u1) / 2)}" y="${Z((it.z0 + it.z1) / 2)}" font-size="12" text-anchor="middle" fill="#374151" ${POLICE}>${esc(it.libelle)}</text>`);
  }
  for (const it of items.filter((i) => i.genre === "filler")) {
    o.push(`<rect x="${X(it.u0)}" y="${Z(it.z1)}" width="${((it.u1 - it.u0) * k).toFixed(1)}" height="${((it.z1 - it.z0) * k).toFixed(1)}" fill="#e5e7eb" stroke="#6b7280" stroke-width="1"/>`);
  }
  for (const it of items.filter((i) => i.genre === "caisson")) {
    const l = it.ligne!;
    const x = Number(X(it.u0)), y = Number(Z(it.z1)), w = (it.u1 - it.u0) * k, h = (it.z1 - it.z0) * k;
    o.push(`<rect x="${x}" y="${y}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="#fff" stroke="#111" stroke-width="1.5"/>`);
    // pentures : V dont la pointe est du côté des charnières
    const portes = l.pentures === "G-D" ? [["G", x, x + w / 2], ["D", x + w / 2, x + w]] : l.pentures === "G" || l.pentures === "D" ? [[l.pentures, x, x + w]] : [];
    for (const [cote, a, b] of portes as [string, number, number][]) {
      const pointe = cote === "G" ? a : b, ouvert = cote === "G" ? b : a;
      o.push(`<polyline points="${ouvert.toFixed(1)},${(y + 3).toFixed(1)} ${pointe.toFixed(1)},${(y + h / 2).toFixed(1)} ${ouvert.toFixed(1)},${(y + h - 3).toFixed(1)}" fill="none" stroke="#9ca3af" stroke-width="1" stroke-dasharray="5 3"/>`);
    }
    if (l.pentures === "G-D") o.push(`<line x1="${(x + w / 2).toFixed(1)}" y1="${y}" x2="${(x + w / 2).toFixed(1)}" y2="${(y + h).toFixed(1)}" stroke="#d1d5db" stroke-width="1"/>`);
    o.push(`<circle cx="${(x + w / 2).toFixed(1)}" cy="${(y + Math.min(h / 2, 26)).toFixed(1)}" r="12" fill="#111"/>`);
    o.push(`<text x="${(x + w / 2).toFixed(1)}" y="${(y + Math.min(h / 2, 26)).toFixed(1)}" font-size="12" font-weight="bold" fill="#fff" text-anchor="middle" dominant-baseline="central" ${POLICE}>${l.ligne}</text>`);
    o.push(`<text x="${(x + w / 2).toFixed(1)}" y="${(y + Math.min(h / 2, 26) + 26).toFixed(1)}" font-size="12" text-anchor="middle" fill="#111" ${POLICE}>${esc(l.codeComplet)}</text>`);
  }
  // cotes : largeurs des caissons du bas sous le plancher, du haut au-dessus ; longueur totale du mur
  const cote = (u0: number, u1: number, yy: number, texte: string) => {
    const a = Number(X(u0)), b = Number(X(u1));
    o.push(`<line x1="${a}" y1="${yy}" x2="${b}" y2="${yy}" stroke="#374151" stroke-width="0.8"/>`);
    o.push(`<line x1="${a}" y1="${yy - 5}" x2="${a}" y2="${yy + 5}" stroke="#374151" stroke-width="0.8"/><line x1="${b}" y1="${yy - 5}" x2="${b}" y2="${yy + 5}" stroke="#374151" stroke-width="0.8"/>`);
    o.push(`<text x="${((a + b) / 2).toFixed(1)}" y="${yy - 4}" font-size="11" text-anchor="middle" fill="#111" ${POLICE}>${esc(texte)}</text>`);
  };
  const yBas = Number(Z(0)) + 28, yHaut = haut - 12;
  for (const it of items.filter((i) => i.genre !== "ouverture")) {
    const enHaut = it.z0 > 40;
    cote(it.u0, it.u1, enHaut ? yHaut : yBas, dec(it.u1 - it.u0));
  }
  cote(0, longueur, Number(Z(0)) + 70, `${dec(longueur)} (mur)`);
  // hauteurs à gauche : bas des armoires du haut, dessus des bas
  const zs = [...new Set(items.filter((i) => i.genre === "caisson").flatMap((i) => [Math.round(i.z0 * 16) / 16, Math.round(i.z1 * 16) / 16]))].filter((z) => z > 0).sort((a, b) => a - b);
  for (const z of zs) o.push(`<text x="${margeG - 8}" y="${Z(z)}" font-size="11" text-anchor="end" dominant-baseline="middle" fill="#555" ${POLICE}>${dec(z)}</text><line x1="${margeG - 5}" y1="${Z(z)}" x2="${margeG}" y2="${Z(z)}" stroke="#555"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${o.join("")}</svg>`;
}

/** Mur contre lequel s'appuie l'arrière d'un caisson posé en coordonnées libres (à 8 po près), sinon null. */
export function murDerriere(scene: Pick<ConfigScene, "murs">, g: GeoLigne): string | null {
  const dos: [number, number] = g.face === "y+" ? [(g.x0 + g.x1) / 2, g.y0] : g.face === "y-" ? [(g.x0 + g.x1) / 2, g.y1] : g.face === "x+" ? [g.x0, (g.y0 + g.y1) / 2] : [g.x1, (g.y0 + g.y1) / 2];
  let meilleur: { id: string; d: number } | null = null;
  for (const m of scene.murs) {
    const [ax, ay] = m.de, [bx, by] = m.a;
    const L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((dos[0] - ax) * (bx - ax) + (dos[1] - ay) * (by - ay)) / L2));
    const d = Math.hypot(dos[0] - (ax + t * (bx - ax)), dos[1] - (ay + t * (by - ay)));
    if (d <= 8 && (!meilleur || d < meilleur.d)) meilleur = { id: m.id, d };
  }
  return meilleur?.id ?? null;
}

/** Élévations : une par mur qui porte des caissons, puis une par face d'îlot ou de meuble libre. */
export function elevationsFabricant(scene: ConfigScene, choixPartiel: Partial<Choix> | null | undefined, lignes: LigneModule[], accessoires: LigneAccessoire[], opts: { largeurPx?: number } = {}): Elevation[] {
  const c = contexte(scene, choixPartiel);
  const W = opts.largeurPx ?? 1600;
  const out: Elevation[] = [];
  const plafond = scene.plafond;
  const parMur = new Map<string, LigneModule[]>();
  const libres = new Map<string, LigneModule[]>();
  for (const l of lignes.filter((x) => x.geo)) {
    const mur = l.mur && scene.murs.some((m) => m.id === l.mur) ? l.mur : l.zone !== "ilot" ? murDerriere(scene, l.geo!) : null;
    if (mur) parMur.set(mur, [...(parMur.get(mur) ?? []), l]);
    else libres.set(l.geo!.face, [...(libres.get(l.geo!.face) ?? []), l]);
  }
  const proj = (r: [number, number], p: [number, number]) => p[0] * r[0] + p[1] * r[1];
  const intervalle = (r: [number, number], g: { x0: number; y0: number; x1: number; y1: number }): [number, number] => {
    const a = proj(r, [g.x0, g.y0]), b = proj(r, [g.x1, g.y1]);
    return [Math.min(a, b), Math.max(a, b)];
  };
  let n = 0;
  for (const mur of scene.murs) {
    const ls = parMur.get(mur.id);
    if (!ls?.length) continue;
    const faces = ls.map((l) => l.geo!.face);
    const face = faces.sort((a, b) => faces.filter((f) => f === b).length - faces.filter((f) => f === a).length)[0];
    const r = droiteDe(face);
    const ua = proj(r, mur.de), ub = proj(r, mur.a);
    const umin = Math.min(ua, ub), longueur = Math.abs(ub - ua);
    const items: ItemElev[] = [];
    const dir: [number, number] = [(mur.a[0] - mur.de[0]) / (Math.hypot(mur.a[0] - mur.de[0], mur.a[1] - mur.de[1]) || 1), (mur.a[1] - mur.de[1]) / (Math.hypot(mur.a[0] - mur.de[0], mur.a[1] - mur.de[1]) || 1)];
    for (const ov of mur.ouvertures ?? []) {
      const p0: [number, number] = [mur.de[0] + dir[0] * ov.debut, mur.de[1] + dir[1] * ov.debut];
      const p1: [number, number] = [mur.de[0] + dir[0] * (ov.debut + ov.largeur), mur.de[1] + dir[1] * (ov.debut + ov.largeur)];
      const a = proj(r, p0) - umin, b = proj(r, p1) - umin;
      const z0 = ov.allege ?? 0;
      items.push({ u0: Math.min(a, b), u1: Math.max(a, b), z0, z1: z0 + ov.hauteur, libelle: ov.type === "fenetre" ? "Fenêtre" : ov.type === "porte" ? "Porte" : "Passage", genre: "ouverture" });
    }
    for (const l of ls) {
      const [a, b] = intervalle(r, l.geo!);
      items.push({ u0: a - umin, u1: b - umin, z0: l.geo!.z0, z1: l.geo!.z1, libelle: l.codeComplet, genre: "caisson", ligne: l });
    }
    for (const a of accessoires.filter((x) => x.mur === mur.id && x.geo)) {
      const [u0, u1] = intervalle(r, a.geo!);
      items.push({ u0: u0 - umin, u1: u1 - umin, z0: a.geo!.z0, z1: a.geo!.z1, libelle: a.code, genre: "filler" });
    }
    const vus = new Set<string>();
    for (const b of c.boites.filter((x) => x.k === "electro" && x.module)) {
      const m = c.moduleDe.get(b.module!);
      if (!m || vus.has(b.module!)) continue;
      const murM = "mur" in m && typeof (m as { mur?: unknown }).mur === "string" ? (m as { mur: string }).mur : b.face ? murDerriere(scene, { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.d, z0: b.z, z1: b.z + b.h, face: b.face as GeoLigne["face"] }) : null;
      if (murM !== mur.id) continue;
      const nom = NOMS_ELECTROS[m.type];
      if (!nom) continue;
      vus.add(b.module!);
      const memes = c.boites.filter((x) => x.module === b.module && x.k === "electro");
      const u = memes.flatMap((x) => coinsBoite(x).map((q) => proj(r, q)));
      const z0 = Math.min(...memes.map((x) => x.z)), z1 = Math.max(...memes.map((x) => x.z + x.h));
      items.push({ u0: Math.min(...u) - umin, u1: Math.max(...u) - umin, z0, z1, libelle: `${nom} ${Math.round(Math.max(...u) - Math.min(...u))}"`, genre: "electro" });
    }
    const id = `E${++n}`;
    const titre = mur.nom ? `Mur « ${mur.nom} »` : `Mur ${n}`;
    out.push({ id, titre, svg: dessinerElevation(id, titre, longueur, mur.z1 ?? plafond, items, W), lignes: ls.map((l) => l.ligne) });
  }
  const NOMS_FACES: Record<string, string> = { "y+": "face avant", "y-": "face arrière", "x+": "côté droit", "x-": "côté gauche" };
  for (const [face, ls] of libres) {
    const r = droiteDe(face as GeoLigne["face"]);
    const ints = ls.map((l) => intervalle(r, l.geo!));
    const umin = Math.min(...ints.map((i) => i[0])), umax = Math.max(...ints.map((i) => i[1]));
    const items: ItemElev[] = ls.map((l, i) => ({ u0: ints[i][0] - umin, u1: ints[i][1] - umin, z0: l.geo!.z0, z1: l.geo!.z1, libelle: l.codeComplet, genre: "caisson" as const, ligne: l }));
    const id = `E${++n}`;
    const titre = `${ls.every((l) => l.zone === "ilot") ? "Îlot" : "Meuble libre"}, ${NOMS_FACES[face] ?? face}`;
    out.push({ id, titre, svg: dessinerElevation(id, titre, umax - umin, Math.max(48, ...ls.map((l) => l.geo!.z1 + 6)), items, W), lignes: ls.map((l) => l.ligne) });
  }
  return out;
}

/** Numéro d'élévation (« E2 ») de chaque ligne, pour la colonne « voir croquis » de la liste du fabricant. */
export function croquisParLigne(elevs: Elevation[]): Map<number, string> {
  const m = new Map<number, string>();
  for (const e of elevs) for (const l of e.lignes) if (!m.has(l)) m.set(l, e.id);
  return m;
}
