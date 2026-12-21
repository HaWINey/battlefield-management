/**
 * Envois de TEST classés INTERNE (exemptés de la garde d'envoi, L1-01) dont l'adresse est tapée à la main
 * (courriel de test d'une campagne) : ils ne partent qu'à l'utilisateur connecté ou à un utilisateur ACTIF de
 * l'organisation. Sinon INTERNE deviendrait une porte de sortie (envoyer n'importe quoi à un client, sans garde).
 */
import { prisma } from "@/lib/prisma";
import { getOrgId } from "@/lib/organisation/contexte";

export const MESSAGE_DESTINATAIRE_TEST =
  "Un courriel de test ne part qu'à votre adresse ou à celle d'un utilisateur actif de l'entreprise. Rien n'a été envoyé.";

/** Même adresse (casse et espaces ignorés). PURE. */
export function memeAdresse(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = (a ?? "").trim().toLowerCase();
  return x !== "" && x === (b ?? "").trim().toLowerCase();
}

/**
 * Message d'erreur si `adresse` n'est pas permise pour un envoi de test, sinon null.
 * Membership (modèle de plateforme) filtré par l'organisation ACTIVE : jamais l'utilisateur d'une autre entreprise.
 */
export async function refusDestinataireTest(adresse: string, utilisateur: { email?: string | null }): Promise<string | null> {
  if (memeAdresse(adresse, utilisateur.email)) return null;
  const email = adresse.trim();
  if (!email) return MESSAGE_DESTINATAIRE_TEST;
  const organizationId = await getOrgId();
  const membre = await prisma.membership.findFirst({
    where: { organizationId, actif: true, user: { active: true, email: { equals: email, mode: "insensitive" } } },
    select: { id: true },
  });
  return membre ? null : MESSAGE_DESTINATAIRE_TEST;
}
