import type { Prisma } from "@prisma/client";
import { clientComptable, getClotureDate, PostingError, reverseEntryTx } from "./posting";

/**
 * L2B-17 — Pointage corrigé, supprimé ou désapprouvé APRÈS comptabilisation : la main-d'œuvre au grand livre doit suivre.
 * On ne modifie jamais l'écriture MAIN_OEUVRE (immuable) : on la CONTREPASSE, dans la transaction reçue, à la date de
 * l'écriture d'origine (le coût du jour du quart disparaît du bon mois), puis l'appelant recomptabilise par postLaborTx
 * si le pointage reste approuvé (postEntryTx ignore une écriture déjà contrepassée).
 *
 * Période fermée : refus clair (PostingError) — la paie de ce mois est close, la correction se fait par une écriture dans
 * une période ouverte. Aucune écriture MAIN_OEUVRE active → rien à faire (`annulee: false`).
 */
export async function annulerMainOeuvreTx(
  txRecu: Prisma.TransactionClient,
  timeClockEntryId: string,
  opts: { createdById?: string | null; organizationId?: string; motif?: string } = {},
): Promise<{ annulee: boolean; contrepassationId?: string }> {
  const { db: tx, organizationId } = await clientComptable(txRecu, opts.organizationId);
  const originale = await tx.journalEntry.findFirst({
    where: { sourceType: "MAIN_OEUVRE", sourceId: timeClockEntryId, statut: "COMPTABILISE", reversalOfId: null, reversedBy: null },
    select: { id: true, numero: true, date: true, description: true },
  });
  if (!originale) return { annulee: false };

  const cloture = await getClotureDate(tx, organizationId);
  if (cloture && originale.date <= cloture) {
    const jour = originale.date.toISOString().slice(0, 10);
    throw new PostingError(
      `La période comptable est fermée jusqu'au ${cloture.toISOString().slice(0, 10)} : la main-d'œuvre de ce pointage (${jour}, ${originale.numero}) ne peut plus être corrigée. Corrigez par une entrée datée dans une période ouverte.`,
    );
  }
  const c = await reverseEntryTx(tx, originale.id, {
    date: originale.date,
    description: `Contrepassation de ${originale.numero} — ${originale.description} (${opts.motif ?? "pointage corrigé"})`,
    createdById: opts.createdById ?? null,
    organizationId,
  });
  return { annulee: true, contrepassationId: c.id };
}
