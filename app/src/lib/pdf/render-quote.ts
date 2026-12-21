import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { prismaOrg } from "@/lib/organisation/db";
import { cleTeleversement, stockage } from "@/lib/storage";
import { formatDate } from "@/lib/utils";
import { entreprisePdf } from "@/lib/marque/serveur";
import { QuotePdf, type QuotePdfData } from "./quote-pdf";

/**
 * Retourne le PDF d'une soumission : le PDF téléversé par l'utilisateur
 * (pdfCustomPath) s'il existe, sinon un PDF généré depuis les lignes.
 */
export async function getQuotePdfBuffer(
  quoteId: string,
): Promise<{ buffer: Buffer; filename: string } | null> {
  const quote = await (await prismaOrg()).db.quote.findUnique({
    where: { id: quoteId },
    include: {
      client: true,
      lead: { include: { contacts: { orderBy: { ordre: "asc" }, take: 1 } } },
      project: true,
      lignes: { orderBy: { ordre: "asc" } },
    },
  });
  if (!quote) return null;

  if (quote.pdfCustomPath) {
    try {
      const buffer = await stockage().get(cleTeleversement(quote.pdfCustomPath));
      return { buffer, filename: `${quote.numero}.pdf` };
    } catch {
      // fichier manquant → on retombe sur le PDF généré
    }
  }

  const leadContact = quote.lead?.contacts[0];
  const recipient = quote.client
    ? {
        name: quote.client.name,
        address: quote.client.address,
        city: quote.client.city,
        postalCode: quote.client.postalCode,
        email: quote.client.email,
        phone: quote.client.phone,
      }
    : {
        name: leadContact?.nom ?? quote.lead?.title ?? "—",
        address: quote.lead?.address ?? null,
        city: quote.lead?.city ?? null,
        postalCode: quote.lead?.postalCode ?? null,
        email: leadContact?.email ?? null,
        phone: leadContact?.telephone ?? null,
      };

  const data: QuotePdfData = {
    numero: quote.numero,
    date: formatDate(quote.createdAt),
    dateValidite: quote.dateValidite ? formatDate(quote.dateValidite) : null,
    clientName: recipient.name,
    clientAddress: recipient.address,
    clientCity: recipient.city
      ? `${recipient.city}${recipient.postalCode ? " " + recipient.postalCode : ""}`
      : null,
    clientEmail: recipient.email,
    clientPhone: recipient.phone,
    projectName: quote.project?.name ?? null,
    lignes: quote.lignes.map((l) => ({
      description: l.description,
      quantite: Number(l.quantite),
      prixUnitaire: Number(l.prixUnitaire),
      montant: Number(l.montant),
    })),
    sousTotal: Number(quote.sousTotal),
    tps: Number(quote.tps),
    tvq: Number(quote.tvq),
    total: Number(quote.total),
    notes: quote.notes,
    // En-tête de l'entreprise de la soumission (Exemple comprise : jamais le nom de la plateforme).
    entreprise: await entreprisePdf(quote.organizationId, "soumission"),
  };

  const element = createElement(QuotePdf, { data }) as unknown as Parameters<
    typeof renderToBuffer
  >[0];
  const buffer = await renderToBuffer(element);
  return { buffer: Buffer.from(buffer), filename: `${quote.numero}.pdf` };
}
