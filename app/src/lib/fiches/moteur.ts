/**
 * Moteur de calcul d'une pièce — PUR (aucune dépendance). Plan mesures-reekon, § 1.2.
 *
 * Entrées : les longueurs des murs, leurs caps supposés (un mur « d'équerre » a un cap connu, un mur en
 * biais un cap libre) et des mesures de contrôle entre deux coins (diagonales). Sortie : la position de
 * chaque coin par ajustement aux moindres carrés, l'écart de chaque mesure, la mesure la plus suspecte
 * et la prochaine diagonale à prendre.
 *
 * Repère : mm, x vers l'est, y vers le SUD (comme l'écran) ; cap en degrés, 0 = est, 90 = sud, sens
 * horaire à l'écran. Coin i = début du mur i ; les murs se suivent et le dernier revient au coin 0.
 */

export interface MurMoteur {
  /** Longueur mesurée (mm) ; null = pas mesurée (elle est alors déduite). */
  mm: number | null;
  /** Vrai = mesure approximative (poids faible). */
  estimee?: boolean;
  /** Cap supposé du mur, en degrés. */
  cap: number;
  /** « equerre » : cap présumé juste (maison bâtie d'équerre) ; « mesure » : angle relevé ; « libre » : mur en biais, cap à calculer. */
  capConnu: "equerre" | "mesure" | "libre";
  /** Longueur du dessin, pour amorcer le calcul quand la mesure manque. */
  dessinMm?: number;
}

export interface ControleMoteur {
  /** Coins reliés (indices de mur : coin i = début du mur i). */
  de: number;
  a: number;
  mm: number;
  estimee?: boolean;
}

export type RefMesure = { genre: "mur"; index: number } | { genre: "controle"; index: number };

export interface ResultatMoteur {
  /** n coins (le contour ajusté est fermé). */
  coins: [number, number][];
  /** Cap ajusté de chaque mur (degrés, 0–360). */
  caps: number[];
  /** Longueur ajustée de chaque mur (mm). */
  longueurs: number[];
  /** Écart (mm) entre chaque mesure entrée et la pièce ajustée ; positif = la mesure est plus longue que la pièce. */
  ecarts: { ref: RefMesure; mm: number }[];
  /** Écart de fermeture des mesures BRUTES avec les caps supposés (mm) ; null si une longueur manque. */
  fermetureBrute: number | null;
  /** Plus grand écart absolu (mm). */
  pireEcart: number;
  /** La mesure qui, retirée, fait tout concorder ; null si rien ne ressort. */
  suspecte: { ref: RefMesure; ecartMm: number } | null;
  /** Écart d'équerre de chaque coin (degrés) : angle intérieur − l'angle supposé. */
  horsEquerre: number[];
  /** Nombre de contraintes en surplus, équerres présumées comprises (0 = rien ne vérifie rien). */
  surplus: number;
  /** Nombre de VRAIES mesures en surplus (longueurs, diagonales, angles relevés) : ce qui vérifie réellement la pièce. */
  verifications: number;
  /** Diagonale conseillée pour gagner le plus de certitude ; null si la pièce est déjà bien tenue. */
  prochaine: { de: number; a: number } | null;
  /** 0–100 : part des mesures faites, redondance, et concordance. */
  confiance: number;
}

const RAD = Math.PI / 180;
// Précisions (mm, 1 écart type) : ruban ou laser confirmé, mesure estimée, cote absente (déduite).
const S_CONFIRMEE = 1.5, S_ESTIMEE = 40, S_ABSENTE = 4000;
// Caps : présumé d'équerre (une maison n'est jamais parfaite), angle relevé, mur en biais.
const S_CAP: Record<MurMoteur["capConnu"], number> = { equerre: 1.0 * RAD, mesure: 0.3 * RAD, libre: 60 * RAD };
const S_FERMETURE = 0.3;
/** Sous cet écart, une mesure concorde (précision d'une prise au ruban ou au laser, deux fois). */
export const TOLERANCE_ECART_MM = 6;

function resoudreLineaire(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((l, i) => [...l, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const k = M[r][c] / M[c][c];
      if (k) for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let j = r + 1; j < n; j++) s -= M[r][j] * x[j];
    x[r] = s / M[r][r];
  }
  return x;
}

function coinsDe(caps: number[], longs: number[]): [number, number][] {
  const pts: [number, number][] = [[0, 0]];
  for (let i = 0; i < caps.length; i++) pts.push([pts[i][0] + longs[i] * Math.cos(caps[i]), pts[i][1] + longs[i] * Math.sin(caps[i])]);
  return pts;
}

interface Ajustement { caps: number[]; longs: number[]; cout: number }

