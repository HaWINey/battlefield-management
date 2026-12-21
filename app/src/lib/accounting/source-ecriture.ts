import type { Prisma } from "@prisma/client";

type Db = Prisma.TransactionClient;

/** Lien vers la pièce d'origine d'une écriture (facture, paiement, dépense…), ou null s'il n'y a pas de fiche. */
export async function lienSourceEcriture(db: Db, sourceType: string, sourceId: string | null): Promise<{ href: string; label: string } | null> {
  if (!sourceId) return null;
  switch (sourceType) {
    case "FACTURE_CLIENT":
      return { href: `/comptabilite/factures/${sourceId}`, label: "Voir la facture" };
    case "FACTURE_FOURNISSEUR":
      return { href: `/comptabilite/fournisseurs/${sourceId}`, label: "Voir la facture fournisseur" };
    case "DEPENSE":
    case "DEPENSE_FIXE":
      return (await db.expense.findUnique({ where: { id: sourceId }, select: { id: true } }))
        ? { href: `/comptabilite/depenses/${sourceId}`, label: "Voir la dépense" }
        : null;
    case "PAIEMENT_RECU":
    case "PAIEMENT_EMIS": {
      const p = await db.payment.findUnique({ where: { id: sourceId }, select: { invoiceId: true, billId: true } });
      if (p?.invoiceId) return { href: `/comptabilite/factures/${p.invoiceId}`, label: "Voir la facture payée" };
      if (p?.billId) return { href: `/comptabilite/fournisseurs/${p.billId}`, label: "Voir la facture payée" };
      return null;
    }
    default:
      return null;
  }
}
