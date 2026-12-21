/**
 * Liste de coupe optimisée (plinthes, moulures, cadrages, comptoirs) — module PUR. Plan mesures-reekon, § 10.
 *
 * Problème de découpe 1D : des pièces demandées (longueur, quantité) à tirer de longueurs vendues en magasin
 * (8, 12, 16 pi par défaut, paramétrable). On cherche le moins de longueur ACHETÉE, puis le moins de longueurs.
 *
 *   - Petites listes (≤ 12 pièces après dépliage) : solution EXACTE par programmation dynamique sur les sous-ensembles.
 *   - Au-delà : « first fit decreasing » amélioré : meilleure place (best fit), plusieurs stratégies d'ouverture
 *     d'une nouvelle longueur, réduction de chaque longueur à la plus courte qui suffit, puis tentative de vider
 *     les longueurs les moins remplies en redistribuant leurs pièces. La meilleure stratégie est gardée.
 *
 * Conventions :
 *   - `longueurMm` d'une pièce = longueur au LONG POINT (coupe d'onglet comprise) ; `onglets` (0, 1 ou 2) est noté sur
 *     le plan de coupe pour le menuisier, il ne change pas la longueur.
 *   - Trait de scie (`traitMm`) : chaque coupe en consomme un ; la dernière pièce peut finir pile au bout de la longueur.
 *   - `margeBoutMm` : bout d'usine retranché au début de chaque longueur (bout abîmé, pas d'équerre).
 *   - Pièce plus longue que la plus grande longueur vendue : coupée en morceaux aboutés si `jointPermis` (défaut vrai),
 *     sinon signalée en erreur (un comptoir d'un seul morceau, par exemple).
 */

export interface PieceDemandee {
  libelle: string;
  /** Longueur au long point (mm entiers). */
  longueurMm: number;
  quantite?: number;
  /** Coupes d'onglet aux bouts (0, 1 ou 2), notées sur le plan de coupe. */
  onglets?: 0 | 1 | 2;
  /** Vrai (défaut) : une pièce trop longue peut être aboutée (joint). Faux : erreur si elle dépasse la plus grande longueur. */
  jointPermis?: boolean;
}

export interface OptionsCoupe {
  /** Longueurs vendues (mm). Défaut : 8, 12 et 16 pi. */
  stocksMm?: number[];
  /** Trait de scie (mm). Défaut : 3 mm (1/8 po). */
  traitMm?: number;
  /** Bout retranché au début de chaque longueur (mm). Défaut : 0. */
  margeBoutMm?: number;
  /** Une chute plus longue que ceci est gardée comme « réutilisable ». Défaut : 300 mm. */
  chuteUtileMinMm?: number;
}

export interface CoupePlacee {
  libelle: string;
  longueurMm: number;
  onglets: 0 | 1 | 2;
  /** Position du début de la pièce sur la longueur (mm depuis le bout). */
  positionMm: number;
  /** Morceau d'une pièce aboutée : n de sur. */
  partie?: { n: number; sur: number };
}

export interface BarreCoupe {
  stockMm: number;
  coupes: CoupePlacee[];
  chuteMm: number;
  chuteUtile: boolean;
}

export interface ResultatCoupe {
  barres: BarreCoupe[];
  parStock: { stockMm: number; nombre: number }[];
  totalAcheteMm: number;
  totalPiecesMm: number;
  chuteTotaleMm: number;
  /** Part de la longueur achetée qui finit en pièces (0-100). */
  rendementPct: number;
  /** « exact » : optimum prouvé ; « heuristique » : meilleure des stratégies. */
  methode: "exact" | "heuristique";
  /** Pièces coupées en morceaux aboutés. */
  aboutees: string[];
  erreurs: string[];
}

export const MM_PAR_PI = 304.8;
export const STOCKS_DEFAUT_MM = [8, 12, 16].map((p) => Math.round(p * MM_PAR_PI));
const TRAIT_DEFAUT = 3;
const LIMITE_EXACT = 12;

interface Morceau {
  libelle: string;
  longueurMm: number;
  onglets: 0 | 1 | 2;
  partie?: { n: number; sur: number };
}

