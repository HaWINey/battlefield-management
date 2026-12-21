/**
 * Croquis de mesures — module PUR (client et serveur).
 *
 * Le croquis donne la FORME et l'ORDRE des murs, jamais leurs dimensions : un contour
 * dessiné au doigt (coins touchés un par un, ou trait continu) est redressé en murs
 * droits à angle droit, puis converti en murs de la fiche (directions E/S/O/N, sens
 * horaire, intérieur à droite — mêmes conventions que lib/fiches/geometrie.ts).
 *
 * Repère : celui de l'écran (x vers la droite = est, y vers le BAS = sud).
 */

import type { DirectionMur } from "./types";

export interface Pt { x: number; y: number }
export type Axe = "H" | "V";

/** Écart minimal (en unités du dessin) pour qu'un toucher crée un nouveau mur. */
export const PAS_MIN = 18;
/** Distance au premier coin sous laquelle un toucher referme le contour. */
export const RAYON_FERMETURE = 55;

const axeDe = (a: Pt, b: Pt): Axe => (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? "H" : "V");
const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
const memePoint = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;

export type ResultatCoin = { coins: Pt[]; ferme: false } | { coins: Pt[]; ferme: true };

/**
 * Ajoute un coin touché au contour ouvert `coins`.
 *  - le nouveau mur est redressé à l'horizontale ou à la verticale (le plus proche) ;
 *  - un mur dans le prolongement du précédent l'allonge ou le raccourcit au lieu d'en créer un ;
 *  - un toucher près du premier coin (≥ 3 murs) referme le contour.
 */
export function ajouterCoin(coins: Pt[], p: Pt, rayonFermeture = RAYON_FERMETURE, pasMin = PAS_MIN): ResultatCoin {
  if (coins.length === 0) return { coins: [p], ferme: false };
  if (coins.length >= 4 && dist(p, coins[0]) <= rayonFermeture) {
    const ferme = fermerContour(coins);
    if (ferme) return { coins: ferme, ferme: true };
  }
  const prec = coins[coins.length - 1];
  if (dist(p, prec) < pasMin) return { coins, ferme: false };
  const axe = axeDe(prec, p);
  const q: Pt = axe === "H" ? { x: p.x, y: prec.y } : { x: prec.x, y: p.y };
  if (coins.length >= 2 && axeDe(coins[coins.length - 2], prec) === axe) {
    // Même direction que le mur précédent : on le prolonge (ou on le raccourcit).
    const avant = coins.slice(0, -1);
    if (memePoint(avant[avant.length - 1], q)) return { coins: avant, ferme: false };
    return { coins: [...avant, q], ferme: false };
  }
  return { coins: [...coins, q], ferme: false };
}

/** Retire les coins inutiles d'un contour FERMÉ (murs nuls, murs dans le prolongement l'un de l'autre). */
export function nettoyer(coins: Pt[]): Pt[] {
  let c = coins.slice();
  for (let tour = 0; tour < 4 * coins.length + 4; tour++) {
    const n = c.length;
    if (n < 3) return c;
    let change = false;
    for (let i = 0; i < n; i++) {
      const a = c[(i - 1 + n) % n], b = c[i], d = c[(i + 1) % n];
      if (memePoint(a, b) || memePoint(b, d) || (Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - d.x) < 0.5) || (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - d.y) < 0.5)) {
        c = c.filter((_, j) => j !== i);
        change = true;
        break;
      }
    }
    if (!change) return c;
  }
  return c;
}

/** Aire signée (repère écran, y vers le bas) : > 0 = sens horaire à l'écran. */
export function aireSignee(c: Pt[]): number {
  let s = 0;
  for (let i = 0; i < c.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/** Deux murs non voisins qui se croisent ou se touchent → contour invalide. */
function seCroise(c: Pt[]): boolean {
  const n = c.length;
  const segs = c.map((a, i) => [a, c[(i + 1) % n]] as const);
  const chevauche = (a1: number, a2: number, b1: number, b2: number) => Math.max(Math.min(a1, a2), Math.min(b1, b2)) <= Math.min(Math.max(a1, a2), Math.max(b1, b2)) + 0.01;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // voisins par la fermeture
      const [p1, p2] = segs[i], [q1, q2] = segs[j];
      if (chevauche(p1.x, p2.x, q1.x, q2.x) && chevauche(p1.y, p2.y, q1.y, q2.y)) return true;
    }
  }
  return false;
}