/** Ajustement aux moindres carrés (Levenberg-Marquardt) ; `sans` = une mesure laissée de côté. */
function ajuster(murs: MurMoteur[], controles: ControleMoteur[], sans: RefMesure | null): Ajustement {
  const n = murs.length;
  const cap0 = murs.map((m) => m.cap * RAD);
  const long0 = murs.map((m) => m.mm ?? m.dessinMm ?? 2000);
  const sLong = murs.map((m, i) => (m.mm === null || (sans?.genre === "mur" && sans.index === i) ? S_ABSENTE : m.estimee ? S_ESTIMEE : S_CONFIRMEE));
  const ctl = controles.filter((_, i) => !(sans?.genre === "controle" && sans.index === i));
  // Inconnues : caps des murs 1..n-1 (le mur 0 fixe l'orientation), puis les n longueurs.
  const versU = (caps: number[], longs: number[]) => [...caps.slice(1), ...longs];
  const deU = (u: number[]) => ({ caps: [cap0[0], ...u.slice(0, n - 1)], longs: u.slice(n - 1) });
  const residus = (u: number[]): number[] => {
    const { caps, longs } = deU(u);
    const pts = coinsDe(caps, longs);
    const r = [pts[n][0] / S_FERMETURE, pts[n][1] / S_FERMETURE];
    for (let i = 0; i < n; i++) r.push((longs[i] - long0[i]) / sLong[i]);
    for (let i = 1; i < n; i++) r.push((caps[i] - cap0[i]) / S_CAP[murs[i].capConnu]);
    for (const c of ctl) r.push((Math.hypot(pts[c.a][0] - pts[c.de][0], pts[c.a][1] - pts[c.de][1]) - c.mm) / (c.estimee ? S_ESTIMEE : S_CONFIRMEE));
    return r;
  };
  const cout = (r: number[]) => r.reduce((s, v) => s + v * v, 0);
  let u = versU(cap0, long0);
  let r = residus(u);
  let c = cout(r);
  let lambda = 1e-3;
  const m = u.length;
  for (let it = 0; it < 60; it++) {
    // Jacobienne numérique.
    const J: number[][] = r.map(() => new Array<number>(m).fill(0));
    for (let j = 0; j < m; j++) {
      const h = j < n - 1 ? 1e-6 : 1e-3;
      const v = [...u]; v[j] += h;
      const rv = residus(v);
      for (let k = 0; k < r.length; k++) J[k][j] = (rv[k] - r[k]) / h;
    }
    const JtJ: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(0));
    const Jtr = new Array<number>(m).fill(0);
    for (let k = 0; k < r.length; k++) for (let a = 0; a < m; a++) {
      const ja = J[k][a];
      if (!ja) continue;
      Jtr[a] += ja * r[k];
      for (let b = a; b < m; b++) JtJ[a][b] += ja * J[k][b];
    }
    for (let a = 0; a < m; a++) for (let b = 0; b < a; b++) JtJ[a][b] = JtJ[b][a];
    let mieux = false;
    for (let essai = 0; essai < 8; essai++) {
      const A = JtJ.map((l, a) => l.map((v, b) => (a === b ? v * (1 + lambda) + 1e-12 : v)));
      const pas = resoudreLineaire(A, Jtr.map((v) => -v));
      if (pas) {
        const v = u.map((x, j) => x + pas[j]);
        const rv = residus(v);
        const cv = cout(rv);
        if (cv < c) {
          const gain = c - cv;
          u = v; r = rv; c = cv; lambda = Math.max(lambda / 4, 1e-9); mieux = true;
          if (gain < 1e-9 * (1 + c)) it = 1e9;
          break;
        }
      }
      lambda *= 6;
    }
    if (!mieux) break;
  }
  return { ...deU(u), cout: c };
}

const norme = (deg: number) => ((deg % 360) + 360) % 360;
/** Écart signé entre deux caps, ramené à ]−180, 180]. */
const ecartCap = (a: number, b: number) => { const d = norme(a - b); return d > 180 ? d - 360 : d; };

