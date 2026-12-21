import { refusFonction } from "@/lib/acces/garde";
import { createElement } from "react";
import { NextResponse } from "next/server";
import { can } from "@/lib/securite/permissions";
import type { Role } from "@prisma/client";
import { renderToBuffer } from "@react-pdf/renderer";
import { auth } from "@/auth";
import { prismaOrg } from "@/lib/organisation/db";
import { QuotePdf, type QuotePdfData } from "@/lib/pdf/quote-pdf";
import { entreprisePdf } from "@/lib/marque/serveur";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  const refusAcces = await refusFonction("soumissions", _request); // module 13 R6
  if (refusAcces) return refusAcces;
  // Étape 0 R10 : devis et factures = rôles « factures » (le terrain n'y a pas accès).
  if (!can({ role: session.user.role as Role }, "lire", "factures")) {
    return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  }

  const quote = await (await prismaOrg()).db.quote.findUnique({
    where: { id: params.id },
    include: {
      client: true,
      lead: { include: { contacts: { orderBy: { ordre: "asc" }, take: 1 } } },
      project: true,
      lignes: { orderBy: { ordre: "asc" } },
    },
  });
  if (!quote) {
    return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  }

  // Destinataire : client, sinon le lead (avec son contact principal).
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
    entreprise: await entreprisePdf(undefined, "soumission"),
  };

  const element = createElement(QuotePdf, { data }) as unknown as Parameters<
    typeof renderToBuffer
  >[0];
  const buffer = await renderToBuffer(element);

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${quote.numero}.pdf"`,
    },
  });
}