/**
 * Referme un contour ouvert à angles droits : un ou deux murs de retour jusqu'au premier coin,
 * puis nettoyage, sens horaire, et départ au coin le plus en haut à gauche (premier mur vers l'est).
 * null si le résultat n'est pas une pièce (moins de 4 murs, contour qui se croise).
 */
export function fermerContour(ouvert: Pt[]): Pt[] | null {
  if (ouvert.length < 3) return null;
  const premier = ouvert[0];
  const dernier = ouvert[ouvert.length - 1];
  const axeDernier = axeDe(ouvert[ouvert.length - 2], dernier);
  // Coin de retour : on tourne à 90° après le dernier mur, puis on rejoint le premier coin.
  const retour: Pt = axeDernier === "H" ? { x: dernier.x, y: premier.y } : { x: premier.x, y: dernier.y };
  let c = nettoyer([...ouvert, retour]);
  if (c.length < 4 || c.length % 2 !== 0) return null;
  if (aireSignee(c) < 0) c = [c[0], ...c.slice(1).reverse()];
  if (seCroise(c)) return null;
  // Départ : coin le plus haut (puis le plus à gauche) — son mur sortant va vers l'est.
  let k = 0;
  c.forEach((p, i) => { if (p.y < c[k].y - 0.5 || (Math.abs(p.y - c[k].y) < 0.5 && p.x < c[k].x)) k = i; });
  return [...c.slice(k), ...c.slice(0, k)];
}

/** Ramer-Douglas-Peucker : garde les points qui s'écartent de plus de `eps` de la corde. */
function simplifier(points: Pt[], eps: number): Pt[] {
  if (points.length < 3) return points.slice();
  const a = points[0], b = points[points.length - 1];
  const L = dist(a, b) || 1;
  let max = 0, idx = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const d = L === 1 && memePoint(a, b) ? dist(a, p) : Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / L;
    if (d > max) { max = d; idx = i; }
  }
  if (max <= eps) return [a, b];
  return [...simplifier(points.slice(0, idx + 1), eps).slice(0, -1), ...simplifier(points.slice(idx), eps)];
}

/**
 * Trait continu → coins. Le trait est simplifié, chaque coin est posé comme un toucher
 * (même redressement). Si le trait revient près de son départ, le contour est refermé.
 * `deja` : coins déjà posés (on peut finir au trait un contour commencé au toucher).
 */
export function coinsDepuisTrait(trait: Pt[], deja: Pt[] = [], rayonFermeture = RAYON_FERMETURE): ResultatCoin {
  if (trait.length < 2) return { coins: deja, ferme: false };
  const xs = trait.map((p) => p.x), ys = trait.map((p) => p.y);
  const diag = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const sommets = simplifier(trait, Math.max(8, diag * 0.06));
  let r: ResultatCoin = { coins: deja, ferme: false };
  const pas = Math.max(PAS_MIN, diag * 0.07);
  for (const p of sommets) {
    r = ajouterCoin(r.coins, p, rayonFermeture, pas);
    if (r.ferme) return r;
  }
  // Trait refermé « à peu près » sur son départ : on ferme.
  if (r.coins.length >= 4 && dist(trait[trait.length - 1], r.coins[0]) <= Math.max(rayonFermeture, diag * 0.2)) {
    const ferme = fermerContour(r.coins);
    if (ferme) return { coins: ferme, ferme: true };
  }
  return r;
}

export interface MurCroquis {
  direction: DirectionMur;
  /** Longueur DESSINÉE (unités du dessin) : sert à dessiner tant que les mesures manquent. */
  longueurDessin: number;
}

/** Contour fermé (sens horaire) → murs de la fiche, dans l'ordre. */
export function mursDepuisContour(c: Pt[]): MurCroquis[] {
  return c.map((a, i) => {
    const b = c[(i + 1) % c.length];
    const dx = b.x - a.x, dy = b.y - a.y;
    const direction: DirectionMur = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "E" : "O") : (dy > 0 ? "S" : "N");
    return { direction, longueurDessin: Math.round(Math.hypot(dx, dy)) };
  });
}

const VECTEUR: Record<DirectionMur, [number, number]> = { E: [1, 0], S: [0, 1], O: [-1, 0], N: [0, -1] };

