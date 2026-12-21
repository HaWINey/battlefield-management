/**
 * Verrouillage d'une estimation V2 (2026-11-25) : quand sa soumission part chez le client (ENVOYE) ou est acceptée /
 * signée, PAS à la génération. Appelé par l'envoi (send-quote-core), le changement de statut (devis/actions) et la
 * signature en ligne. Au mieux : un échec ne bloque jamais l'envoi ni la signature.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";

export async function verrouillerEstimationsDuDevis(quoteId: string): Promise<void> {
  try {
    await (await prismaOrg()).db.estimate.updateMany({ where: { quoteId, statut: { not: "VERROUILLE" } }, data: { statut: "VERROUILLE" } });
  } catch (e) {
    journal.error(`[estimation] verrouillage après envoi impossible (devis ${quoteId})`, e);
  }
}
