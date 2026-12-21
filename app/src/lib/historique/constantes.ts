/**
 * Import de l'historique (fonction import_historique) — constantes et types de fichiers acceptés. Module PUR.
 * Plan : chantiers/import-historique/PLAN-IMPORT-HISTORIQUE.md (§1.2, §5).
 */

/** Garde-fous d'un lot (§5). */
export const MAX_FICHIERS_LOT = 2000;
export const MAX_OCTETS_LOT = 2 * 1024 ** 3;
/** Un document (fichier seul ou entrée d'un ZIP) : au plus 100 Mo. */
export const MAX_OCTETS_DOCUMENT = 100 * 1024 ** 2;
/** Un document de plus de 30 pages demande de choisir les pages avant l'analyse IA. */
export const PAGES_MAX_SANS_CHOIX = 30;
/** Vision : au plus 10 pages numérisées par document (comme pdf-images.ts). */
export const PAGES_VISION_MAX = 10;
/** Une page « sans texte » (numérisée) a moins de 50 caractères lisibles. */
export const CARACTERES_PAGE_TEXTE = 50;
/** Texte lu en code gardé pour l'extraction IA (H2). */
export const TEXTE_MAX = 200_000;

/**
 * Coût IA par page (Haiku 4.5 via OpenRouter), MESURÉ le 2026-11-20 sur des documents inventés (lot H2) : une page de
 * texte ≈ 0,2 à 0,4 ¢ (consigne ≈ 1 200 jetons + texte + sortie JSON), une page numérisée en vision ≈ 0,5 ¢ ; marge
 * gardée pour le repli Sonnet (10 % des documents au plus). Tableur aux colonnes inconnues : ≈ 0,2 ¢ par fichier.
 */
export const COUT_PAGE_TEXTE_USD = 0.004;
export const COUT_PAGE_VISION_USD = 0.007;
/** Tableur aux colonnes inconnues : l'IA reçoit seulement les 40 premières rangées (1 « page »). */
export const COUT_TABLEUR_USD = 0.002;

export type GenreFichier = "pdf" | "image" | "word" | "tableur" | "zip";

const EXTENSIONS: Record<string, GenreFichier> = {
  pdf: "pdf",
  jpg: "image", jpeg: "image", png: "image", heic: "image", heif: "image",
  docx: "word",
  xlsx: "tableur", xls: "tableur", ods: "tableur", csv: "tableur",
  zip: "zip",
};

const MIMES: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", heic: "image/heic", heif: "image/heif",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel", ods: "application/vnd.oasis.opendocument.spreadsheet", csv: "text/csv",
  zip: "application/zip",
};

export function extensionDe(nom: string): string {
  const i = nom.lastIndexOf(".");
  return i > 0 ? nom.slice(i + 1).toLowerCase() : "";
}

/** Genre d'un fichier d'après son extension (le type MIME du navigateur n'est pas fiable), ou la raison du refus. */
export function genreDe(nom: string): { genre: GenreFichier; mime: string } | { refus: string } {
  const ext = extensionDe(nom);
  const genre = EXTENSIONS[ext];
  if (genre) return { genre, mime: MIMES[ext] };
  if (ext === "doc") return { refus: "Ancien format Word (.doc) : enregistrez-le en .docx ou en PDF." };
  if (["rar", "7z", "tar", "gz"].includes(ext)) return { refus: "Archive non prise en charge : utilisez un ZIP." };
  return { refus: `Type de fichier non accepté (${ext ? "." + ext : "sans extension"}) : PDF, images, Word (.docx), Excel ou CSV.` };
}

/** Fichiers parasites des systèmes (jamais importés, jamais comptés). */
export function estParasite(chemin: string): boolean {
  const nom = chemin.split("/").pop() ?? "";
  return chemin.split("/").includes("__MACOSX") || nom.startsWith("._") || nom === ".DS_Store" || nom === "Thumbs.db" || nom === "desktop.ini";
}