export function calculerPiece(murs: MurMoteur[], controles: ControleMoteur[] = []): ResultatMoteur | null {
  const n = murs.length;
  if (n < 3) return null;
  const ctl = controles.filter((c) => c.de !== c.a && c.de >= 0 && c.a >= 0 && c.de < n && c.a < n && c.mm > 0);
  const base = ajuster(murs, ctl, null);
  const pts = coinsDe(base.caps, base.longs);
  const ecarts: ResultatMoteur["ecarts"] = [];
  murs.forEach((m, i) => { if (m.mm !== null) ecarts.push({ ref: { genre: "mur", index: i }, mm: m.mm - base.longs[i] }); });
  ctl.forEach((c, i) => ecarts.push({ ref: { genre: "controle", index: controles.indexOf(c) === -1 ? i : controles.indexOf(c) }, mm: c.mm - Math.hypot(pts[c.a][0] - pts[c.de][0], pts[c.a][1] - pts[c.de][1]) }));
  const pireEcart = ecarts.reduce((s, e) => Math.max(s, Math.abs(e.mm)), 0);

  const complet = murs.every((m) => m.mm !== null);
  let fermetureBrute: number | null = null;
  if (complet) {
    const brut = coinsDe(murs.map((m) => m.cap * RAD), murs.map((m) => m.mm!));
    fermetureBrute = Math.hypot(brut[n][0], brut[n][1]);
  }

  // Degrés de liberté de la forme : (n − 1) caps + n longueurs − 2 (fermeture) ; chaque cap tenu
  // (équerre, mesuré), chaque longueur et chaque diagonale en fixe un.
  const mesures = murs.filter((m) => m.mm !== null).length + ctl.length + murs.slice(1).filter((m) => m.capConnu !== "libre").length;
  const surplus = Math.max(0, mesures - (2 * n - 3));
  const reelles = murs.filter((m) => m.mm !== null).length + ctl.length + murs.slice(1).filter((m) => m.capConnu === "mesure").length;
  const verifications = Math.max(0, reelles - (2 * n - 3));

  // Mesure suspecte : celle dont le retrait fait presque tout concorder (seulement s'il y a du surplus).
  let suspecte: ResultatMoteur["suspecte"] = null;
  if (pireEcart > TOLERANCE_ECART_MM && surplus >= 2) {
    let meilleur: { ref: RefMesure; cout: number } | null = null;
    for (const e of ecarts) {
      if (Math.abs(e.mm) < 1) continue;
      const a = ajuster(murs, ctl, e.ref.genre === "controle" ? { genre: "controle", index: ctl.indexOf(controles[e.ref.index]) } : e.ref);
      if (!meilleur || a.cout < meilleur.cout) meilleur = { ref: e.ref, cout: a.cout };
    }
    if (meilleur && meilleur.cout < base.cout * 0.1) {
      const sansElle = ajuster(murs, ctl, meilleur.ref.genre === "controle" ? { genre: "controle", index: ctl.indexOf(controles[meilleur.ref.index]) } : meilleur.ref);
      const p = coinsDe(sansElle.caps, sansElle.longs);
      const attendu = meilleur.ref.genre === "mur" ? sansElle.longs[meilleur.ref.index]
        : Math.hypot(p[controles[meilleur.ref.index].a][0] - p[controles[meilleur.ref.index].de][0], p[controles[meilleur.ref.index].a][1] - p[controles[meilleur.ref.index].de][1]);
      const entree = meilleur.ref.genre === "mur" ? murs[meilleur.ref.index].mm! : controles[meilleur.ref.index].mm;
      suspecte = { ref: meilleur.ref, ecartMm: Math.round(entree - attendu) };
    }
  }

  const caps = base.caps.map((c) => norme(c / RAD));
  // Angle au coin i (entre le mur d'avant et le mur i), comparé à l'angle supposé.
  const horsEquerre = murs.map((_, i) => {
    const j = (i - 1 + n) % n;
    return ecartCap(caps[i] - caps[j], murs[i].cap - murs[j].cap);
  });

  // Prochaine diagonale : sans surplus, la plus longue diagonale pas encore prise (elle tient le mieux les angles).
  let prochaine: ResultatMoteur["prochaine"] = null;
  if (complet && verifications < 1) {
    let dMax = 0;
    for (let a = 0; a < n; a++) for (let b = a + 2; b < n; b++) {
      if (a === 0 && b === n - 1) continue; // voisins par le dernier mur
      if (ctl.some((c) => (c.de === a && c.a === b) || (c.de === b && c.a === a))) continue;
      const d = Math.hypot(pts[b][0] - pts[a][0], pts[b][1] - pts[a][1]);
      if (d > dMax) { dMax = d; prochaine = { de: a, a: b }; }
    }
  }

  const partMesuree = murs.filter((m) => m.mm !== null && !m.estimee).length / n;
  // Sans aucune diagonale, l'équerre n'est qu'une supposition : la confiance plafonne.
  const partVerifiee = verifications >= 1 ? 1 : reelles >= 2 * n - 3 ? 0.5 : 0;
  const concordance = suspecte ? 0.4 : pireEcart <= TOLERANCE_ECART_MM ? 1 : Math.max(0, 1 - (pireEcart - TOLERANCE_ECART_MM) / 60);
  const confiance = Math.round(100 * partMesuree * (0.6 + 0.4 * partVerifiee) * concordance);

  return { coins: pts.slice(0, n) as [number, number][], caps, longueurs: base.longs, ecarts, fermetureBrute, pireEcart, suspecte, horsEquerre, surplus, verifications, prochaine, confiance };
}
