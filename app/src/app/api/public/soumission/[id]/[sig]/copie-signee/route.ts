import { NextResponse } from "next/server";
import { verifyQuoteToken } from "@/lib/public-link";
import { copieSignee } from "@/lib/soumission-copie-signee";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";

export const dynamic = "force-dynamic";

/** Copie SIGNÉE (PDF + certificat) — même lien signé que la page ; 404 tant que la soumission n'est pas signée. */
async function _GET(_request: Request, { params }: { params: { id: string; sig: string } }) {
  if (!verifyQuoteToken(params.id, params.sig)) return NextResponse.json({ error: "Lien invalide" }, { status: 403 });
  const pdf = await copieSignee(params.id);
  if (!pdf) return NextResponse.json({ error: "Soumission non signée" }, { status: 404 });
  return new NextResponse(new Uint8Array(pdf.buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${pdf.filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("Quote", "id", a1.params.id, () => _GET(a0, a1), () => reponseIndisponible());
}
