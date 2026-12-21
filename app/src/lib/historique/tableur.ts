/**
 * Lecture SANS IA d'un tableur de soumission (Excel / CSV) — §2.1 : si les colonnes sont reconnues (description,
 * quantité, unité, prix unitaire, montant), les lignes sont extraites ENTIÈREMENT en code (aucun appel IA). Sinon,
 * la feuille est signalée « colonnes inconnues » : l'IA (lot H2) recevra seulement les 40 premières rangées pour
 * renvoyer la correspondance des colonnes, puis ce même code lira tout. Module PUR (testé).
 */
import * as XLSX from "xlsx";

export interface LigneTableur {
  description: string;
  quantite: number | null;
  unite: string | null;
  prixUnitaire: number | null;
  montant: number | null;
}

export interface TotauxTableur { sousTotal: number | null; tps: number | null; tvq: number | null; total: number | null }

export interface FeuilleLue {
  nom: string;
  /** Colonnes reconnues (index) ; null = colonnes introuvables (l'IA donnera la correspondance, H2). */
  colonnes: Partial<Record<keyof LigneTableur, number>> | null;
  lignes: LigneTableur[];
  totaux: TotauxTableur;
  rangees: number;
}

export type Correspondance = Partial<Record<keyof LigneTableur, number>> & { ligneTitre?: number };

const TITRES: Record<keyof LigneTableur, RegExp> = {
  description: /^(description|d(e|é)signation|libell(e|é)|article|item|travaux|produit|d(e|é)tail|service)s?$/i,
  quantite: /^(qt(e|é)|quantit(e|é)|qty|quantity|nb|nombre|qt(e|é)\.)$/i,
  unite: /^(unit(e|é)s?|unit|u\.?m\.?|uom|um)$/i,
  prixUnitaire: /^(prix( unitaire| \/ ?unit(e|é)| par unit(e|é))?|p\.? ?u\.?|unit price|price|taux|rate|co(u|û)t unitaire)$/i,
  montant: /^(montant|total( ligne)?|sous-total ligne|amount|extension|prix total|line total)$/i,
};

/** Nombre d'une cellule (« 1 234,56 $ », « -50 », 12.5) ; illisible → null. Les négatifs sont permis (escomptes). */
export function nombre(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 10000) / 10000 : null;
  let s = String(v ?? "").replace(/[\s$ ]/g, "").replace(/CAD/i, "");
  if (!s) return null;
  const negatif = /^\(.*\)$/.test(s);
  s = s.replace(/[()]/g, "");
  if (/,\d{1,4}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && Math.abs(n) < 100_000_000 ? (negatif ? -n : n) : null;
}

const texte = (v: unknown) => String(v ?? "").trim();
const TOTAUX: [keyof TotauxTableur, RegExp][] = [
  ["sousTotal", /^sous[- ]?total|^subtotal/i],
  ["tps", /^(tps|gst|t\.p\.s\.)/i],
  ["tvq", /^(tvq|qst|pst|t\.v\.q\.)/i],
  ["total", /^(grand )?total/i],
];

/** Repère la rangée de titres (dans les 15 premières) : il faut une description et un montant ou un prix unitaire. */
export function reconnaitreColonnes(rangees: unknown[][]): Correspondance | null {
  for (let i = 0; i < Math.min(15, rangees.length); i++) {
    const titres = (rangees[i] ?? []).map(texte);
    const col: Correspondance = {};
    for (const [cle, re] of Object.entries(TITRES) as [keyof LigneTableur, RegExp][]) {
      const j = titres.findIndex((t, k) => re.test(t) && !Object.values(col).includes(k));
      if (j >= 0) col[cle] = j;
    }
    if (col.description !== undefined && (col.montant !== undefined || col.prixUnitaire !== undefined)) return { ...col, ligneTitre: i };
  }
  return null;
}

