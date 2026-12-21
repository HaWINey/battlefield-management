import type { Readable } from "node:stream";

/** Contenu accepté par `put` : octets en mémoire ou flux (un flux est écrit sans tout charger). */
export type Contenu = Buffer | Uint8Array | Readable;

export interface InfosFichier {
  /** Taille en octets. */
  taille: number;
  /** Date de modification, en millisecondes entières (sert de « version » à l'éditeur de documents). */
  modifieLeMs: number;
}

export interface EntreeListe extends InfosFichier {
  cle: string;
}

export interface OptionsPut {
  /** Échoue (code EEXIST) si la clé existe déjà au lieu de l'écraser. */
  sansEcrasement?: boolean;
}

export interface FichierLocal {
  /** Chemin d'un fichier lisible sur le disque local (sharp, pdftoppm, ffmpeg…). */
  chemin: string;
  /** À appeler quand on a fini (efface la copie temporaire en mode s3 ; ne fait rien en local). */
  nettoyer: () => Promise<void>;
}

/**
 * Interface unique de stockage des fichiers téléversés et générés. Deux pilotes :
 * `local` (disque, sous UPLOAD_DIR — comportement historique) et `s3` (S3 / MinIO, objets privés).
 * Fichier absent → FichierIntrouvable (code ENOENT) pour get / getStream / versFichierLocal.
 */
export interface Stockage {
  readonly pilote: "local" | "s3";
  put(cle: string, contenu: Contenu, contentType?: string | null, options?: OptionsPut): Promise<void>;
  /** Range une copie d'un fichier local sous `cle` ; `deplacer` : l'original local disparaît (renommage en local). */
  putFichier(cle: string, cheminLocal: string, contentType?: string | null, options?: OptionsPut & { deplacer?: boolean }): Promise<void>;
  get(cle: string): Promise<Buffer>;
  /** Flux du fichier, ou d'une plage d'octets [debut, fin] (bornes incluses). */
  getStream(cle: string, plage?: { debut: number; fin: number }): Promise<Readable>;
  exists(cle: string): Promise<boolean>;
  /** Vrai si un fichier a été effacé, faux s'il n'existait pas. */
  delete(cle: string): Promise<boolean>;
  /** Efface tout ce qui commence par le préfixe (« visualiseur/<id>/ »). */
  deletePrefix(prefixe: string): Promise<void>;
  stat(cle: string): Promise<InfosFichier | null>;
  /** Fichiers sous un préfixe ("" = tout, sinon terminé par « / »), récursivement. */
  list(prefixe: string): Promise<EntreeListe[]>;
  /** URL de lecture signée valable `ttlSecondes` (pilote s3 seulement ; le pilote local lève une erreur). */
  getSignedUrl(cle: string, ttlSecondes: number): Promise<string>;
  versFichierLocal(cle: string): Promise<FichierLocal>;
}

export class FichierIntrouvable extends Error {
  readonly code = "ENOENT";
  constructor(cle: string) {
    super(`Fichier introuvable : ${cle}`);
    this.name = "FichierIntrouvable";
  }
}

export class FichierExiste extends Error {
  readonly code = "EEXIST";
  constructor(cle: string) {
    super(`Le fichier existe déjà : ${cle}`);
    this.name = "FichierExiste";
  }
}

export const estIntrouvable = (e: unknown): boolean => (e as { code?: string } | null)?.code === "ENOENT";