/** Coins d'un contour tracé à partir des directions et des longueurs (le dernier coin revient — ou pas — au départ). */
export function coinsDepuisMurs(murs: { direction: DirectionMur; longueur: number }[]): Pt[] {
  const pts: Pt[] = [{ x: 0, y: 0 }];
  for (const m of murs) {
    const p = pts[pts.length - 1];
    pts.push({ x: p.x + VECTEUR[m.direction][0] * m.longueur, y: p.y + VECTEUR[m.direction][1] * m.longueur });
  }
  return pts;
}

/**
 * Écart de fermeture quand TOUTES les longueurs sont connues (mm) : ce qu'il manque sur chaque axe
 * pour que le contour se referme. null tant qu'une longueur manque.
 */
export function ecartFermeture(murs: { direction: DirectionMur; mm: number | null }[]): { estOuest: number; nordSud: number } | null {
  if (murs.length < 4 || murs.some((m) => m.mm === null)) return null;
  const somme = (d: DirectionMur) => murs.filter((m) => m.direction === d).reduce((s, m) => s + (m.mm ?? 0), 0);
  return { estOuest: Math.abs(somme("E") - somme("O")), nordSud: Math.abs(somme("S") - somme("N")) };
}

/**
 * Nouvelle forme → murs : on GARDE l'identifiant (donc la mesure, la note et les photos) des murs
 * qui restent au même rang avec la même direction ; les autres sont nouveaux.
 */
export function reprendreMurs<M extends { ref: string; direction: DirectionMur }>(
  anciens: M[],
  nouveaux: MurCroquis[],
  nouvelleRef: () => string,
): { gardes: (M | null)[]; refs: string[] } {
  const gardes = nouveaux.map((n, i) => (anciens[i] && anciens[i].direction === n.direction ? anciens[i] : null));
  return { gardes, refs: gardes.map((g) => g?.ref ?? nouvelleRef()) };
}

/**
 * Position des deux boutons ronds de chaque mur (« mesure » et « photo ») : le long du mur, côté
 * intérieur, de part et d'autre de son milieu ; puis écartés les uns des autres tant que deux boutons
 * se chevauchent (murs courts, angles rentrants), en restant dans le dessin. `r` = rayon d'un bouton.
 */
export function placerBoutons(murs: { a: Pt; b: Pt }[], r: number, taille = 1000): { mesure: Pt; photo: Pt }[] {
  const pas = r * 1.15;
  const pts: Pt[] = [];
  for (const { a, b } of murs) {
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
    // Juste à l'INTÉRIEUR de la pièce (normale intérieure = (−dy, dx) en sens horaire) : le trait et
    // l'étiquette écrite à l'extérieur restent visibles.
    const c = { x: (a.x + b.x) / 2 - u.y * r * 1.35, y: (a.y + b.y) / 2 + u.x * r * 1.35 };
    pts.push({ x: c.x - u.x * pas, y: c.y - u.y * pas }, { x: c.x + u.x * pas, y: c.y + u.y * pas });
  }
  const min = 2 * r * 1.15;
  const borne = (v: number) => Math.min(taille - r, Math.max(r, v));
  for (let tour = 0; tour < 80; tour++) {
    let bouge = false;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const dx = pts[j].x - pts[i].x, dy = pts[j].y - pts[i].y;
        const d = Math.hypot(dx, dy);
        if (d >= min) continue;
        bouge = true;
        const [ux, uy] = d > 0.01 ? [dx / d, dy / d] : [Math.cos(i + j), Math.sin(i + j)];
        const k = (min - d) / 2 + 0.5;
        pts[i] = { x: borne(pts[i].x - ux * k), y: borne(pts[i].y - uy * k) };
        pts[j] = { x: borne(pts[j].x + ux * k), y: borne(pts[j].y + uy * k) };
      }
    }
    if (!bouge) break;
  }
  return murs.map((_, i) => ({ mesure: pts[2 * i], photo: pts[2 * i + 1] }));
}

// ── Un seul bouton « + » par mur ───────────────────────────────────────────────────────────────

/**
 * Position du bouton « + » de chaque mur : SUR le mur, en son milieu. Si deux boutons se touchent
 * (murs courts, angles rentrants), ils glissent le long de leur mur, puis au besoin un peu vers
 * l'intérieur de la pièce — jamais hors de leur mur. `r` = rayon d'un bouton.
 */
