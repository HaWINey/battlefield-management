/**
 * Plan vu de haut d'une scène (SVG), pour Claude (capture de contrôle toujours disponible, même sans 3D) et
 * pour l'éditeur. Murs, ouvertures, modules colorés par genre, identifiants des murs et des zones, notes
 * numérotées, grille de 12 po. Module PUR.
 */

import { construireBoites, coinsBoite, englobante, type Boite } from "./build";
import { completerChoix, ROLES_FINIS, type Choix, type ConfigScene, type Materiau, type RoleFini } from "./scene/schema";
import { COULEURS_FIXES, FAMILLE_DU_ROLE, finiDe, type FiniCatalogueEntree } from "./materials/catalogue";

export interface NotePlan { numero: number; x: number; y: number; statut?: string }

const COULEUR: Partial<Record<Boite["k"], string>> = {
  caisson: "#6b7280", haut: "#c4b5a0", colonne: "#8b7d6b", lv: "#6b7280", comptoir: "#e5e7eb", electro: "#9ca3af",
  tablette: "#c8a27a", boite: "#d1c7b7", porte: "#ffffff", fenetre: "#7fb3d5",
};

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Longueur en pieds et pouces (« 17 pi 8 po »). */
export function piPo(po: number): string {
  const t = Math.round(po);
  const pi = Math.floor(t / 12), r = t % 12;
  return pi ? (r ? `${pi} pi ${r} po` : `${pi} pi`) : `${r} po`;
}

export interface OptionsPlan {
  notes?: NotePlan[];
  largeurPx?: number;
  titre?: string;
  /** Plan pour le client : couleurs des finis choisis, longueurs en pi-po, noms des zones, aucun identifiant. */
  client?: boolean;
  catalogue?: FiniCatalogueEntree[];
  /** Plan d'UNE pièce (id de scene.pieces) : cadré sur elle, le reste estompé, ses dimensions dans le titre. */
  piece?: string | null;
}

/** Pièces qui ont leur propre plan (les pièces de contexte n'en ont pas) ; le sélecteur n'apparaît qu'à partir de 2. */
export function piecesPlan(scene: Pick<ConfigScene, "pieces">): { id: string; nom: string }[] {
  return scene.pieces.filter((p) => !p.contexte && p.polygone.length >= 3).map((p) => ({ id: p.id, nom: p.nom }));
}

