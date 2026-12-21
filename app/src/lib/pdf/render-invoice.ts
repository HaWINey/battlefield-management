import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { formatDate } from "@/lib/utils";
import { InvoicePdf, type InvoicePdfData } from "./invoice-pdf";
import { entreprisePdf } from "@/lib/marque/serveur";

/**
 * Organisation d'une facture, lue sur la ligne (lien public signé : pas de session). SQL brut : la
 * garde exige une organisation pour tout accès Prisma à Invoice, et c'est justement elle qu'on cherche.
 */
export async function organisationDeLaFacture(invoiceId: string): Promise<string | null> {
  const r = await prismaPlateforme.$queryRaw<{ organizationId: string }[]>`SELECT "organizationId" FROM "Invoice" WHERE "id" = ${invoiceId}`;
  return r[0]?.organizationId ?? null;
}

/**
 * Données du PDF d'une facture client (lignes, paiements, entreprise émettrice = celle de l'organisation). Facture
 * d'une autre organisation = null (introuvable).
 */
export async function donneesFacture(invoiceId: string, organizationId: string): Promise<InvoicePdfData | null> {
  const invoice = await prismaPourOrg(prisma, organizationId).invoice.findUnique({
    where: { id: invoiceId },
    include: {
      client: true,
      project: { select: { name: true } },
      lignes: { orderBy: { ordre: "asc" } },
      payments: true,
    },
  });
  if (!invoice) return null;

  const paye = invoice.payments.reduce((s, p) => s + Number(p.montant), 0);

  const data: InvoicePdfData = {
    numero: invoice.numero,
    date: formatDate(invoice.date),
    dateEcheance: invoice.dateEcheance ? formatDate(invoice.dateEcheance) : null,
    clientName: invoice.client.name,
    clientAddress: invoice.client.address,
    clientCity: invoice.client.city
      ? `${invoice.client.city}${invoice.client.postalCode ? " " + invoice.client.postalCode : ""}`
      : null,
    clientEmail: invoice.client.email,
    clientPhone: invoice.client.phone,
    projectName: invoice.project?.name ?? null,
    lignes: invoice.lignes.map((l) => ({
      description: l.description,
      quantite: Number(l.quantite),
      prixUnitaire: Number(l.prixUnitaire),
      montant: Number(l.montant),
    })),
    sousTotal: Number(invoice.sousTotal),
    tps: Number(invoice.tps),
    tvq: Number(invoice.tvq),
    total: Number(invoice.total),
    paye,
    solde: Number(invoice.total) - paye,
    notes: invoice.notes,
    entreprise: await entreprisePdf(organizationId, "facture"),
  };
  return data;
}

/**
 * Génère le PDF d'une facture client, dans l'organisation donnée (session : getOrgId() ; lien public signé :
 * organisationDeLaFacture). Facture d'une autre organisation = null (introuvable).
 */
export async function getInvoicePdfBuffer(
  invoiceId: string,
  organizationId: string,
): Promise<{ buffer: Buffer; filename: string } | null> {
  const data = await donneesFacture(invoiceId, organizationId);
  if (!data) return null;

  const element = createElement(InvoicePdf, { data }) as unknown as Parameters<
    typeof renderToBuffer
  >[0];
  const buffer = await renderToBuffer(element);
  return { buffer: Buffer.from(buffer), filename: `${data.numero}.pdf` };
}