export function placerPlus(murs: { a: Pt; b: Pt }[], r: number, taille = 1000): Pt[] {
  const info = murs.map(({ a, b }) => {
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
    return { a, L, u, n: { x: -u.y, y: u.x } };
  });
  const t = info.map((m) => m.L / 2);
  const o = info.map(() => 0);
  const pos = (i: number) => ({ x: info[i].a.x + info[i].u.x * t[i] + info[i].n.x * o[i], y: info[i].a.y + info[i].u.y * t[i] + info[i].n.y * o[i] });
  const min = 2 * r * 1.12;
  const borne = (v: number) => Math.min(taille - r, Math.max(r, v));
  for (let tour = 0; tour < 120; tour++) {
    let bouge = false;
    for (let i = 0; i < murs.length; i++) {
      for (let j = i + 1; j < murs.length; j++) {
        const p = pos(i), q = pos(j);
        const dx = q.x - p.x, dy = q.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d >= min) continue;
        bouge = true;
        const [ux, uy] = d > 0.01 ? [dx / d, dy / d] : [Math.cos(i + j), Math.sin(i + j)];
        const k = (min - d) / 2 + 0.5;
        for (const [idx, s] of [[i, -1], [j, 1]] as const) {
          const m = info[idx];
          const mx = ux * k * s, my = uy * k * s;
          // Glisse le long du mur (sans sortir de ses bouts), puis vers l'intérieur (au plus 2,5 r).
          const marge = Math.min(r * 0.6, m.L / 2);
          t[idx] = Math.min(m.L - marge, Math.max(marge, t[idx] + mx * m.u.x + my * m.u.y));
          o[idx] = Math.min(r * 2.5, Math.max(0, o[idx] + Math.max(0, mx * m.n.x + my * m.n.y) + (d < min * 0.6 ? k * 0.3 : 0)));
        }
      }
    }
    if (!bouge) break;
  }
  return murs.map((_, i) => { const p = pos(i); return { x: borne(p.x), y: borne(p.y) }; });
}

/**
 * Un mur PARALLÈLE au mur `i` passe-t-il entre l'étiquette (boîte `q`) et le mur `i` ? `auBout` (étiquette posée
 * après le bout d'un mur court) : la droite du mur parallèle suffit (l'étiquette a « franchi » le décroché) ;
 * sinon, il faut que l'étiquette soit À CÔTÉ de ce mur (plus de 25 % de sa longueur en vis-à-vis).
 */
export function murEntre(murs: { a: Pt; b: Pt }[], i: number, q: Boite, auBout = false): boolean {
  const vert = (m: { a: Pt; b: Pt }) => Math.abs(m.b.y - m.a.y) > Math.abs(m.b.x - m.a.x);
  const v = vert(murs[i]);
  const co = v ? murs[i].a.x : murs[i].a.y, cl = v ? q.x : q.y;
  const [l0, l1] = v ? [q.y - q.h / 2, q.y + q.h / 2] : [q.x - q.w / 2, q.x + q.w / 2];
  return murs.some((m, j) => {
    if (j === i || vert(m) !== v) return false;
    const cm = v ? m.a.x : m.a.y;
    if (!(Math.min(co, cl) + 0.5 < cm && cm < Math.max(co, cl) - 0.5)) return false;
    if (auBout) return true;
    const [s0, s1] = v ? [Math.min(m.a.y, m.b.y), Math.max(m.a.y, m.b.y)] : [Math.min(m.a.x, m.b.x), Math.max(m.a.x, m.b.x)];
    return Math.min(l1, s1) - Math.max(l0, s0) > (l1 - l0) * 0.25;
  });
}

/** Boîte alignée sur les axes, par son CENTRE. */
export interface Boite { x: number; y: number; w: number; h: number }

const seChevauchent = (p: Boite, q: Boite, marge = 0) =>
  Math.abs(p.x - q.x) * 2 < p.w + q.w + 2 * marge && Math.abs(p.y - q.y) * 2 < p.h + q.h + 2 * marge;

