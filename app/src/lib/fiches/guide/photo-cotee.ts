/**
 * Relevé guidé (lot D) — PHOTOS COTÉES. Module PUR (client et serveur).
 *
 * Une cote = deux points posés sur la photo en coordonnées RELATIVES (0..1 sur la largeur et la hauteur de
 * l'image, indépendantes de sa taille d'affichage), plus une longueur en mm (null = pas encore mesurée : la
 * prochaine mesure du ruban s'y pose) et un libellé. Gardées en JSON dans le document de la photo.
 */

export interface PointRel { x: number; y: number }
export interface CotePhoto {
  id: string;
  a: PointRel;
  b: PointRel;
  /** Longueur en mm entiers ; null = à mesurer. */
  mm: number | null;
  libelle: string;
}
export interface CotesPhoto { version: 1; cotes: CotePhoto[] }

export const MAX_COTES = 40;
export const LONGUEUR_MAX_LIBELLE = 60;
const MM_MAX = 100_000;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

export const AUCUNE_COTE: CotesPhoto = { version: 1, cotes: [] };

const borne = (v: number) => Math.min(1, Math.max(0, v));
/** 4 décimales : un dix-millième de la photo, bien sous le pixel ; JSON court et stable. */
const arrondi = (v: number) => Math.round(borne(v) * 10_000) / 10_000;
const point = (p: PointRel): PointRel => ({ x: arrondi(p.x), y: arrondi(p.y) });
const nettoyerLibelle = (s: string) => s.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, LONGUEUR_MAX_LIBELLE);

/** Deux points trop proches (moins de 1 % de la photo) ne font pas une cote : un toucher raté. */
export function assezLoin(a: PointRel, b: PointRel): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) >= 0.01;
}

/** Ajoute une cote (refusée — même objet rendu — si les points sont confondus, l'id déjà pris ou la photo pleine). */
export function ajouterCote(c: CotesPhoto, nouvelle: { id: string; a: PointRel; b: PointRel; mm?: number | null; libelle?: string }): CotesPhoto {
  if (c.cotes.length >= MAX_COTES || !ID.test(nouvelle.id) || c.cotes.some((x) => x.id === nouvelle.id)) return c;
  const a = point(nouvelle.a), b = point(nouvelle.b);
  if (!assezLoin(a, b)) return c;
  const mm = nouvelle.mm === undefined || nouvelle.mm === null || !Number.isFinite(nouvelle.mm) || nouvelle.mm <= 0 || nouvelle.mm > MM_MAX ? null : Math.round(nouvelle.mm);
  return { ...c, cotes: [...c.cotes, { id: nouvelle.id, a, b, mm, libelle: nettoyerLibelle(nouvelle.libelle ?? "") }] };
}

/** Déplace une extrémité. Refusé si elle tomberait sur l'autre. */
export function deplacerPoint(c: CotesPhoto, id: string, bout: "a" | "b", p: PointRel): CotesPhoto {
  return {
    ...c,
    cotes: c.cotes.map((x) => {
      if (x.id !== id) return x;
      const n = { ...x, [bout]: point(p) };
      return assezLoin(n.a, n.b) ? n : x;
    }),
  };
}

/** Change la longueur (null = à reprendre) et/ou le libellé. */
export function modifierCote(c: CotesPhoto, id: string, changements: { mm?: number | null; libelle?: string }): CotesPhoto {
  return {
    ...c,
    cotes: c.cotes.map((x) => {
      if (x.id !== id) return x;
      let mm = x.mm;
      if (changements.mm !== undefined) mm = changements.mm === null || !Number.isFinite(changements.mm) || changements.mm <= 0 || changements.mm > MM_MAX ? null : Math.round(changements.mm);
      return { ...x, mm, libelle: changements.libelle !== undefined ? nettoyerLibelle(changements.libelle) : x.libelle };
    }),
  };
}

export function supprimerCote(c: CotesPhoto, id: string): CotesPhoto {
  return { ...c, cotes: c.cotes.filter((x) => x.id !== id) };
}

/** La cote qui attend sa mesure : la dernière tracée sans longueur. */
export function coteEnAttente(c: CotesPhoto): CotePhoto | null {
  for (let i = c.cotes.length - 1; i >= 0; i--) if (c.cotes[i].mm === null) return c.cotes[i];
  return null;
}

