import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { can } from "@/lib/securite/permissions";
import type { Role } from "@prisma/client";
import { getInvoicePdfBuffer } from "@/lib/pdf/render-invoice";
import { getOrgId } from "@/lib/organisation/contexte";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  const refusAcces = await refusFonction("comptabilite", _request); // module 13 R6
  if (refusAcces) return refusAcces;
  // Étape 0 R10 : devis et factures = rôles « factures » (le terrain n'y a pas accès).
  if (!can({ role: session.user.role as Role }, "lire", "factures")) {
    return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  }

  const pdf = await getInvoicePdfBuffer(params.id, await getOrgId());
  if (!pdf) {
    return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(pdf.buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${pdf.filename}"`,
    },
  });
}
