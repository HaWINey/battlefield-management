/**
 * Groupes de pastilles pour un client : Blancs, Neutres, Couleurs, Foncés (d'après la couleur). Au-dessous de
 * 12 finis, un seul groupe sans titre. Module PUR.
 */

import type { FiniCatalogueEntree } from "./catalogue";

export interface GroupeCouleurs { titre: string | null; finis: FiniCatalogueEntree[] }

function hsl(hex: string): { l: number; s: number } {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return { l: 0.5, s: 0 };
  const n = parseInt(m[1], 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  const d = max - min;
  return { l, s: d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)) };
}

export function groupeDe(hex: string, texture?: string): "Blancs" | "Neutres" | "Couleurs" | "Foncés" | "Bois" {
  if (texture === "grain" || texture === "butcher" || texture === "planks" || texture === "herringWood") return "Bois";
  const { l, s } = hsl(hex);
  if (l < 0.33) return "Foncés";
  if (l > 0.86 && s < 0.5) return "Blancs";
  if (s < 0.22) return "Neutres";
  return "Couleurs";
}

const ORDRE = ["Blancs", "Neutres", "Bois", "Couleurs", "Foncés"];

export function groupesCouleurs(finis: FiniCatalogueEntree[]): GroupeCouleurs[] {
  if (finis.length < 12) return [{ titre: null, finis }];
  const par = new Map<string, FiniCatalogueEntree[]>();
  for (const f of finis) {
    const g = groupeDe(f.couleurHex, f.texture);
    par.set(g, [...(par.get(g) ?? []), f]);
  }
  return ORDRE.filter((g) => par.has(g)).map((g) => ({ titre: g, finis: par.get(g)! }));
}
