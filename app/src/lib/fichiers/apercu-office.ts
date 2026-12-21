/**
 * Aperçu LECTURE SEULE des documents bureautiques (Word .docx, Excel .xlsx/.xls/.ods, .csv)
 * pour la visionneuse de Fichiers : le fichier est converti en HTML à la volée, RIEN n'est
 * stocké ni modifié. Le HTML est affiché dans une iframe `sandbox` sans script (voir
 * visionneuse.tsx) et ce module échappe tout lui-même : aucune balise du document n'est recopiée.
 */

export type GenreOffice = "word" | "tableur";

/** Plafonds : un aperçu doit rester léger (le fichier entier se télécharge toujours). */
export const OFFICE_MAX_OCTETS = 25 * 1024 * 1024;
export const TABLEUR_MAX_FEUILLES = 10;
export const TABLEUR_MAX_LIGNES = 1000;
export const TABLEUR_MAX_COLONNES = 60;

export function genreOffice(mime: string | null, nom: string): GenreOffice | null {
  const m = (mime ?? "").toLowerCase();
  const n = nom.toLowerCase();
  if (n.endsWith(".docx") || m === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "word";
  if (/\.(xlsx|xlsm|xls|ods)$/.test(n)
    || m === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    || m === "application/vnd.ms-excel"
    || m === "application/vnd.oasis.opendocument.spreadsheet") return "tableur";
  return null;
}

export const echapper = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const STYLE = `
  body{font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#111;background:#fff;margin:0;padding:24px}
  .page{max-width:820px;margin:0 auto}
  img{max-width:100%;height:auto}
  table{border-collapse:collapse;font-size:13px}
  td,th{border:1px solid #d4d4d8;padding:3px 6px;vertical-align:top;white-space:pre-wrap}
  th{background:#f4f4f5;position:sticky;top:0;font-weight:600;text-align:left}
  h2.feuille{font-size:15px;margin:24px 0 8px}
  .note{color:#71717a;font-size:12px;margin:8px 0}
  .page table{width:100%}
`;

export function pageHtml(titre: string, corps: string): string {
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${echapper(titre)}</title><style>${STYLE}</style></head><body>${corps}</body></html>`;
}

/**
 * Tableur → tableaux HTML. Les valeurs sont celles AFFICHÉES par le tableur (formats de
 * nombre/date), échappées une à une. Les feuilles, lignes et colonnes au-delà des plafonds
 * sont signalées, jamais ignorées en silence.
 */
export async function tableurEnHtml(octets: Buffer, titre: string): Promise<string> {
  const XLSX = await import("xlsx");
  const classeur = XLSX.read(octets, { type: "buffer", cellDates: false, cellHTML: false, sheetRows: TABLEUR_MAX_LIGNES + 1 });
  const parties: string[] = [];
  const noms = classeur.SheetNames.slice(0, TABLEUR_MAX_FEUILLES);
  for (const nom of noms) {
    const feuille = classeur.Sheets[nom];
    const lignes = XLSX.utils.sheet_to_json<unknown[]>(feuille, { header: 1, raw: false, defval: "", blankrows: false }) as unknown[][];
    if (noms.length > 1) parties.push(`<h2 class="feuille">${echapper(nom)}</h2>`);
    if (!lignes.length) { parties.push(`<p class="note">Feuille vide.</p>`); continue; }
    const largeur = Math.min(TABLEUR_MAX_COLONNES, Math.max(...lignes.map((l) => l.length)));
    const visibles = lignes.slice(0, TABLEUR_MAX_LIGNES);
    const cellule = (v: unknown, balise: "td" | "th") => `<${balise}>${echapper(String(v ?? ""))}</${balise}>`;
    const rangee = (l: unknown[], balise: "td" | "th") =>
      `<tr>${Array.from({ length: largeur }, (_, i) => cellule(l[i], balise)).join("")}</tr>`;
    parties.push(`<table><thead>${rangee(visibles[0], "th")}</thead><tbody>${visibles.slice(1).map((l) => rangee(l, "td")).join("")}</tbody></table>`);
    const coupe: string[] = [];
    if (lignes.length > TABLEUR_MAX_LIGNES) coupe.push(`seules les ${TABLEUR_MAX_LIGNES} premières lignes sont affichées`);
    if (lignes.some((l) => l.length > TABLEUR_MAX_COLONNES)) coupe.push(`seules les ${TABLEUR_MAX_COLONNES} premières colonnes sont affichées`);
    if (coupe.length) parties.push(`<p class="note">Aperçu partiel : ${coupe.join(", ")}. Téléchargez le fichier pour tout voir.</p>`);
  }
  if (classeur.SheetNames.length > TABLEUR_MAX_FEUILLES) {
    parties.push(`<p class="note">${classeur.SheetNames.length - TABLEUR_MAX_FEUILLES} autre(s) feuille(s) non affichée(s). Téléchargez le fichier pour tout voir.</p>`);
  }
  return pageHtml(titre, parties.join(""));
}

/**
 * Word → HTML via mammoth : il RECONSTRUIT le HTML depuis la structure du document
 * (titres, paragraphes, listes, tableaux, images en data:) — aucune balise du fichier
 * n'est recopiée. Les liens sont neutralisés (l'iframe est de toute façon sans script).
 */
export async function wordEnHtml(octets: Buffer, titre: string): Promise<string> {
  const mammoth = await import("mammoth");
  const r = await mammoth.convertToHtml({ buffer: octets });
  const html = r.value.replace(/<a [^>]*href="[^"]*"[^>]*>/g, (a) => a.replace(/href="[^"]*"/, ""));
  return pageHtml(titre, `<div class="page">${html || '<p class="note">Document vide.</p>'}</div>`);
}

export async function apercuOffice(octets: Buffer, genre: GenreOffice, titre: string): Promise<string> {
  return genre === "word" ? wordEnHtml(octets, titre) : tableurEnHtml(octets, titre);
}