/** Longueur occupée par un groupe de pièces sur une longueur (traits entre les pièces). */
function occupe(longueurs: number[], trait: number): number {
  if (!longueurs.length) return 0;
  return longueurs.reduce((s, l) => s + l, 0) + (longueurs.length - 1) * trait;
}

/** Plus courte longueur vendue qui accepte ce groupe ; null si aucune. */
function plusCourtStock(longueurs: number[], stocks: number[], trait: number, marge: number): number | null {
  const besoin = occupe(longueurs, trait);
  for (const s of stocks) if (besoin <= s - marge) return s;
  return null;
}

/** Déplie les quantités et coupe les pièces trop longues en morceaux aboutés. */
function deplier(pieces: PieceDemandee[], maxUtile: number, erreurs: string[], aboutees: string[]): Morceau[] {
  const out: Morceau[] = [];
  for (const p of pieces) {
    const q = Math.max(0, Math.floor(p.quantite ?? 1));
    const L = Math.round(p.longueurMm);
    const onglets = p.onglets ?? 0;
    if (!(L > 0) || q === 0) continue;
    for (let i = 0; i < q; i++) {
      if (L <= maxUtile) { out.push({ libelle: p.libelle, longueurMm: L, onglets }); continue; }
      if (p.jointPermis === false) {
        if (i === 0) erreurs.push(`« ${p.libelle} » (${L} mm) dépasse la plus grande longueur vendue et ne peut pas être aboutée.`);
        continue;
      }
      // Morceaux pleins + reste ; un reste trop court (< 1/4 de longueur) est équilibré avec l'avant-dernier morceau.
      const n = Math.ceil(L / maxUtile);
      const tailles: number[] = Array.from({ length: n - 1 }, () => maxUtile);
      let reste = L - maxUtile * (n - 1);
      if (n >= 2 && reste < maxUtile / 4) {
        const somme = tailles[n - 2] + reste;
        tailles[n - 2] = Math.ceil(somme / 2);
        reste = somme - tailles[n - 2];
      }
      tailles.push(reste);
      if (i === 0) aboutees.push(p.libelle);
      tailles.forEach((t, k) => out.push({
        libelle: p.libelle,
        longueurMm: t,
        // Les onglets restent aux deux bouts de la pièce entière ; les joints d'aboutement sont droits (ou en biseau, au choix du menuisier).
        onglets: (onglets === 2 ? (k === 0 || k === n - 1 ? 1 : 0) : onglets === 1 ? (k === 0 ? 1 : 0) : 0) as 0 | 1,
        partie: { n: k + 1, sur: n },
      }));
    }
  }
  return out;
}

interface Groupe { stock: number; morceaux: Morceau[] }

const cout = (g: Groupe[]) => g.reduce((s, x) => s + x.stock, 0);

/** Solution exacte (DP sur sous-ensembles), pour peu de morceaux. */
function exact(morceaux: Morceau[], stocks: number[], trait: number, marge: number): Groupe[] | null {
  const n = morceaux.length;
  if (n === 0) return [];
  const N = 1 << n;
  // Stock minimal de chaque sous-ensemble (Infinity = n'entre dans aucune longueur).
  const stockDe = new Float64Array(N).fill(Infinity);
  for (let m = 1; m < N; m++) {
    const ls: number[] = [];
    for (let i = 0; i < n; i++) if (m & (1 << i)) ls.push(morceaux[i].longueurMm);
    const s = plusCourtStock(ls, stocks, trait, marge);
    if (s !== null) stockDe[m] = s;
  }
  const dp = new Float64Array(N).fill(Infinity);
  const nb = new Int32Array(N).fill(1 << 30);
  const choix = new Int32Array(N).fill(-1);
  dp[0] = 0; nb[0] = 0;
  for (let m = 1; m < N; m++) {
    // Le morceau de plus petit rang encore à couper fait partie du groupe choisi (évite les doublons).
    let bas = 0;
    while (!(m & (1 << bas))) bas++;
    const reste = m & ~(1 << bas);
    // Énumère les sous-ensembles de `reste`, auxquels on ajoute `bas`.
    for (let sub = reste; ; sub = (sub - 1) & reste) {
      const g = sub | (1 << bas);
      if (stockDe[g] !== Infinity) {
        const c = dp[m & ~g] + stockDe[g];
        const k = nb[m & ~g] + 1;
        if (c < dp[m] || (c === dp[m] && k < nb[m])) { dp[m] = c; nb[m] = k; choix[m] = g; }
      }
      if (sub === 0) break;
    }
  }
  if (dp[N - 1] === Infinity) return null;
  const groupes: Groupe[] = [];
  let m = N - 1;
  while (m) {
    const g = choix[m];
    const ms: Morceau[] = [];
    for (let i = 0; i < n; i++) if (g & (1 << i)) ms.push(morceaux[i]);
    groupes.push({ stock: stockDe[g], morceaux: ms });
    m &= ~g;
  }
  return groupes;
}