/** Le segment [a, b] traverse-t-il la boîte (agrandie de `marge`) ? (Liang-Barsky) */
function segmentDansBoite(a: Pt, b: Pt, q: Boite, marge = 0): boolean {
  const x0 = q.x - q.w / 2 - marge, x1 = q.x + q.w / 2 + marge, y0 = q.y - q.h / 2 - marge, y1 = q.y + q.h / 2 + marge;
  const dx = b.x - a.x, dy = b.y - a.y;
  let t0 = 0, t1 = 1;
  for (const [p, r] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]] as const) {
    if (p === 0) { if (r < 0) return false; continue; }
    const t = r / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return t0 <= t1;
}

/**
 * Place la longueur écrite de chaque mur, À L'EXTÉRIEUR et LE LONG du mur (texte tourné pour un mur vertical),
 * sans toucher une autre longueur, un bouton « + », ni un mur, et sans sortir du dessin.
 *
 * Candidats essayés du meilleur au pire : au milieu, collée au mur (`base`) ; puis glissée le long du mur
 * (jusqu'à 30 % de chaque côté du milieu) ; puis un peu plus loin (`base + pas`, au plus 2 pas). Glisser passe
 * AVANT s'éloigner : dans un angle rentrant serré, la longueur reste près de son mur au lieu de s'en écarter.
 * Si le dehors est trop étroit (décroché plus petit que l'étiquette), la longueur passe du côté INTÉRIEUR de
 * son mur, juste au-delà du « + ». Les murs sont placés un à un (les courts d'abord) ; comme une longueur posée
 * peut prendre la seule place d'une voisine, plusieurs ordres sont essayés (chaque mur en premier tour à tour) et
 * la disposition la moins coûteuse est gardée. Si aucune place n'est libre, celle qui touche le moins est gardée.
 *
 * `tailles[i]` = longueur × épaisseur de l'étiquette ; `rPlus` = rayon d'un « + » ; `marge` = espace libre exigé.
 */
export function placerEtiquettes(
  murs: { a: Pt; b: Pt }[],
  tailles: { long: number; ep: number }[],
  plus: Pt[],
  o: { rPlus: number; base: number; pas: number; marge: number; taille?: number },
): { c: Pt; vertical: boolean; boite: Boite }[] {
  const taille = o.taille ?? 1000;
  const boitesPlus = plus.map((p) => ({ x: p.x, y: p.y, w: 2 * o.rPlus, h: 2 * o.rPlus }));
  const parLongueur = murs.map((_, i) => i).sort((i, j) => dist(murs[i].a, murs[i].b) - dist(murs[j].a, murs[j].b));
  const ordres = [parLongueur, ...parLongueur.map((i) => [i, ...parLongueur.filter((j) => j !== i)])];
  let meilleur: { res: { c: Pt; vertical: boolean; boite: Boite }[]; total: number } | null = null;
  for (const ordre of ordres) {
    const r = disposer(ordre);
    if (!meilleur || r.total < meilleur.total - 1e-9) meilleur = r;
    if (meilleur.total < 1e-9) break;
  }
  return meilleur!.res;

  function disposer(ordre: number[]) {
  const resultat: ({ c: Pt; vertical: boolean; boite: Boite } | null)[] = murs.map(() => null);
  const posees: Boite[] = [];
  let total = 0;
  for (const i of ordre) {
    const { a, b } = murs[i];
    const L = dist(a, b) || 1;
    const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
    const ext = { x: u.y, y: -u.x }; // normale extérieure (intérieur à droite, repère écran)
    const vertical = Math.abs(u.y) > 0.5;
    const { long, ep } = tailles[i];
    const [w, h] = vertical ? [ep, long] : [long, ep];
    // Glissements le long du mur (unités du dessin) : jusqu'à 30 % de la longueur du mur ; un mur PLUS COURT que
    // son étiquette peut aussi la faire déborder d'un côté (elle reste toujours en face de son mur).
    const glisses = [0, -0.1, 0.1, -0.2, 0.2, -0.3, 0.3].map((f) => f * L);
    const auBout: number[] = []; // mur court : étiquette juste APRÈS un bout du mur, dans son prolongement
    if (long > L * 0.6) {
      const d0 = Math.max(0, (long - L) / 2) + o.marge;
      for (const d of [d0, d0 + long * 0.2, d0 + long * 0.4]) if (d < (long + L) / 2 - Math.min(L, long) * 0.3) glisses.push(-d, d);
      const fin = (L + long) / 2 + o.marge;
      auBout.push(-fin, fin, -(fin + o.pas), fin + o.pas);
    }
    let meilleure: { boite: Boite; cout: number } | null = null;
    // Dehors : 3 éloignements ; dedans (repli) : de près du mur jusqu'au-delà du « + » (qui peut entrer de 2,5 r).
    const essais = [0, 1, 2].map((k) => ({ k, s: 1, off: o.base + o.pas * k, cout: k }))
      .concat(auBout.length ? [0, 1, 2].flatMap((k) => [1, -1].map((cote) => ({ k, s: cote, off: o.base + o.pas * k, cout: 2.5 + k, bout: true }))) : [])
      .concat([0, 1, 2, 3, 4].map((k) => ({ k, s: -1, off: o.base + o.pas * k, cout: 3 + k })))
      .concat([{ k: 5, s: -1, off: 3.5 * o.rPlus + o.base / 2 + o.pas, cout: 8 }]);
    for (const { s: cote, off: off0, cout: coutBase, bout } of essais as { s: number; off: number; cout: number; bout?: boolean }[]) {
      for (const g of bout ? auBout : glisses) {
        const off = (off0 + ep / 2) * cote;
        const c = { x: (a.x + b.x) / 2 + u.x * g + ext.x * off, y: (a.y + b.y) / 2 + u.y * g + ext.y * off };
        const q: Boite = { x: c.x, y: c.y, w, h };
        let cout = 0;
        for (const p of posees) if (seChevauchent(p, q, o.marge)) cout += 10;
        for (const p of boitesPlus) if (seChevauchent(p, q, o.marge)) cout += 10;
        murs.forEach((m) => { if (segmentDansBoite(m.a, m.b, q, o.marge / 2)) cout += 10; });
        if (c.x - w / 2 < 0 || c.x + w / 2 > taille || c.y - h / 2 < 0 || c.y + h / 2 > taille) cout += 10; // coupée par le bord du dessin
        // jamais un mur PARALLÈLE entre la longueur et son mur (passée de l'autre côté d'un décroché, on la lirait
        // comme la longueur du voisin)
        if (murEntre(murs, i, q, !!bout)) cout += 4;
        cout += coutBase + (Math.abs(g) / Math.max(L, long)) * 2; // préférence : dehors collée au mur, puis au milieu
        if (!meilleure || cout < meilleure.cout) meilleure = { boite: q, cout };
      }
    }
    const q = meilleure!.boite;
    posees.push(q);
    total += meilleure!.cout;
    resultat[i] = { c: { x: q.x, y: q.y }, vertical, boite: q };
  }
  return { res: resultat as { c: Pt; vertical: boolean; boite: Boite }[], total };
  }
}

