import type { InvoiceStatut, BillStatut } from "@prisma/client";

type Variant = "default" | "secondary" | "destructive" | "outline";

export const invoiceStatutLabel: Record<InvoiceStatut, string> = {
  BROUILLON: "Brouillon",
  ENVOYEE: "Envoyée",
  PAYEE: "Payée",
  EN_RETARD: "En retard",
  ANNULEE: "Annulée",
};

export const invoiceStatutVariant: Record<InvoiceStatut, Variant> = {
  BROUILLON: "outline",
  ENVOYEE: "secondary",
  PAYEE: "default",
  EN_RETARD: "destructive",
  ANNULEE: "outline",
};

export const billStatutLabel: Record<BillStatut, string> = {
  BROUILLON: "Brouillon",
  A_PAYER: "À payer",
  PAYEE: "Payée",
  EN_RETARD: "En retard",
  ANNULEE: "Annulée",
};

export const billStatutVariant: Record<BillStatut, Variant> = {
  BROUILLON: "outline",
  A_PAYER: "secondary",
  PAYEE: "default",
  EN_RETARD: "destructive",
  ANNULEE: "outline",
};