/** Lit les lignes d'une feuille d'après une correspondance (reconnue en code, ou donnée par l'IA au lot H2). */
export function lireAvecCorrespondance(rangees: unknown[][], col: Correspondance): { lignes: LigneTableur[]; totaux: TotauxTableur } {
  const totaux: TotauxTableur = { sousTotal: null, tps: null, tvq: null, total: null };
  const lignes: LigneTableur[] = [];
  const cell = (r: unknown[], k: keyof LigneTableur) => (col[k] === undefined ? undefined : r[col[k]!]);
  for (const r of rangees.slice((col.ligneTitre ?? -1) + 1)) {
    if (!Array.isArray(r)) continue;
    const description = texte(cell(r, "description"));
    const quantite = nombre(cell(r, "quantite"));
    const prixUnitaire = nombre(cell(r, "prixUnitaire"));
    let montant = nombre(cell(r, "montant"));
    // Rangée de totaux (« Sous-total », « TPS »…) : libellé dans la description ou dans une autre cellule.
    const libelle = description || texte(r.find((c) => typeof c === "string" && TOTAUX.some(([, re]) => re.test(c.trim()))));
    const tot = TOTAUX.find(([, re]) => re.test(libelle));
    if (tot) {
      const v = montant ?? prixUnitaire ?? [...r].reverse().map(nombre).find((n) => n !== null) ?? null;
      if (v !== null && totaux[tot[0]] === null) totaux[tot[0]] = v;
      continue;
    }
    if (!description) continue;
    if (montant === null && quantite !== null && prixUnitaire !== null) montant = Math.round(quantite * prixUnitaire * 100) / 100;
    if (montant === null && prixUnitaire === null) continue; // titre de section, note
    lignes.push({ description: description.slice(0, 500), quantite, unite: texte(cell(r, "unite")) || null, prixUnitaire, montant });
  }
  return { lignes, totaux };
}

/**
 * Classeur d'un fichier : xlsx / ods (ZIP « PK ») et xls (OLE) lus tels quels ; un CSV est décodé d'abord (UTF-8, avec
 * ou sans BOM, sinon Windows-1252 : exports Excel québécois), sinon xlsx le lirait en Latin-1 (« PavÃ© »).
 */
export function ouvrirClasseur(donnees: Buffer): XLSX.WorkBook {
  const binaire = (donnees[0] === 0x50 && donnees[1] === 0x4b) || (donnees[0] === 0xd0 && donnees[1] === 0xcf);
  if (binaire) return XLSX.read(donnees, { type: "buffer", cellDates: false });
  let texte: string;
  try {
    texte = new TextDecoder("utf-8", { fatal: true }).decode(donnees);
  } catch {
    texte = new TextDecoder("windows-1252").decode(donnees);
  }
  return XLSX.read(texte.replace(/^\uFEFF/, ""), { type: "string", cellDates: false });
}

/** Lit toutes les feuilles d'un classeur (xlsx, xls, ods, csv). Lève si le fichier est illisible. */
export function lireTableur(donnees: Buffer): FeuilleLue[] {
  const wb = ouvrirClasseur(donnees);
  const feuilles: FeuilleLue[] = [];
  for (const nom of wb.SheetNames) {
    const rangees = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[nom], { header: 1, raw: true, blankrows: false });
    if (rangees.length === 0) continue;
    const col = reconnaitreColonnes(rangees);
    if (!col) {
      feuilles.push({ nom, colonnes: null, lignes: [], totaux: { sousTotal: null, tps: null, tvq: null, total: null }, rangees: rangees.length });
      continue;
    }
    const { lignes, totaux } = lireAvecCorrespondance(rangees, col);
    const { ligneTitre: _t, ...colonnes } = col;
    feuilles.push({ nom, colonnes: lignes.length ? colonnes : null, lignes, totaux, rangees: rangees.length });
  }
  return feuilles;
}

/** Texte brut d'un classeur (40 premières rangées par feuille) : classement sans IA et entrée de l'IA (H2). */
export function texteTableur(donnees: Buffer, rangeesMax = 40): string {
  const wb = ouvrirClasseur(donnees);
  return wb.SheetNames.map((n) => {
    const r = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, raw: false, blankrows: false }).slice(0, rangeesMax);
    return `# ${n}\n` + r.map((x) => (Array.isArray(x) ? x.map(texte).join(" | ") : "")).join("\n");
  }).join("\n\n");
}

/** Toutes les rangées brutes de chaque feuille (lecture complète après la correspondance donnée par l'IA). */
export function rangeesTableur(donnees: Buffer): { nom: string; rangees: unknown[][] }[] {
  const wb = ouvrirClasseur(donnees);
  return wb.SheetNames.map((nom) => ({ nom, rangees: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[nom], { header: 1, raw: true, blankrows: false }) }));
}

/**
 * Aperçu NUMÉROTÉ pour la correspondance des colonnes (IA, lot H2) : 40 premières rangées par feuille, chaque rangée
 * « n: c0 | c1 | … » avec les cellules vides gardées (l'index de colonne doit rester juste). Rien d'autre n'est envoyé.
 */
export function apercuNumerote(feuilles: { nom: string; rangees: unknown[][] }[], rangeesMax = 40): string {
  return feuilles.map(({ nom, rangees }) => `# ${nom}\n` + rangees.slice(0, rangeesMax).map((r, i) => {
    const cellules = Array.isArray(r) ? Array.from({ length: r.length }, (_, k) => texte(r[k]).slice(0, 80)) : [];
    return `${i}: ${cellules.join(" | ")}`;
  }).join("\n")).join("\n\n");
}