/** Deux boîtes se touchent-elles (avec un espace libre `marge`) ? Exporté pour les tests et l'écran. */
export const boitesSeTouchent = seChevauchent;
export const murTraverseBoite = segmentDansBoite;

// ── Correction de la forme après coup ─────────────────────────────────────────────────────────

/** Contour FERMÉ quelconque → contour propre (nettoyé, sens horaire, départ en haut à gauche) ou null. */
export function normaliser(c0: Pt[]): Pt[] | null {
  let c = nettoyer(c0);
  if (c.length < 4 || c.length % 2 !== 0) return null;
  for (let i = 0; i < c.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length];
    if (Math.abs(a.x - b.x) > 0.5 && Math.abs(a.y - b.y) > 0.5) return null; // mur en biais
  }
  if (aireSignee(c) < 0) c = [c[0], ...c.slice(1).reverse()];
  if (seCroise(c)) return null;
  let k = 0;
  c.forEach((p, i) => { if (p.y < c[k].y - 0.5 || (Math.abs(p.y - c[k].y) < 0.5 && p.x < c[k].x)) k = i; });
  return [...c.slice(k), ...c.slice(0, k)];
}

const horizontal = (a: Pt, b: Pt) => Math.abs(a.y - b.y) < 0.5;

/**
 * Déplace le coin `i` en `p` en gardant les angles droits : le voisin relié par un mur horizontal
 * suit en hauteur, celui relié par un mur vertical suit en largeur. Contour brut (à normaliser).
 */
