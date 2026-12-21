import { NextResponse } from "next/server";
import { verifyInvoiceToken } from "@/lib/public-link";
import { organisationDisponible, reponseIndisponible } from "@/lib/organisation/statut";
import { getInvoicePdfBuffer, organisationDeLaFacture } from "@/lib/pdf/render-invoice";

export const dynamic = "force-dynamic";

/** PDF public d'une facture client — lien signé envoyé par texto/courriel. */
export async function GET(
  _request: Request,
  { params }: { params: { id: string; sig: string } },
) {
  if (!verifyInvoiceToken(params.id, params.sig)) {
    return NextResponse.json({ error: "Lien invalide" }, { status: 403 });
  }
  // Pas de session : l'organisation est celle de la facture désignée par le lien signé.
  const organizationId = await organisationDeLaFacture(params.id);
  if (!(await organisationDisponible(organizationId))) return reponseIndisponible(); // module 13 R15/R17
  const pdf = organizationId ? await getInvoicePdfBuffer(params.id, organizationId) : null;
  if (!pdf) {
    return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  }
  return new NextResponse(new Uint8Array(pdf.buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${pdf.filename}"`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
