import { NextResponse } from "next/server";
import { verifyQuoteToken } from "@/lib/public-link";
import { getQuotePdfBuffer } from "@/lib/pdf/render-quote";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";

export const dynamic = "force-dynamic";

/** PDF public d'une soumission — lien signé envoyé au client par texto/courriel. */
async function _GET(
  request: Request,
  { params }: { params: { id: string; sig: string } },
) {
  if (!verifyQuoteToken(params.id, params.sig)) {
    return NextResponse.json({ error: "Lien invalide" }, { status: 403 });
  }
  const pdf = await getQuotePdfBuffer(params.id);
  if (!pdf) {
    return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  }
  return new NextResponse(new Uint8Array(pdf.buffer), {
    headers: {
      "Content-Type": "application/pdf",
      // « ?telecharger=1 » (bouton « Télécharger le PDF » de la page de signature) : enregistré au lieu d'être affiché.
      "Content-Disposition": `${new URL(request.url).searchParams.get("telecharger") === "1" ? "attachment" : "inline"}; filename="${pdf.filename}"`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("Quote", "id", a1.params.id, () => _GET(a0, a1), () => reponseIndisponible());
}