export function deplacerCoinBrut(c: Pt[], i: number, p: Pt): Pt[] {
  const n = c.length;
  const r = c.map((q) => ({ ...q }));
  for (const v of [(i - 1 + n) % n, (i + 1) % n]) {
    if (horizontal(c[v], c[i])) r[v].y = p.y;
    else r[v].x = p.x;
  }
  r[i] = { ...p };
  return r;
}
export const deplacerCoin = (c: Pt[], i: number, p: Pt): Pt[] | null => normaliser(deplacerCoinBrut(c, i, p));

/**
 * Ajoute un décroché sur le mur `i` (de c[i] à c[i+1]) à la fraction `f` de sa longueur : la 2e moitié
 * du mur recule de `profondeur` vers l'intérieur. Deux coins de plus. null si la forme devient invalide.
 */
export function ajouterDecroche(c: Pt[], i: number, f: number, profondeur: number): Pt[] | null {
  const n = c.length;
  const a = c[i], b = c[(i + 1) % n];
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
  const nn = { x: -u.y, y: u.x };
  const p = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  const p2 = { x: p.x + nn.x * profondeur, y: p.y + nn.y * profondeur };
  const b2 = { x: b.x + nn.x * profondeur, y: b.y + nn.y * profondeur };
  const r = [...c.slice(0, i + 1), p, p2];
  if (i + 1 < n) r.push(b2, ...c.slice(i + 2));
  else r[0] = b2; // mur de fermeture : son bout est le premier coin
  return normaliser(r);
}

/**
 * Ajoute un REDAN sur le mur `i`, centré à la fraction `f` de sa longueur : une saillie de `largeur` qui
 * avance de `profondeur` vers l'intérieur (cheminée, gaine, colonne engagée) ou, avec une profondeur
 * NÉGATIVE, une niche qui recule. Les deux bouts du mur ne bougent pas. Quatre coins de plus ; null si
 * le redan ne tient pas sur le mur ou si la forme devient invalide.
 */
export function ajouterRedan(c: Pt[], i: number, f: number, largeur: number, profondeur: number): Pt[] | null {
  const n = c.length;
  const a = c[i], b = c[(i + 1) % n];
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if (L < 1 || largeur <= 0 || !profondeur || largeur >= L - 2) return null;
  const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
  const nn = { x: -u.y, y: u.x };
  // Le redan reste entre les deux bouts, à au moins 1 du coin.
  const d0 = Math.max(1, Math.min(L - largeur - 1, f * L - largeur / 2));
  const p1 = { x: a.x + u.x * d0, y: a.y + u.y * d0 };
  const p4 = { x: p1.x + u.x * largeur, y: p1.y + u.y * largeur };
  const p2 = { x: p1.x + nn.x * profondeur, y: p1.y + nn.y * profondeur };
  const p3 = { x: p4.x + nn.x * profondeur, y: p4.y + nn.y * profondeur };
  const r = normaliser([...c.slice(0, i + 1), p1, p2, p3, p4, ...c.slice(i + 1)]);
  return r && r.length === n + 4 ? r : null;
}

/**
 * Retire le coin `i` : il est remplacé par le coin opposé du rectangle formé avec ses deux voisins,
 * ce qui efface un décroché (ou coupe un bras de la pièce). null si la pièce n'aurait plus de sens.
 */
export function retirerCoin(c: Pt[], i: number): Pt[] | null {
  const n = c.length;
  if (n <= 4) return null;
  const a = c[(i - 1 + n) % n], b = c[(i + 1) % n];
  const q = { x: a.x + b.x - c[i].x, y: a.y + b.y - c[i].y };
  const r = c.slice();
  r[i] = q;
  const res = normaliser(r);
  return res && res.length < n ? res : null;
}

/**
 * Après une correction de forme : quel ancien mur devient quel nouveau mur ? Un nouveau mur reprend
 * l'ancien de même direction et de même sens qui le recouvre le plus — sur la même ligne d'abord, sinon
 * déplacé parallèlement (coin tiré) — chaque ancien au plus une fois. `inchange` = même longueur (la mesure reste vraie). Les anciens non repris
 * sont dans `disparus`.
 */
