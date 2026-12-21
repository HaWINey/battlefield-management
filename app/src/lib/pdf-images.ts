/**
 * PDF (plan coté) → une image PNG par page, dans le conteneur (poppler-utils : pdftoppm, pdfinfo).
 * On ne compte PAS sur le fournisseur d'IA pour lire un PDF : on maîtrise ici la résolution.
 *
 * Résolution : 200 dpi visés (une cote de 8 pt fait alors ~22 px de haut : lisible), abaissée
 * seulement si la plus grande page dépasserait COTE_MAX_PX (grands formats : 24 × 36 po…).
 * Rien n'est écrit dans uploads/ : un dossier temporaire du système, effacé à la fin.
 * Programmes appelés SANS shell (execFile, arguments en liste) et avec un délai maximum.
 */

import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const executer = promisify(execFile);

export const DPI_VISE = 200;
export const DPI_MIN = 72;
export const COTE_MAX_PX = 4200;
export const PAGES_MAX = 10;
const DELAI_MS = 60_000;

export interface PageImage {
  page: number;
  png: Buffer;
  largeurPx: number;
  hauteurPx: number;
  dpi: number;
}

export class ErreurPdf extends Error {}

/** Résolution retenue pour une page de `grandCotePts` points (1 pt = 1/72 po). */
export function dpiPour(grandCotePts: number): number {
  if (!(grandCotePts > 0)) return DPI_VISE;
  const max = Math.floor((COTE_MAX_PX * 72) / grandCotePts);
  return Math.max(DPI_MIN, Math.min(DPI_VISE, max));
}

/** Lit « Pages: » et la plus grande « Page N size: L x H pts » de la sortie de pdfinfo. */
export function lirePdfinfo(sortie: string): { pages: number; grandCotePts: number } {
  const pages = Number(/^Pages:\s+(\d+)/m.exec(sortie)?.[1] ?? 0);
  let grandCotePts = 0;
  for (const m of sortie.matchAll(/size:\s+([\d.]+)\s+x\s+([\d.]+)\s+pts/g)) {
    grandCotePts = Math.max(grandCotePts, Number(m[1]), Number(m[2]));
  }
  return { pages, grandCotePts };
}

/** Convertit les `pagesMax` premières pages d'un PDF en PNG (au plus `dpiMax`). Lève ErreurPdf (message en français). */
export async function pdfEnImages(pdf: Buffer, pagesMax = PAGES_MAX, dpiMax = DPI_VISE): Promise<PageImage[]> {
  if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new ErreurPdf("Ce fichier n'est pas un PDF.");
  const dossier = await mkdtemp(path.join(os.tmpdir(), "pdf-images-"));
  try {
    const entree = path.join(dossier, "plan.pdf");
    await writeFile(entree, pdf, { flag: "wx" });

    let info: { pages: number; grandCotePts: number };
    try {
      const { stdout } = await executer("pdfinfo", ["-f", "1", "-l", String(pagesMax), entree], { timeout: DELAI_MS });
      info = lirePdfinfo(stdout);
    } catch {
      throw new ErreurPdf("PDF illisible (protégé ou endommagé).");
    }
    if (!info.pages) throw new ErreurPdf("PDF sans page.");
    const derniere = Math.min(info.pages, pagesMax);
    const dpi = Math.min(dpiPour(info.grandCotePts), Math.max(DPI_MIN, dpiMax));

    try {
      await executer("pdftoppm", ["-r", String(dpi), "-png", "-f", "1", "-l", String(derniere), entree, path.join(dossier, "page")], {
        timeout: DELAI_MS,
      });
    } catch {
      throw new ErreurPdf("Conversion du PDF en image impossible.");
    }

    const fichiers = (await readdir(dossier)).filter((f) => /^page-\d+\.png$/.test(f)).sort((a, b) => numero(a) - numero(b));
    const sharp = (await import("sharp")).default;
    const pages: PageImage[] = [];
    for (const f of fichiers) {
      const png = await readFile(path.join(dossier, f));
      const m = await sharp(png).metadata();
      pages.push({ page: numero(f), png, largeurPx: m.width ?? 0, hauteurPx: m.height ?? 0, dpi });
    }
    return pages;
  } finally {
    // `dossier` vient de mkdtemp : toujours un sous-dossier unique de os.tmpdir().
    await rm(dossier, { recursive: true, force: true });
  }
}

const numero = (f: string) => Number(/(\d+)\.png$/.exec(f)?.[1] ?? 0);

/**
 * Aperçu web d'un PDF (page publique de la soumission) : nombre de pages, puis UNE page en PNG.
 * Remplace l'iframe, dont le lecteur PDF du navigateur ajoute des bandes sombres de chaque côté.
 */
async function avecPdfTemporaire<T>(pdf: Buffer, travail: (entree: string, dossier: string) => Promise<T>): Promise<T> {
  if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new ErreurPdf("Ce fichier n'est pas un PDF.");
  const dossier = await mkdtemp(path.join(os.tmpdir(), "pdf-apercu-"));
  try {
    const entree = path.join(dossier, "doc.pdf");
    await writeFile(entree, pdf, { flag: "wx" });
    return await travail(entree, dossier);
  } finally {
    await rm(dossier, { recursive: true, force: true });
  }
}

export async function nombrePagesPdf(pdf: Buffer): Promise<number> {
  return avecPdfTemporaire(pdf, async (entree) => {
    const { stdout } = await executer("pdfinfo", [entree], { timeout: DELAI_MS });
    return lirePdfinfo(stdout).pages;
  });
}

export async function pagePdfEnPng(pdf: Buffer, page: number, dpi: number): Promise<Buffer> {
  return avecPdfTemporaire(pdf, async (entree, dossier) => {
    const sortie = path.join(dossier, "page");
    const p = String(page);
    await executer("pdftoppm", ["-r", String(dpi), "-png", "-singlefile", "-f", p, "-l", p, entree, sortie], { timeout: DELAI_MS });
    return readFile(`${sortie}.png`);
  });
}
