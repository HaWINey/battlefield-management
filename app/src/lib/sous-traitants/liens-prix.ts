import { createHmac, timingSafeEqual } from "node:crypto";
import { urlApp } from "@/lib/config/url-app";

/**
 * Liens publics de la demande de prix (signés HMAC avec AUTH_SECRET, comme ceux des partenaires) :
 * page « Vos tarifs » et désabonnement. L'identifiant seul ne suffit pas.
 */
export function signerSousTraitant(id: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`sous-traitant:${id}`).digest("hex").slice(0, 24);
}

export function verifierSousTraitant(id: string, sig: string): boolean {
  if (!sig || !process.env.AUTH_SECRET) return false;
  const a = Buffer.from(signerSousTraitant(id));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

const base = () => urlApp();

export const lienTarifs = (id: string) => `${base()}/sous-traitant/${id}/${signerSousTraitant(id)}`;
export const lienDesabonnementSt = (id: string) => `${lienTarifs(id)}/desabonner`;

// ── Demande de prix d'un projet : durée du lien et lien 3D anonyme (H1) ─────────

/** Un lien de projet (page de réponse ET lien 3D) reste valide 90 jours après l'envoi. */
export const DUREE_LIEN_PROJET_JOURS = 90;
export const lienProjetExpire = (envoyeLe: Date | null, maintenant = new Date()) =>
  !!envoyeLe && maintenant.getTime() - envoyeLe.getTime() > DUREE_LIEN_PROJET_JOURS * 86_400_000;

/**
 * Lien 3D en lecture seule d'une réponse de demande de prix : jeton PROPRE (HMAC « conception-st: »), distinct de la
 * page de réponse ; il expire avec elle et l'équipe peut le couper (DemandePrixProjet.lien3dRevoqueLe).
 */
export function signerLien3d(reponseId: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`conception-st:${reponseId}`).digest("hex").slice(0, 24);
}
export function verifierLien3d(reponseId: string, sig: string): boolean {
  if (!sig || !process.env.AUTH_SECRET) return false;
  const a = Buffer.from(signerLien3d(reponseId));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}
export const lien3dSousTraitant = (reponseId: string) => `${base()}/conception/st/${reponseId}/${signerLien3d(reponseId)}`;