/** Une mesure reçue (ruban ou pavé) se pose sur la cote en attente ; rien en attente → inchangé. */
export function poserMesure(c: CotesPhoto, mm: number): CotesPhoto {
  const att = coteEnAttente(c);
  return att ? modifierCote(c, att.id, { mm }) : c;
}

/** JSON STABLE : toujours le même ordre de clés, points arrondis. Même saisie → même chaîne. */
export function serialiserCotes(c: CotesPhoto): string {
  return JSON.stringify({
    version: 1,
    cotes: c.cotes.map((x) => ({ id: x.id, a: { x: arrondi(x.a.x), y: arrondi(x.a.y) }, b: { x: arrondi(x.b.x), y: arrondi(x.b.y) }, mm: x.mm, libelle: x.libelle })),
  });
}

/**
 * Lecture TOLÉRANTE (base, brouillon) : tout ce qui est invalide est écarté, jamais une erreur.
 * Accepte l'objet ou sa chaîne JSON.
 */
export function lireCotes(v: unknown): CotesPhoto {
  let o: unknown = v;
  if (typeof v === "string") { try { o = JSON.parse(v); } catch { return AUCUNE_COTE; } }
  const liste = o && typeof o === "object" && Array.isArray((o as { cotes?: unknown }).cotes) ? (o as { cotes: unknown[] }).cotes : [];
  let c: CotesPhoto = { version: 1, cotes: [] };
  for (const x of liste) {
    if (!x || typeof x !== "object") continue;
    const r = x as Record<string, unknown>;
    const pt = (p: unknown): PointRel | null => {
      if (!p || typeof p !== "object") return null;
      const q = p as Record<string, unknown>;
      return typeof q.x === "number" && typeof q.y === "number" && Number.isFinite(q.x) && Number.isFinite(q.y) ? { x: q.x, y: q.y } : null;
    };
    const a = pt(r.a), b = pt(r.b);
    if (typeof r.id !== "string" || !a || !b) continue;
    c = ajouterCote(c, { id: r.id, a, b, mm: typeof r.mm === "number" ? r.mm : null, libelle: typeof r.libelle === "string" ? r.libelle : "" });
  }
  return c;
}

/**
 * Validation STRICTE (envoi au serveur) : la moindre entrée invalide refuse tout, avec la raison.
 * Évite d'enregistrer en silence moins que ce que l'écran montrait.
 */
export function validerCotes(v: unknown): { ok: true; cotes: CotesPhoto } | { ok: false; error: string } {
  if (!v || typeof v !== "object" || !Array.isArray((v as { cotes?: unknown }).cotes)) return { ok: false, error: "Cotes invalides." };
  const brutes = (v as { cotes: unknown[] }).cotes;
  if (brutes.length > MAX_COTES) return { ok: false, error: `Trop de cotes sur une photo (${MAX_COTES} au plus).` };
  const c = lireCotes(v);
  if (c.cotes.length !== brutes.length) return { ok: false, error: "Une cote est invalide (points confondus, identifiant en double ou valeurs hors bornes)." };
  for (const [i, x] of brutes.entries()) {
    const r = x as { a: PointRel; b: PointRel; mm: unknown };
    if ([r.a.x, r.a.y, r.b.x, r.b.y].some((n) => n < 0 || n > 1)) return { ok: false, error: `Cote ${i + 1} : point hors de la photo.` };
    if (r.mm !== null && r.mm !== undefined && (typeof r.mm !== "number" || !Number.isInteger(r.mm) || r.mm <= 0 || r.mm > MM_MAX)) return { ok: false, error: `Cote ${i + 1} : longueur invalide (mm entiers).` };
  }
  return { ok: true, cotes: c };
}

/** Où écrire la cote sur une image de `largeur` × `hauteur` px : milieu, angle (texte jamais à l'envers), longueur en px. */
export function placementCote(x: CotePhoto, largeur: number, hauteur: number): { ax: number; ay: number; bx: number; by: number; mx: number; my: number; angleDeg: number; longueurPx: number } {
  const ax = x.a.x * largeur, ay = x.a.y * hauteur, bx = x.b.x * largeur, by = x.b.y * hauteur;
  let angle = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle < -90) angle += 180;
  return { ax, ay, bx, by, mx: (ax + bx) / 2, my: (ay + by) / 2, angleDeg: Math.round(angle * 10) / 10, longueurPx: Math.hypot(bx - ax, by - ay) };
}
