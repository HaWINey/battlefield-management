/**
 * Portfolio (J3 du plan « la suite ») — code PUR. Avec la permission du client (case cochée sur sa page de suivi, ou
 * notée par l'équipe), un lot « avant / 3D / après » est préparé dans les fichiers du projet (photos du chantier +
 * image réaliste de la version signée), prêt pour Postiz (bouton « Envoyer vers Postiz » des fichiers). Rien n'est
 * publié tout seul ; jamais de nom ni d'adresse du client dans les noms de fichiers.
 */

export interface PermissionPortfolio {
  permis: boolean;
  /** ISO. */
  le: string;
  par: "CLIENT" | "EQUIPE";
  /** Qui l'a notée (équipe) ; rien pour le client. */
  nom?: string | null;
}

export interface LotPortfolio {
  prepareLe: string;
  documentIds: string[];
  dossierId: string | null;
  /** Ce qui manque (« aucune photo après », « image 3D impossible »). */
  manques: string[];
}

export interface Portfolio {
  permission: PermissionPortfolio | null;
  lot: LotPortfolio | null;
  /** Préparation demandée, pas encore faite (job en attente). */
  enCours?: boolean;
}

/** Lecture sûre de Project.portfolio (JSON). */
export function lirePortfolio(v: unknown): Portfolio {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const p = o.permission as PermissionPortfolio | undefined;
  const l = o.lot as LotPortfolio | undefined;
  return {
    permission: p && typeof p.permis === "boolean" && typeof p.le === "string" ? { permis: p.permis, le: p.le, par: p.par === "CLIENT" ? "CLIENT" : "EQUIPE", nom: p.nom ?? null } : null,
    lot: l && Array.isArray(l.documentIds) ? { prepareLe: String(l.prepareLe ?? ""), documentIds: l.documentIds.filter((x) => typeof x === "string"), dossierId: typeof l.dossierId === "string" ? l.dossierId : null, manques: Array.isArray(l.manques) ? l.manques.map(String) : [] } : null,
    ...(o.enCours === true ? { enCours: true } : {}),
  };
}

export interface PhotoProjet {
  id: string;
  nom: string;
  /** Prise de vue (EXIF) sinon téléversement. */
  date: Date;
  /** AVANT | APRES choisi par l'équipe pour l'avis Google (null = non choisi). */
  photoAvis: string | null;
}

/** 3 photos au plus de chaque côté. */
export const MAX_PHOTOS_COTE = 3;

/**
 * Photos « avant » et « après » : celles que l'équipe a choisies pour l'avis (AVANT / APRES) d'abord ; sinon, par date,
 * les premières prises avant le début des travaux (ou les premières du projet) et les dernières après la fin (ou les
 * dernières du projet). Une photo n'est jamais des deux côtés.
 */
export function choisirPhotosPortfolio(photos: PhotoProjet[], p: { debut?: Date | null; fin?: Date | null }): { avant: PhotoProjet[]; apres: PhotoProjet[] } {
  const parDate = [...photos].sort((a, b) => a.date.getTime() - b.date.getTime());
  let avant = parDate.filter((x) => x.photoAvis === "AVANT").slice(0, MAX_PHOTOS_COTE);
  let apres = parDate.filter((x) => x.photoAvis === "APRES").slice(-MAX_PHOTOS_COTE);
  const pris = () => new Set([...avant, ...apres].map((x) => x.id));
  if (!apres.length && parDate.length) {
    const fin = p.fin?.getTime();
    const candidats = parDate.filter((x) => !pris().has(x.id) && (fin == null || x.date.getTime() >= fin - 86_400_000));
    apres = (candidats.length ? candidats : parDate.filter((x) => !pris().has(x.id))).slice(-MAX_PHOTOS_COTE);
  }
  if (!avant.length && parDate.length) {
    const debut = p.debut?.getTime();
    const libres = parDate.filter((x) => !pris().has(x.id));
    const candidats = debut == null ? [] : libres.filter((x) => x.date.getTime() <= debut + 86_400_000);
    // sans date de début : les premières photos du projet, seulement s'il en reste assez pour l'après
    avant = (candidats.length ? candidats : libres.length > apres.length ? libres.slice(0, Math.min(MAX_PHOTOS_COTE, libres.length - apres.length)) : []).slice(0, MAX_PHOTOS_COTE);
  }
  return { avant, apres };
}

/** Nom d'un fichier du lot (aucune donnée du client) : « Portfolio 1 - avant.jpg », « Portfolio 2 - 3D.png ». */
export function nomFichierPortfolio(rang: number, genre: "avant" | "3D" | "apres", extension: string): string {
  return `Portfolio ${rang} - ${genre === "apres" ? "après" : genre}.${extension.replace(/^\./, "") || "jpg"}`;
}