/** Une passe « best fit decreasing » : `ouvrir` choisit la longueur d'une nouvelle barre pour un morceau. */
function bfd(tries: Morceau[], ouvrir: (l: number) => number, stocks: number[], trait: number, marge: number): Groupe[] {
  const groupes: Groupe[] = [];
  for (const p of tries) {
    let meilleur = -1, resteMin = Infinity;
    groupes.forEach((g, i) => {
      const r = g.stock - marge - occupe([...g.morceaux.map((x) => x.longueurMm), p.longueurMm], trait);
      if (r >= 0 && r < resteMin) { resteMin = r; meilleur = i; }
    });
    if (meilleur >= 0) groupes[meilleur].morceaux.push(p);
    else groupes.push({ stock: ouvrir(p.longueurMm), morceaux: [p] });
  }
  return reduire(groupes, stocks, trait, marge);
}

/** Chaque barre ramenée à la plus courte longueur vendue qui contient ses morceaux. */
function reduire(groupes: Groupe[], stocks: number[], trait: number, marge: number): Groupe[] {
  return groupes.map((g) => ({ ...g, stock: plusCourtStock(g.morceaux.map((x) => x.longueurMm), stocks, trait, marge) ?? g.stock }));
}

/** Essaie de vider les barres les moins remplies en redistribuant leurs morceaux ailleurs (avec allongement permis). */
function ameliorer(groupes: Groupe[], stocks: number[], trait: number, marge: number): Groupe[] {
  let g = groupes.map((x) => ({ stock: x.stock, morceaux: [...x.morceaux] }));
  let progres = true;
  while (progres) {
    progres = false;
    const ordre = g.map((x, i) => ({ i, plein: occupe(x.morceaux.map((m) => m.longueurMm), trait) / x.stock })).sort((a, b) => a.plein - b.plein);
    for (const { i } of ordre) {
      const essai = g.filter((_, k) => k !== i).map((x) => ({ stock: x.stock, morceaux: [...x.morceaux] }));
      const aPlacer = [...g[i].morceaux].sort((a, b) => b.longueurMm - a.longueurMm);
      let ok = true;
      for (const p of aPlacer) {
        // Meilleure place : la barre dont le coût augmente le moins (0 si ça entre déjà), puis le moins de reste.
        let best = -1, bestCout = Infinity, bestReste = Infinity, bestStock = 0;
        essai.forEach((x, k) => {
          const ls = [...x.morceaux.map((m) => m.longueurMm), p.longueurMm];
          const s = plusCourtStock(ls, stocks, trait, marge);
          if (s === null) return;
          const s2 = Math.max(s, x.stock);
          const dc = s2 - x.stock;
          const r = s2 - marge - occupe(ls, trait);
          if (dc < bestCout || (dc === bestCout && r < bestReste)) { best = k; bestCout = dc; bestReste = r; bestStock = s2; }
        });
        if (best < 0) { ok = false; break; }
        essai[best].morceaux.push(p);
        essai[best].stock = bestStock;
      }
      if (ok) {
        const reduit = reduire(essai, stocks, trait, marge);
        if (cout(reduit) < cout(g)) { g = reduit; progres = true; break; }
      }
    }
  }
  return g;
}