export function reassocierMurs(
  anciens: { ref: string; a: Pt; b: Pt }[],
  nouveaux: { a: Pt; b: Pt }[],
): { refs: (string | null)[]; inchange: boolean[]; disparus: string[] } {
  const span = (a: Pt, b: Pt) => (horizontal(a, b) ? [Math.min(a.x, b.x), Math.max(a.x, b.x), a.y, 0] : [Math.min(a.y, b.y), Math.max(a.y, b.y), a.x, 1]);
  const sens = (a: Pt, b: Pt) => Math.sign(b.x - a.x) * 2 + Math.sign(b.y - a.y);
  const paires: { i: number; j: number; rec: number }[] = [];
  nouveaux.forEach((nv, i) => {
    const [n0, n1, nl, nax] = span(nv.a, nv.b);
    anciens.forEach((an, j) => {
      if (sens(an.a, an.b) !== sens(nv.a, nv.b)) return;
      const [a0, a1, al, aax] = span(an.a, an.b);
      if (aax !== nax) return;
      const rec = Math.min(a1, n1) - Math.max(a0, n0);
      const decalage = Math.abs(al - nl);
      // Même ligne d'abord ; sinon un mur simplement déplacé (coin tiré) garde son identité.
      if (rec > 0.5) paires.push({ i, j, rec: (decalage < 0.5 ? 1e6 : 0) + rec - decalage });
    });
  });
  paires.sort((p, q) => q.rec - p.rec);
  const refs: (string | null)[] = nouveaux.map(() => null);
  const pris = new Set<number>();
  for (const p of paires) {
    if (refs[p.i] !== null || pris.has(p.j)) continue;
    refs[p.i] = anciens[p.j].ref;
    pris.add(p.j);
  }
  const inchange = nouveaux.map((nv, i) => {
    const j = anciens.findIndex((a) => a.ref === refs[i]);
    // La mesure d'un mur est une LONGUEUR : un mur seulement déplacé (même longueur) la garde.
    return j >= 0 && Math.abs(dist(anciens[j].a, anciens[j].b) - dist(nv.a, nv.b)) < 0.5;
  });
  return { refs, inchange, disparus: anciens.filter((_, j) => !pris.has(j)).map((a) => a.ref) };
}

// ── Superficie, périmètre, surface des murs ───────────────────────────────────────────────────

const MM_PAR_PI = 304.8;
/**
 * Seulement si TOUS les murs sont mesurés et que le contour se referme (à `toleranceMm` près, arrondi des
 * conversions) : sinon null — jamais un chiffre faux. Surface des murs = périmètre × hauteur (brute :
 * portes et fenêtres non retirées), null sans hauteur de plafond.
 */
export function mesuresPiece(
  murs: { direction: DirectionMur; mm: number | null }[],
  plafondMm: number | null,
  toleranceMm = 3,
): { pi2: number; m2: number; perimetrePi: number; perimetreM: number; mursPi2: number | null; mursM2: number | null } | null {
  const e = ecartFermeture(murs);
  if (!e || e.estOuest > toleranceMm || e.nordSud > toleranceMm) return null;
  const pts = coinsDepuisMurs(murs.map((m) => ({ direction: m.direction, longueur: m.mm! })));
  const aireMm2 = Math.abs(aireSignee(pts.slice(0, -1)));
  const perim = murs.reduce((s, m) => s + m.mm!, 0);
  const murMm2 = plafondMm ? perim * plafondMm : null;
  return {
    pi2: aireMm2 / (MM_PAR_PI * MM_PAR_PI),
    m2: aireMm2 / 1e6,
    perimetrePi: perim / MM_PAR_PI,
    perimetreM: perim / 1000,
    mursPi2: murMm2 === null ? null : murMm2 / (MM_PAR_PI * MM_PAR_PI),
    mursM2: murMm2 === null ? null : murMm2 / 1e6,
  };
}

/**
 * Coins du dessin remis EXACTEMENT à angle droit selon la direction de chaque mur (les longueurs dessinées
 * sont arrondies : sans ça, le mur de fermeture peut pencher d'une unité et toute correction est refusée).
 */
export function orthogonaliser(coins: Pt[], directions: DirectionMur[]): Pt[] {
  const n = coins.length;
  const c = coins.map((p) => ({ ...p }));
  if (n < 4 || directions.length !== n) return c;
  for (let i = 0; i < n - 1; i++) {
    if (directions[i] === "E" || directions[i] === "O") c[i + 1].y = c[i].y;
    else c[i + 1].x = c[i].x;
  }
  // Mur de fermeture (dernier coin → premier).
  if (directions[n - 1] === "E" || directions[n - 1] === "O") c[n - 1].y = c[0].y;
  else c[n - 1].x = c[0].x;
  return c;
}
