/**
 * Lecture d'un document d'historique SANS IA (§2.1, lot H1) : texte des PDF (page par page, pour repérer les pages
 * numérisées), texte des Word, tableurs (lignes extraites en code si les colonnes sont reconnues), nombre de pages.
 * Rien n'est envoyé à l'extérieur.
 */
import type { LectureDocumentHistorique } from "@prisma/client";
import { CARACTERES_PAGE_TEXTE, TEXTE_MAX, type GenreFichier } from "./constantes";
import { lireTableur, texteTableur, type FeuilleLue } from "./tableur";

export interface DocumentLu {
  lecture: LectureDocumentHistorique;
  pages: number;
  pagesSansTexte: number;
  texte: string | null;
  /** Tableur : feuilles lues (lignes extraites en code quand les colonnes sont reconnues). */
  feuilles?: FeuilleLue[];
}

/** Mode de lecture d'un PDF d'après la longueur du texte de chaque page. Fonction PURE. */
export function modePdf(longueurs: number[]): { lecture: LectureDocumentHistorique; pagesSansTexte: number } {
  const sans = longueurs.filter((n) => n < CARACTERES_PAGE_TEXTE).length;
  const lecture = sans === 0 ? "PDF_TEXTE" : sans === longueurs.length ? "PDF_NUMERISE" : "PDF_MIXTE";
  return { lecture, pagesSansTexte: sans };
}

async function lirePdf(donnees: Buffer): Promise<DocumentLu> {
  // Module interne : l'index de pdf-parse exécute du code de « debug » qui plante dans un build Next (pdf-extract.ts).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pdfParse = require("pdf-parse/lib/pdf-parse.js");
  const pagesTexte: string[] = [];
  const data = await pdfParse(donnees, {
    pagerender: async (page: { getTextContent: () => Promise<{ items: { str: string }[] }> }) => {
      const t = (await page.getTextContent()).items.map((i) => i.str).join(" ");
      pagesTexte.push(t);
      return t;
    },
  });
  const pages = Number(data?.numpages) || pagesTexte.length || 1;
  const longueurs = Array.from({ length: pages }, (_, i) => (pagesTexte[i] ?? "").replace(/\s+/g, "").length);
  const { lecture, pagesSansTexte } = modePdf(longueurs);
  const texte = pagesTexte.map((t, i) => `--- page ${i + 1} ---\n${t}`).join("\n").slice(0, TEXTE_MAX);
  return { lecture, pages, pagesSansTexte, texte: lecture === "PDF_NUMERISE" ? null : texte };
}

async function lireWord(donnees: Buffer): Promise<DocumentLu> {
  const mammoth = await import("mammoth");
  const { value } = await mammoth.extractRawText({ buffer: donnees });
  const texte = (value ?? "").slice(0, TEXTE_MAX);
  // Pas de pagination dans un .docx : environ 3 000 caractères par page.
  return { lecture: "WORD", pages: Math.max(1, Math.ceil(texte.length / 3000)), pagesSansTexte: 0, texte };
}

function lireClasseur(donnees: Buffer): DocumentLu {
  const feuilles = lireTableur(donnees);
  return { lecture: "TABLEUR", pages: Math.max(1, feuilles.length), pagesSansTexte: 0, texte: texteTableur(donnees).slice(0, TEXTE_MAX), feuilles };
}

/** Lit un document (genre déjà vérifié, jamais « zip »). Lève si le fichier est illisible (→ ECHEC, raison lisible). */
export async function lireDocument(donnees: Buffer, genre: Exclude<GenreFichier, "zip">): Promise<DocumentLu> {
  switch (genre) {
    case "pdf": return lirePdf(donnees);
    case "word": return lireWord(donnees);
    case "tableur": return lireClasseur(donnees);
    case "image": return { lecture: "IMAGE", pages: 1, pagesSansTexte: 1, texte: null };
  }
}
