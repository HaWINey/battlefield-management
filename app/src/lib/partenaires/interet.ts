/**
 * Clic « Ça m'intéresse » (page publique du courriel de suivi) : l'IA des partenaires prend le relais
 * (L'admin, 2026-11-10 : « c'est à toi de me booker un call ou de les faire signer l'entente »).
 * Avant, le clic arrêtait tout et renvoyait le partenaire à l'admin (liste « À reprendre toi-même »).
 *
 * Le clic est inscrit comme un message reçu par courriel : l'agent (lib/partenaires/agent.ts) y répond
 * comme à une vraie réponse — elle offre le choix entre un appel et l'entente, sans rien envoyer
 * d'office (L'admin, 2026-11-10 : « jase avec les prospects avant ») — et la suite de la conversation
 * (questions, choix d'un moment d'appel) passe par le même chemin que les autres réponses.
 */
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";

/** Début du message inscrit pour un clic (reconnu par le prompt de l'agent). */
export const MARQUE_CLIC = "[Le partenaire a cliqué le bouton « Ça m'intéresse »";

export function corpsClicInteret(message: string | null, telephone: string | null): string {
  const ecrit = message?.trim() ? ` et a écrit : « ${message.trim().slice(0, 1000)} »` : ", sans écrire de message";
  const tel = telephone?.trim() ? ` Téléphone donné : ${telephone.trim().slice(0, 40)}.` : "";
  return `${MARQUE_CLIC} de notre courriel${ecrit}.${tel}]`;
}

/**
 * Confie le partenaire intéressé à l'IA. Retourne false (rien fait) si l'IA ne peut pas le prendre :
 * IA coupée (globalement ou pour lui), désabonné, ou pas de courriel — l'appelant garde alors
 * l'ancien chemin (alerte à l'admin).
 */
export async function confierInteretALia(referrerId: string, message: string | null, telephone: string | null, maintenant = new Date()): Promise<boolean> {
  const { iaActive, iaCoupeePour, planifierReponseIa } = await import("@/lib/partenaires/agent");
  if (!iaActive()) return false;
  const r = await (await prismaOrg()).db.referrer.findUnique({ where: { id: referrerId }, select: { email: true, emailOptOut: true, statut: true } });
  if (!r || !r.email || r.emailOptOut || r.statut === "INACTIF") return false;
  if (await iaCoupeePour(referrerId)) return false;

  // Sujet de notre dernier courriel : la réponse de l'IA part en « Re: <ce sujet> ».
  const dernierCourriel = await (await prismaOrg()).db.referrerMessage.findFirst({
    where: { referrerId, sens: "SORTANT", canal: "EMAIL", sujet: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { sujet: true },
  });
  await (await prismaOrg()).db.referrerMessage.create({
    data: { organizationId: await getOrgId(), referrerId, canal: "EMAIL", sens: "ENTRANT", sujet: dernierCourriel?.sujet ?? null, corps: corpsClicInteret(message, telephone) },
  });
  // L'IA s'en occupe : plus de « relance manuelle due » (sinon il reste dans « À reprendre toi-même »).
  await (await prismaOrg()).db.referrer.update({ where: { id: referrerId }, data: { rappelContactAt: null } });
  await planifierReponseIa(referrerId, maintenant);
  return true;
}
