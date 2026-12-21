/**
 * Contenu lisible des listes de prix reçues (PDF, tableurs, photos) pour l'IA des sous-traitants.
 * PDF → texte (pdf-parse) ; Excel/CSV → CSV (xlsx) ; image → envoyée telle quelle au modèle (vision).
 * Word et PDF numérisés sans texte : gardés dans la fiche, signalés « à lire par l'admin ».
 */
import { cleTeleversement, stockage } from "@/lib/storage";
import { journal } from "@/lib/journal";
import type { PieceJointeGardee } from "./demande-prix";

export interface ContenuPiece {
  nom: string;
  texte?: string;
  /** data:image/…;base64,… (vision). */
  image?: string;
  illisible?: boolean;
}

const MAX_TEXTE = 15_000;

export async function lirePiece(p: PieceJointeGardee): Promise<ContenuPiece> {
  try {
    const data = await stockage().get(cleTeleversement(p.fichier));
    const nom = p.nom;
    if (/pdf/.test(p.mime) || /\.pdf$/i.test(nom)) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const pdfParse = require("pdf-parse/lib/pdf-parse.js");
      const r = await pdfParse(data);
      const texte = String(r?.text ?? "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
      return texte.length > 40 ? { nom, texte: texte.slice(0, MAX_TEXTE) } : { nom, illisible: true };
    }
    if (/spreadsheet|excel|csv/.test(p.mime) || /\.(xlsx?|csv)$/i.test(nom)) {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(data, { type: "buffer" });
      const texte = wb.SheetNames.slice(0, 5).map((n) => `# ${n}\n${XLSX.utils.sheet_to_csv(wb.Sheets[n])}`).join("\n\n");
      return { nom, texte: texte.slice(0, MAX_TEXTE) };
    }
    if (/^image\/(jpeg|png|webp|gif)$/.test(p.mime) && data.length <= 5 * 1024 * 1024) {
      return { nom, image: `data:${p.mime};base64,${data.toString("base64")}` };
    }
    return { nom, illisible: true };
  } catch (e) {
    journal.warn("[sous-traitants] lecture pièce:", (e as Error).message);
    return { nom: p.nom, illisible: true };
  }
}
