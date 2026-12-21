/**
 * Lot 5 (L5-03) — envois du terrain par la FILE HORS LIGNE (components/hors-ligne/use-file-terrain.ts) : rapport de
 * fin de journée, imprévu, déficience et photos. Charges gardées dans le téléphone (IndexedDB) et exécuteurs
 * enregistrés dans components/hors-ligne/executeurs.ts. Aucun React ici (testé dans envois-terrain.test.ts).
 *
 * Règles du socle (lib/hors-ligne/terrain.ts) : la clé de l'élément EST son idClient ; chaque envoi passe par une
 * ROUTE D'API STABLE (/api/terrain/*, /api/upload), jamais une action serveur ; le serveur reconnaît un renvoi.
 *
 * Ordre : l'élément parent (rapport, imprévu, déficience) est mis en file AVANT ses photos. Une photo part d'abord
 * dans les photos du projet (/api/upload + idClient : jamais en double), puis se joint à son parent
 * (/api/terrain/rattacher-photo). Parent pas encore enregistré → « attendre » (aucun échec compté) ; parent jamais
 * arrivé après 3 jours (refusé par le serveur) → abandon signalé, la photo reste dans les photos du projet.
 */
import type { ElementFile, ResultatEnvoi } from "@/lib/hors-ligne/file";
import { envoyerJson, resultatDeReponse, type Executeur } from "@/lib/hors-ligne/terrain";

/** Photo gardée dans le téléphone : jamais un objet File (perd son nom après rechargement sur certains iPhone). */
export interface PhotoLocale {
  blob: Blob;
  nom: string;
  type: string;
}

export type CiblePhoto = { type: "rapport"; projectId: string; jour: string } | { type: "deficience" | "imprevu"; idClient: string };

export interface ChargePhoto extends PhotoLocale {
  projectId: string;
  /** Élément auquel la joindre ; absente = photo du projet seulement. */
  cible?: CiblePhoto;
  /** Heure de la prise (ms, heure du téléphone). */
  prisLe: number;
}

export interface ChargeRapport {
  projectId: string;
  /** AAAA-MM-JJ (heure de Québec, donné par la page). */
  jour: string;
  fait: string;
  bloque: string | null;
  heures: number | null;
  meteo: string | null;
}

export interface ChargeImprevu {
  projectId: string;
  description: string;
  impactJours: number;
  /** Rôles des finances seulement (le champ n'apparaît qu'à eux ; le serveur l'ignore sinon). */
  montant: number | null;
}

export interface ChargeDeficience {
  projectId: string;
  description: string;
  assignedToId: string | null;
}

/** Clé (= idClient) du rapport d'un projet et d'un jour : un 2e enregistrement REMPLACE le premier encore en attente. */
export const cleRapport = (projectId: string, jour: string) => `rapport-${projectId}-${jour}`.slice(0, 64);

/** Au-delà, une photo dont le parent n'est jamais arrivé est abandonnée (elle reste dans les photos du projet). */
export const DELAI_MAX_PARENT_MS = 3 * 24 * 3_600_000;

export const ERREUR_PARENT_ABSENT = "Photo envoyée dans les photos du projet, mais pas jointe : l'envoi auquel elle appartenait n'est jamais arrivé.";

async function message(res: Response): Promise<string | undefined> {
  const m = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error;
  return typeof m === "string" ? m : undefined;
}

export const envoyerRapport: Executeur = (e) => envoyerJson("/api/terrain/rapport", { ...(e.charge as ChargeRapport), idClient: e.cle });
export const envoyerImprevu: Executeur = (e) => envoyerJson("/api/terrain/imprevu", { ...(e.charge as ChargeImprevu), idClient: e.cle });
export const envoyerDeficience: Executeur = (e) => envoyerJson("/api/terrain/deficience", { ...(e.charge as ChargeDeficience), idClient: e.cle });

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Exécuteur des photos. `televersees` : photos déjà reçues par le serveur pendant cette visite (on ne renvoie pas les
 * octets à chaque « attendre » ; après un rechargement, le serveur reconnaît l'idClient et ne réécrit rien).
 */
export function executeurPhoto(f: Fetch = (u, i) => fetch(u, i), maintenant: () => number = Date.now, televersees = new Set<string>()): (e: ElementFile<unknown>) => Promise<ResultatEnvoi> {
  return async (e) => {
    const c = e.charge as Partial<ChargePhoto> | null;
    if (!c || !(c.blob instanceof Blob) || !c.projectId) return { erreur: "Photo illisible dans le téléphone : reprends-la.", definitif: true };
    if (!televersees.has(e.cle)) {
      const fd = new FormData();
      fd.append("file", c.blob, c.nom || "photo.jpg");
      fd.append("projectId", c.projectId);
      fd.append("categorie", "PHOTO");
      fd.append("idClient", e.cle);
      let res: Response;
      try {
        res = await f("/api/upload", { method: "POST", body: fd, credentials: "same-origin" });
      } catch {
        return resultatDeReponse(null);
      }
      if (!res.ok) return resultatDeReponse(res.status, await message(res));
      televersees.add(e.cle);
    }
    if (!c.cible) return "ok";
    let res: Response;
    try {
      res = await f("/api/terrain/rattacher-photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoIdClient: e.cle, cible: c.cible }),
        credentials: "same-origin",
      });
    } catch {
      return resultatDeReponse(null);
    }
    if (res.status === 202) {
      // Parent pas encore enregistré (il attend dans la file, ou a été refusé).
      return maintenant() - e.ajouteLe > DELAI_MAX_PARENT_MS ? { erreur: ERREUR_PARENT_ABSENT, definitif: true } : "attendre";
    }
    if (!res.ok) {
      if (res.status === 409) televersees.delete(e.cle); // au prochain essai volontaire, on renvoie la photo
      return resultatDeReponse(res.status, await message(res));
    }
    return "ok";
  };
}

export const envoyerPhoto = executeurPhoto();