export function planSvg(scene: ConfigScene, choixPartiel?: Partial<Choix> | null, opts: OptionsPlan = {}): string {
  const choix = completerChoix(scene, choixPartiel);
  const couleurFini = (m: Materiau, peinture?: string): string | null => {
    if (!opts.catalogue) return null;
    if (peinture) return finiDe(opts.catalogue, "peinture", peinture)?.couleurHex ?? null;
    if ((ROLES_FINIS as readonly string[]).includes(m)) {
      const role = (m === "mursAccent" && !scene.finis.mursAccent ? "murs" : m) as RoleFini;
      return finiDe(opts.catalogue, scene.finis[role]?.catalogue ?? FAMILLE_DU_ROLE[role], choix.finis[role])?.couleurHex ?? null;
    }
    return (COULEURS_FIXES as Record<string, string>)[m] ?? null;
  };
  const choix0 = choix;
  const boites = construireBoites(scene, choix0);
  const e = englobante(boites.filter((b) => !(b.sousPlancher && b.z < -20)));
  if (!e) return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><text x="20" y="100">Scène vide</text></svg>`;
  const piece = opts.piece ? scene.pieces.find((p) => p.id === opts.piece) : undefined;
  const pxs = piece?.polygone.map((q) => q[0]) ?? [], pys = piece?.polygone.map((q) => q[1]) ?? [];
  const cadre = piece ? { x0: Math.min(...pxs), x1: Math.max(...pxs), y0: Math.min(...pys), y1: Math.max(...pys) } : e;
  const marge = piece ? 34 : 30;
  const x0 = cadre.x0 - marge, y0 = cadre.y0 - marge - 20, L = cadre.x1 - cadre.x0 + 2 * marge, H = cadre.y1 - cadre.y0 + 2 * marge + 20;
  const largeur = opts.largeurPx ?? 1200;
  const hauteur = Math.round((largeur * H) / L);
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${largeur}" height="${hauteur}" viewBox="${x0} ${y0} ${L} ${H}" font-family="DejaVu Sans, Arial, sans-serif">`);
  out.push(`<rect x="${x0}" y="${y0}" width="${L}" height="${H}" fill="#ffffff"/>`);
  // grille 12 po
  const g: string[] = [];
  for (let x = Math.ceil(x0 / 12) * 12; x < x0 + L; x += 12) g.push(`M${x} ${y0}V${y0 + H}`);
  for (let y = Math.ceil(y0 / 12) * 12; y < y0 + H; y += 12) g.push(`M${x0} ${y}H${x0 + L}`);
  out.push(`<path d="${g.join("")}" stroke="#f0f0f0" stroke-width="0.4"/>`);
  if (!opts.client) out.push(`<path d="M${x0} 0H${x0 + L}M0 ${y0}V${y0 + H}" stroke="#d0d0d0" stroke-width="0.6"/>`);

  const poly = (b: Boite) => (b.polygone ?? coinsBoite(b)).map((p) => `${p[0]},${p[1]}`).join(" ");
  // ordre : dalles, bas, hauts (contour pointillé), murs, ouvertures
  const rang = (b: Boite) => (b.k === "dalle" ? 0 : b.estMur ? 4 : b.k === "haut" || b.z >= 50 ? 3 : b.k === "fenetre" || b.k === "porte" ? 5 : 1);
  for (const b of [...boites].sort((a, c) => rang(a) - rang(c) || a.z - c.z)) {
    if (b.m === "moulures") continue; // plinthes et cadrages : trop fins pour le plan
    if (b.sousPlancher && b.k !== "dalle" && !b.estMur) {
      out.push(`<polygon points="${poly(b)}" fill="#e8dcc8" stroke="#9c8564" stroke-width="0.3"/>`);
      continue;
    }
    if (b.k === "dalle") out.push(`<polygon points="${poly(b)}" fill="${(opts.client && couleurFini(b.m)) || (b.m === "ceramique" ? "#eeeeec" : "#f6efe4")}" stroke="#d8cbb5" stroke-width="0.4"/>`);
    else if (opts.client && b.estMur && b.k === "mur" && !(b.z >= 60)) {
      out.push(`<polygon points="${poly(b)}" fill="#3b3b3b"/>`);
      // filet de la couleur du mur côté pièce
      if (b.normale) {
        const c = couleurFini(b.m, b.peinture);
        if (c) out.push(`<polygon points="${poly(b)}" fill="none" stroke="${c}" stroke-width="1.2" transform="translate(${b.normale[0] * 1.6} ${b.normale[1] * 1.6})"/>`);
      }
    }
    else if (opts.client && !b.estMur && b.k !== "fenetre" && b.k !== "porte" && !(b.k === "haut" || b.z >= 50)) {
      out.push(`<polygon points="${poly(b)}" fill="${couleurFini(b.m) ?? COULEUR[b.k] ?? "#ccc"}" stroke="#444" stroke-width="0.3"/>`);
    }
    else if (b.estMur && b.k === "mur") {
      if (b.z > 0 && b.z + b.h > 0 && b.z >= 60) out.push(`<polygon points="${poly(b)}" fill="none" stroke="#555" stroke-width="0.4" stroke-dasharray="2 2"/>`);
      else out.push(`<polygon points="${poly(b)}" fill="${b.aConfirmer ? "#9aa5b1" : "#3b3b3b"}" stroke="none"/>`);
    } else if (b.k === "fenetre") out.push(`<polygon points="${poly(b)}" fill="#7fb3d5"/>`);
    else if (b.k === "porte") out.push(`<polygon points="${poly(b)}" fill="#ffffff" stroke="#3b3b3b" stroke-width="0.4"/>`);
    else if (b.k === "haut" || b.z >= 50) out.push(`<polygon points="${poly(b)}" fill="${COULEUR[b.k] ?? "#ccc"}" fill-opacity="0.25" stroke="#8b7d6b" stroke-width="0.5" stroke-dasharray="2 1.5"/>`);
    else if (b.marcheMonte) out.push(`<polygon points="${poly(b)}" fill="#e8dcc8" stroke="#9c8564" stroke-width="0.3"/>`);
    else out.push(`<polygon points="${poly(b)}" fill="${COULEUR[b.k] ?? "#ccc"}" stroke="#444" stroke-width="0.3"/>`);
  }
  // plan d'une pièce : le reste de l'étage estompé (sous les étiquettes ; la pièce garde ses murs, élargie de 16 po)
  if (piece) {
    const cx = (cadre.x0 + cadre.x1) / 2, cy = (cadre.y0 + cadre.y1) / 2;
    const trou = piece.polygone.map((q) => `${q[0] + Math.sign(q[0] - cx) * 16} ${q[1] + Math.sign(q[1] - cy) * 16}`).join(" L");
    out.push(`<path d="M${x0} ${y0}h${L}v${H}h${-L}Z M${trou}Z" fill="#ffffff" fill-opacity="0.72" fill-rule="evenodd"/>`);
  }
  // étiquettes des murs (au milieu, côté pièce)
  const toutesMurs = [...scene.murs, ...scene.zones.flatMap((z) => (z.variantes ?? []).filter((v) => v.id === choix.variantes[z.id]).flatMap((v) => v.murs ?? []))];
  for (const m of toutesMurs) {
    const dx = m.a[0] - m.de[0], dy = m.a[1] - m.de[1], l = Math.hypot(dx, dy);
    if (l < 8) continue;
    const nx = -dy / l, ny = dx / l;
    const cx = (m.de[0] + m.a[0]) / 2 + nx * 7, cy = (m.de[1] + m.a[1]) / 2 + ny * 7;
    if (opts.client) {
      if (l < 30 || (m.z1 !== undefined && m.z1 < 60)) continue;
      // cote à l'extérieur du mur
      const ex = (m.de[0] + m.a[0]) / 2 - nx * 11, ey = (m.de[1] + m.a[1]) / 2 - ny * 11;
      const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
      const a2 = ang > 90 || ang < -90 ? ang + 180 : ang;
      out.push(`<text x="${ex}" y="${ey}" font-size="5.5" fill="#555" text-anchor="middle" dominant-baseline="middle" transform="rotate(${a2} ${ex} ${ey})">${piPo(l)}</text>`);
      continue;
    }
    out.push(`<text x="${cx}" y="${cy}" font-size="5" fill="#1d4ed8" text-anchor="middle" dominant-baseline="middle">${esc(m.id)} · ${Math.round(l * 10) / 10} po</text>`);
    // flèche du sens de/a
    out.push(`<circle cx="${m.de[0]}" cy="${m.de[1]}" r="1.4" fill="#1d4ed8"/>`);
  }
  // étiquettes des zones
  for (const z of scene.zones) {
    const bz = boites.filter((b) => b.zone === z.id && !b.estMur);
    const ez = englobante(bz);
    if (!ez) continue;
    if (opts.client && !z.visibleClient) continue;
    out.push(`<text x="${(ez.x0 + ez.x1) / 2}" y="${(ez.y0 + ez.y1) / 2}" font-size="${opts.client ? 5 : 5.5}" font-weight="bold" fill="#b23a58" text-anchor="middle" dominant-baseline="middle" stroke="#fff" stroke-width="1.2" paint-order="stroke">${esc(opts.client ? z.titre : z.id)}</text>`);
  }
  for (const n of opts.client ? [] : opts.notes ?? []) {
    const c = n.statut === "APPLIQUEE" ? "#2f7d4f" : n.statut === "REJETEE" ? "#777" : "#e0245e";
    out.push(`<circle cx="${n.x}" cy="${n.y}" r="5" fill="${c}" stroke="#fff" stroke-width="1"/><text x="${n.x}" y="${n.y + 0.3}" font-size="5.5" font-weight="bold" fill="#fff" text-anchor="middle" dominant-baseline="middle">${n.numero}</text>`);
  }
  // légende et échelle
  const nomPlan = piece ? `${piece.nom} (${piPo(cadre.x1 - cadre.x0)} × ${piPo(cadre.y1 - cadre.y0)})` : null;
  if (nomPlan) out.push(`<text x="${x0 + 6}" y="${y0 + 10}" font-size="7" font-weight="bold" fill="#111">${esc(nomPlan)}</text><text x="${x0 + 6}" y="${y0 + 18}" font-size="5" fill="#555">${opts.client ? "Plan vu de haut, mesures approximatives" : "Plan vu de haut (po)"}</text>`);
  else out.push(opts.client
    ? `<text x="${x0 + 6}" y="${y0 + 10}" font-size="7" fill="#111">${esc(opts.titre ?? scene.client.titre)} : plan vu de haut (mesures approximatives)</text>`
    : `<text x="${x0 + 6}" y="${y0 + 10}" font-size="7" fill="#111">${esc(opts.titre ?? scene.client.titre)} : plan vu de haut (po, x → , y ↓ ; origine = croix grise)</text>`);
  // échelle : en haut à droite ; plan d'une pièce : en bas à droite (le titre est plus long)
  const ye = piece ? y0 + H - 8 : y0 + 10;
  out.push(`<path d="M${x0 + L - 70} ${ye}h48" stroke="#111" stroke-width="1"/><text x="${x0 + L - 18}" y="${ye + 1}" font-size="6" dominant-baseline="middle">48 po</text>`);
  out.push(`</svg>`);
  return out.join("\n");
}
