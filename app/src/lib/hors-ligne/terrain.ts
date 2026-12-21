/**
 * Lot 5 (L5-01) — règles PURES de la file hors ligne du TERRAIN (écrans /m/*) : base IndexedDB, clé d'idempotence,
 * registre des exécuteurs par genre, lecture d'une réponse HTTP. Ni React, ni IndexedDB, ni réseau (testé à part).
 *
 * Contrat pour chaque module qui met un envoi en file (vague 2 : pointage, rapport, photos…) :
 *  - la clé de l'élément EST son `idClient` (généré sur l'appareil, `nouvelIdClient`) : le serveur la reçoit et
 *    reconnaît un renvoi (L5-02) → jamais de doublon, même si la réponse s'est perdue en route ;
 *  - l'exécuteur appelle une ROUTE API STABLE (`/api/terrain/...`), jamais une action serveur Next : l'identifiant
 *    d'une action change à chaque build, un envoi gardé avant un déploiement échouerait après ;
 *  - la charge ne contient que ce que l'écran affiche déjà à l'employé (rien de plus sensible en clair dans le téléphone).
 */
import type { ElementFile, ResultatEnvoi } from "./file";

/** Base IndexedDB du terrain (séparée de « releve-hors-ligne », de « pap-terrain »…). */
export const BASE_TERRAIN = "terrain-hors-ligne";
/** Une seule file pour tout le terrain (ordre global des gestes de l'employé). */
export const NOM_FILE_TERRAIN = "terrain";

/** Même règle que le porte-à-porte (lib/pap/cognage.ts) et que le serveur (lib/hors-ligne/serveur.ts). */
export const ID_CLIENT_RE = /^[0-9a-zA-Z-]{8,64}$/;

/** Clé d'idempotence créée sur l'appareil (UUID ; repli aléatoire si `crypto.randomUUID` manque, vieux Safari). */
export function nouvelIdClient(c: Pick<Crypto, "getRandomValues"> & Partial<Pick<Crypto, "randomUUID">> | undefined = (globalThis as { crypto?: Crypto }).crypto): string {
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const octets = new Uint8Array(16);
  if (c && typeof c.getRandomValues === "function") c.getRandomValues(octets);
  else for (let i = 0; i < octets.length; i++) octets[i] = Math.floor(Math.random() * 256);
  const h = Array.from(octets, (o) => o.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Envoi d'UN élément d'un genre donné. */
export type Executeur = (e: ElementFile<unknown>) => Promise<ResultatEnvoi>;
export type Registre = Record<string, Executeur>;

export const ERREUR_GENRE_INCONNU = "Type d'envoi inconnu de cette version de l'appli : rouvrez-la puis réessayez.";

/**
 * Exécuteur de la file : choisit celui du genre. Genre sans exécuteur (élément mis en file par une version plus
 * récente de l'appli, par exemple) = ABANDON SIGNALÉ (gardé dans `abandonnes`, « Réessayer » possible), jamais perdu
 * en silence ni renvoyé en boucle.
 */
export function executeurDuRegistre(registre: Registre): Executeur {
  return async (e) => {
    const x = Object.prototype.hasOwnProperty.call(registre, e.genre) ? registre[e.genre] : undefined;
    if (!x) return { erreur: ERREUR_GENRE_INCONNU, definitif: true };
    return x(e);
  };
}

/**
 * Réponse d'une route API → résultat pour la file. `status` null = pas de réponse (réseau coupé).
 *  - 2xx : envoyé (un renvoi déjà reçu répond aussi 2xx : le serveur reconnaît son idClient) ;
 *  - pas de réponse ou 401 (session échue : l'employé se reconnecte) : « hors ligne », rien n'est compté ;
 *  - 408, 429, 5xx (serveur qui redémarre pendant un déploiement…) : échec, réessayé avec recul ;
 *  - autre 4xx (refus du serveur : donnée invalide, accès refusé) : abandon signalé tout de suite.
 */
export function resultatDeReponse(status: number | null, message?: string): ResultatEnvoi {
  if (status === null || status === 401) return "hors_ligne";
  if (status >= 200 && status < 300) return "ok";
  const erreur = (message ?? "").trim() || `Erreur du serveur (${status})`;
  if (status === 408 || status === 429 || status >= 500) return { erreur };
  return { erreur, definitif: true };
}

/** POST JSON vers une route stable, résultat pour la file (aide pour les exécuteurs). */
export async function envoyerJson(url: string, corps: unknown): Promise<ResultatEnvoi> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps), credentials: "same-origin" });
  } catch {
    return resultatDeReponse(null);
  }
  if (res.ok) return "ok";
  const message = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error;
  return resultatDeReponse(res.status, typeof message === "string" ? message : undefined);
}

/** Phrase du bandeau : « 2 photos et 1 pointage en attente d'envoi » ; « » si rien n'attend. */
export function phraseBandeau(phrase: string, total: number): string {
  if (total <= 0) return "";
  return `${phrase || `${total} envoi${total > 1 ? "s" : ""}`} en attente d'envoi`;
}
