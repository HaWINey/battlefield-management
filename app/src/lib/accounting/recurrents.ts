import type { Prisma } from "@prisma/client";
import { clientComptable, nextSequence } from "./posting";
import { computeTotaux } from "./tax";
import { avancerDate, postExpenseTx } from "./documents";
import { jourComptable } from "@/lib/fuseau-quebec";

/**
 * Dépenses récurrentes, UNE récurrence à la fois (L2B-25) : l'appelant ouvre une transaction par récurrence, donc une
 * récurrence en erreur (compte inactif, période fermée…) ne bloque plus les autres. Même génération que
 * `generateRecurringDueTx` (documents.ts), avec en plus le jour d'ancrage (fin de mois juste) et un verrou par récurrence
 * (deux clics = une seule génération). Rien n'est automatique : appelé par le bouton « Générer les échues » (Q-3).
 */

/** Jour d'ancrage (1-31) : jour de la toute première dépense générée (= date de départ), sinon celui de la prochaine date. */
export function jourAncreDe(premiere: Date | null | undefined, prochaine: Date): number {
  return Number(jourComptable(premiere ?? prochaine).toISOString().slice(8, 10));
}

export async function genererRecurrenceDueTx(
  txRecu: Prisma.TransactionClient,
  recurringId: string,
  asOf: Date,
  opts: { createdById?: string | null; organizationId?: string } = {},
): Promise<{ expenseId: string; entryId: string }[]> {
  const { db: tx, organizationId } = await clientComptable(txRecu, opts.organizationId);
  await txRecu.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`recurrent:${organizationId}:${recurringId}`}))`;
  // Relu sous le verrou : un second clic simultané voit la prochaine date déjà avancée.
  const r = await tx.recurringExpense.findUnique({ where: { id: recurringId }, include: { taxCode: true } });
  if (!r || !r.actif || r.prochaineDate > asOf) return [];
  const premiere = await tx.expense.findFirst({ where: { recurringExpenseId: r.id }, orderBy: { date: "asc" }, select: { date: true } });
  const ancre = jourAncreDe(premiere?.date, r.prochaineDate);

  const created: { expenseId: string; entryId: string }[] = [];
  let prochaine = r.prochaineDate;
  let guard = 0;
  while (prochaine <= asOf && guard++ < 60) {
    const totaux = computeTotaux([{ montant: r.montant, tauxTps: r.taxCode?.tauxTps ?? 0, tauxTvq: r.taxCode?.tauxTvq ?? 0 }]);
    const seq = await nextSequence(tx, "expense", organizationId);
    const exp = await tx.expense.create({
      data: {
        organizationId,
        numero: `DEP-${String(seq).padStart(6, "0")}`,
        date: jourComptable(prochaine),
        vendorId: r.vendorId,
        compteId: r.compteId,
        montant: r.montant,
        tps: totaux.tps,
        tvq: totaux.tvq,
        total: totaux.total,
        taxCodeId: r.taxCodeId,
        projectId: r.projectId,
        compteBanqueId: r.compteBanqueId,
        recurringExpenseId: r.id,
        createdById: opts.createdById ?? null,
      },
    });
    const entry = await postExpenseTx(tx, exp.id, { createdById: opts.createdById, organizationId });
    created.push({ expenseId: exp.id, entryId: entry.id });
    prochaine = avancerDate(prochaine, r.frequence, ancre);
  }
  await tx.recurringExpense.update({ where: { id: r.id }, data: { prochaineDate: prochaine } });
  return created;
}
