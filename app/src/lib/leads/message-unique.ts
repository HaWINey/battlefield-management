import { Prisma } from "@prisma/client";
import { journal } from "@/lib/journal";

/**
 * L2B-49 : `LeadMessage.providerId` est UNIQUE (un SID Twilio, un identifiant Gmail… ne s'enregistre qu'une fois ;
 * les messages sans identifiant, NULL, restent permis en nombre). Un second enregistrement du même message (renvoi du
 * webhook, deux passages simultanés) lève P2002 : c'est « déjà enregistré », pas une panne.
 */
export function estProviderIdDejaEnregistre(e: unknown): boolean {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== "P2002") return false;
  const cible = (e.meta as { target?: unknown } | undefined)?.target;
  if (Array.isArray(cible)) return cible.some((c) => String(c).includes("providerId"));
  return typeof cible === "string" && cible.includes("providerId");
}

/** Exécute l'écriture : true = enregistré ; false = déjà enregistré (même providerId) ; toute autre erreur remonte. */
export async function siMessageNouveau(ecriture: PromiseLike<unknown>, contexte: string): Promise<boolean> {
  try {
    await ecriture;
    return true;
  } catch (e) {
    if (!estProviderIdDejaEnregistre(e)) throw e;
    journal.info(`[lead-message] déjà enregistré (providerId en double) : ${contexte}`);
    return false;
  }
}
