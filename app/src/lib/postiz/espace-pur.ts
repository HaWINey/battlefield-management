import { randomBytes, randomUUID } from "node:crypto";

/**
 * Espace Postiz d'une entreprise (lot I2) — partie PURE (aucune base, aucun réseau) : marqueur, clé d'API, mot de
 * passe, lecture de la fiche rangée dans le CRM. Le reste (base de Postiz, coffre, journal) : ./espace.ts.
 */

/** API publique de Postiz vue du conteneur du CRM (réseau Docker postiz_postiz-network). */
export const POSTIZ_API_INTERNE = "http://postiz:5000/api/public/v1";
/** Application Postiz (cadre de /publier, bouton « Ouvrir Postiz ») : défaut si POSTIZ_PUBLIC_URL n'est pas réglée. */
export const POSTIZ_URL_PUBLIQUE = "http://localhost:5000";

/** Réglage (AppSetting) de l'entreprise : fiche de son espace Postiz, SANS secret (ni clé, ni mot de passe). */
export const CLE_ESPACE_POSTIZ = "postiz:espace";

/**
 * Marqueur rangé dans Organization.description côté Postiz : relie l'espace à l'entreprise du CRM, rend la création
 * idempotente même si l'écriture côté CRM a échoué après celle de Postiz.
 */
export const marqueurEspace = (orgId: string): string => `battlefield:${orgId}`;

/** Clé d'API publique : même forme que celles de Postiz (64 caractères hexadécimaux), comparée telle quelle par Postiz. */
export const genererCleApi = (): string => randomBytes(32).toString("hex");

/** Mot de passe de connexion à Postiz : 24 caractères aléatoires (base64url, 144 bits). */
export const genererMotDePasse = (): string => randomBytes(18).toString("base64url");

/** Identifiants des lignes de Postiz (Prisma de Postiz : uuid). */
export const nouvelIdPostiz = (): string => randomUUID();

/** Courriel normalisé (Postiz compare sans tenir compte de la casse ; on range en minuscules). */
export const normaliserCourriel = (c: string): string => c.trim().toLowerCase();

export const courrielValide = (c: string): boolean => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(c);

export interface FicheEspacePostiz {
  v: 1;
  /** Organization.id côté Postiz. */
  postizOrgId: string;
  /** User.id côté Postiz (compte de connexion de l'entreprise). */
  postizUserId: string;
  courriel: string;
  creeLe: string;
  creeParNom: string | null;
  /** Le courriel avait déjà un compte Postiz : relié à l'espace, son mot de passe n'est jamais réinitialisé ici. */
  compteExistant: boolean;
  motDePasseReinitialiseLe?: string | null;
}

export function lireFiche(valeur: string | null): FicheEspacePostiz | null {
  if (!valeur) return null;
  try {
    const f = JSON.parse(valeur) as FicheEspacePostiz;
    return f && f.v === 1 && typeof f.postizOrgId === "string" && typeof f.postizUserId === "string" ? f : null;
  } catch {
    return null;
  }
}

/** Nom de l'espace côté Postiz (borné). */
export const nomEspace = (nom: string): string => (nom.trim() || "Entreprise").slice(0, 120);
