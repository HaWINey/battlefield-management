/**
 * Comparaison de deux versions d'une scène : liste lisible des changements (murs, ouvertures, pièces, éléments,
 * zones et variantes, finis, styles, vues, textes du client). Module PUR.
 */

import type { ConfigScene } from "./schema";

type Obj = Record<string, unknown>;
const egal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Champs qui diffèrent entre deux objets (premier niveau), en texte court. */
function champs(a: Obj, b: Obj): string {
  const cles = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => k !== "id" && !egal(a[k], b[k]));
  return cles.slice(0, 6).map((k) => {
    const v = (x: unknown) => {
      if (x === undefined) return "—";
      if (Array.isArray(x)) return `[${x.length}]`;
      if (typeof x === "object") { const j = JSON.stringify(x); return j.length <= 60 ? j : "{…}"; }
      return String(x);
    };
    return `${k} ${v(a[k])} → ${v(b[k])}`;
  }).join(", ") + (cles.length > 6 ? `, +${cles.length - 6}` : "");
}

function parId<T extends { id?: string }>(liste: T[] | undefined): Map<string, T> {
  const m = new Map<string, T>();
  (liste ?? []).forEach((x, i) => m.set(x.id ?? `#${i}`, x));
  return m;
}

function comparerListe(quoi: string, a: Obj[] | undefined, b: Obj[] | undefined, out: string[]): void {
  const ma = parId(a as { id?: string }[]), mb = parId(b as { id?: string }[]);
  for (const [id, x] of mb) {
    const y = ma.get(id);
    if (!y) out.push(`${quoi} « ${id} » ajouté${x && (x as Obj).type ? ` (${(x as Obj).type})` : ""}`);
    else if (!egal(x, y)) out.push(`${quoi} « ${id} » modifié : ${champs(y as Obj, x as Obj)}`);
  }
  for (const id of ma.keys()) if (!mb.has(id)) out.push(`${quoi} « ${id} » retiré`);
}

export function comparerScenes(a: ConfigScene, b: ConfigScene): string[] {
  const out: string[] = [];
  if (a.plafond !== b.plafond) out.push(`Plafond : ${a.plafond} → ${b.plafond} po`);
  comparerListe("Pièce", a.pieces as Obj[], b.pieces as Obj[], out);
  comparerListe("Mur", a.murs as Obj[], b.murs as Obj[], out);
  comparerListe("Élément", a.elementsFixes as Obj[], b.elementsFixes as Obj[], out);
  const za = parId(a.zones), zb = parId(b.zones);
  for (const [id, z] of zb) {
    const y = za.get(id);
    if (!y) { out.push(`Zone « ${id} » ajoutée (${(z.variantes ?? []).length} variantes)`); continue; }
    const { variantes: va, base: ba, ...ra } = y, { variantes: vb, base: bb, ...rb } = z;
    if (!egal(ra, rb)) out.push(`Zone « ${id} » : ${champs(ra as Obj, rb as Obj)}`);
    comparerListe(`Zone « ${id} », module de base`, ba as Obj[], bb as Obj[], out);
    comparerListe(`Zone « ${id} », variante`, va as Obj[], vb as Obj[], out);
  }
  for (const id of za.keys()) if (!zb.has(id)) out.push(`Zone « ${id} » retirée`);
  for (const role of new Set([...Object.keys(a.finis), ...Object.keys(b.finis)])) {
    const x = (a.finis as Obj)[role] as Obj | undefined, y = (b.finis as Obj)[role] as Obj | undefined;
    if (!x) out.push(`Fini « ${role} » ajouté (défaut ${y?.defaut})`);
    else if (!y) out.push(`Fini « ${role} » retiré`);
    else if (!egal(x, y)) out.push(`Fini « ${role} » : ${champs(x, y)}`);
  }
  if (!egal(a.styles ?? {}, b.styles ?? {})) out.push(`Styles : ${champs((a.styles ?? {}) as Obj, (b.styles ?? {}) as Obj)}`);
  comparerListe("Vue", a.vues as Obj[], b.vues as Obj[], out);
  if (!egal(a.client, b.client)) out.push(`Textes du client : ${champs(a.client as Obj, b.client as Obj)}`);
  return out;
}