function heuristique(morceaux: Morceau[], stocks: number[], trait: number, marge: number): Groupe[] {
  const tries = [...morceaux].sort((a, b) => b.longueurMm - a.longueurMm);
  const plusGrand = stocks[stocks.length - 1];
  const strategies: ((l: number) => number)[] = [
    () => plusGrand,
    ...stocks.map((s) => (l: number) => (l <= s - marge ? s : plusGrand)),
    // Plus courte longueur qui contient le morceau.
    (l: number) => stocks.find((s) => l <= s - marge) ?? plusGrand,
  ];
  let meilleur: Groupe[] | null = null;
  for (const ouvrir of strategies) {
    const r = ameliorer(bfd(tries, ouvrir, stocks, trait, marge), stocks, trait, marge);
    if (!meilleur || cout(r) < cout(meilleur) || (cout(r) === cout(meilleur) && r.length < meilleur.length)) meilleur = r;
  }
  return meilleur ?? [];
}

export function optimiserCoupes(pieces: PieceDemandee[], options: OptionsCoupe = {}): ResultatCoupe {
  const stocks = [...new Set((options.stocksMm?.length ? options.stocksMm : STOCKS_DEFAUT_MM).map((s) => Math.round(s)).filter((s) => s > 0))].sort((a, b) => a - b);
  const trait = Math.max(0, options.traitMm ?? TRAIT_DEFAUT);
  const marge = Math.max(0, options.margeBoutMm ?? 0);
  const chuteUtileMin = options.chuteUtileMinMm ?? 300;
  const erreurs: string[] = [];
  const aboutees: string[] = [];
  if (!stocks.length) return { barres: [], parStock: [], totalAcheteMm: 0, totalPiecesMm: 0, chuteTotaleMm: 0, rendementPct: 0, methode: "exact", aboutees, erreurs: ["Aucune longueur vendue."] };
  const maxUtile = stocks[stocks.length - 1] - marge;
  const morceaux = deplier(pieces, maxUtile, erreurs, aboutees);

  let groupes: Groupe[];
  let methode: ResultatCoupe["methode"];
  const ex = morceaux.length <= LIMITE_EXACT ? exact(morceaux, stocks, trait, marge) : null;
  if (ex) { groupes = ex; methode = "exact"; }
  else { groupes = heuristique(morceaux, stocks, trait, marge); methode = "heuristique"; }

  // Plan de coupe : longueurs les plus longues d'abord, pièces de la plus longue à la plus courte.
  const barres: BarreCoupe[] = groupes
    .map((g) => {
      const ms = [...g.morceaux].sort((a, b) => b.longueurMm - a.longueurMm);
      let pos = marge;
      const coupes: CoupePlacee[] = ms.map((m) => {
        const c: CoupePlacee = { libelle: m.libelle, longueurMm: m.longueurMm, onglets: m.onglets, positionMm: pos, ...(m.partie ? { partie: m.partie } : {}) };
        pos += m.longueurMm + trait;
        return c;
      });
      const chuteMm = Math.max(0, g.stock - marge - occupe(ms.map((m) => m.longueurMm), trait) - (ms.length ? trait : 0));
      return { stockMm: g.stock, coupes, chuteMm, chuteUtile: chuteMm >= chuteUtileMin };
    })
    .sort((a, b) => b.stockMm - a.stockMm || a.chuteMm - b.chuteMm);

  const totalAcheteMm = barres.reduce((s, b) => s + b.stockMm, 0);
  const totalPiecesMm = morceaux.reduce((s, m) => s + m.longueurMm, 0);
  const parStock = stocks.map((s) => ({ stockMm: s, nombre: barres.filter((b) => b.stockMm === s).length })).filter((x) => x.nombre > 0);
  return {
    barres, parStock, totalAcheteMm, totalPiecesMm,
    chuteTotaleMm: barres.reduce((s, b) => s + b.chuteMm, 0),
    rendementPct: totalAcheteMm ? Math.round((totalPiecesMm / totalAcheteMm) * 1000) / 10 : 0,
    methode, aboutees, erreurs,
  };
}

/** « 12 pi » / « 8 pi 6 po » d'une longueur vendue (affichage). */
export function libelleStock(mm: number): string {
  const po = Math.round(mm / 25.4);
  const pi = Math.floor(po / 12), r = po % 12;
  return r ? `${pi} pi ${r} po` : `${pi} pi`;
}
