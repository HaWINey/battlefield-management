import { createHmac } from "node:crypto";
import { secretsEgaux } from "@/lib/securite/secret";
import { urlApp } from "@/lib/config/url-app";

/** Liens publics de l'infolettre, signés HMAC (AUTH_SECRET) : bloquer, aperçu, désabonnement, images. */

export type TypeAbonne = "client" | "partenaire" | "soustraitant";
export const TYPES_ABONNES: TypeAbonne[] = ["client", "partenaire", "soustraitant"];

/**
 * Cible d'un lien de désabonnement (L1-10) :
 *  - client | partenaire | soustraitant : l'INFOLETTRE seulement (fiche.infolettreOptOut, décision de l'admin) ;
 *  - destinataire : un destinataire de CAMPAGNE (CampagneDestinataire.id) → son adresse dans la table des désabonnements
 *    (lib/envoi/desabonnements.ts#desabonnerAdresse). L'id de la ligne donne l'organisation sans mettre l'adresse dans l'URL.
 */
export type TypeLienDesabonnement = TypeAbonne | "destinataire";
export const TYPES_LIENS_DESABONNEMENT: TypeLienDesabonnement[] = [...TYPES_ABONNES, "destinataire"];

export function signer(objet: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`infolettre:${objet}`).digest("hex").slice(0, 24);
}

export function verifier(objet: string, sig: string): boolean {
  if (!sig || !process.env.AUTH_SECRET) return false;
  return secretsEgaux(signer(objet), sig);
}

export function baseCrm(): string {
  return urlApp();
}

export const lienBloquer = (id: string) => `${baseCrm()}/infolettre/bloquer/${id}/${signer(`bloquer:${id}`)}`;
export const lienApercu = (id: string, edition: string) => `${baseCrm()}/api/public/infolettre/apercu/${id}/${edition}/${signer(`apercu:${id}:${edition}`)}`;
export const lienDesabonnement = (type: TypeLienDesabonnement, id: string) => `${baseCrm()}/infolettre/desabonner/${type}/${id}/${signer(`desabonner:${type}:${id}`)}`;

/** Lien du désabonnement en un clic (en-tête List-Unsubscribe, RFC 8058 : POST) ; même signature que la page. */
export const lienDesabonnementUnClic = (type: TypeLienDesabonnement, id: string) =>
  `${baseCrm()}/api/public/desabonner?t=${type}&id=${encodeURIComponent(id)}&s=${signer(`desabonner:${type}:${id}`)}`;

/** Lien de désabonnement bien formé et bien signé (type connu, signature HMAC valide). */
export function lienDesabonnementValide(type: string, id: string, sig: string): type is TypeLienDesabonnement {
  return TYPES_LIENS_DESABONNEMENT.includes(type as TypeLienDesabonnement) && !!id && verifier(`desabonner:${type}:${id}`, sig);
}

/**
 * Image servie en JPEG redimensionné (Outlook ne lit pas le WebP) :
 *  - `doc:<id>` : photo du dossier « Infolettre » des Fichiers du CRM;
 *  - `site:<chemin>` : image publique du site de l'entreprise (assets/img/...).
 */
export const lienImage = (cle: string) => `${baseCrm()}/api/public/infolettre/image/${encodeURIComponent(cle)}/${signer(`image:${cle}`)}`;
