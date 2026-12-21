import { NextResponse } from "next/server";
import { verifyQuoteToken } from "@/lib/public-link";
import { getQuotePdfBuffer } from "@/lib/pdf/render-quote";
import { pagePdfEnPng } from "@/lib/pdf-images";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";

export const dynamic = "force-dynamic";

/** Une page du PDF public d'une soumission, en image (page de consultation : défilement sans lecteur PDF). */
async function _GET(
  _request: Request,
  { params }: { params: { id: string; sig: string; page: string } },
) {
  if (!verifyQuoteToken(params.id, params.sig)) {
    return NextResponse.json({ error: "Lien invalide" }, { status: 403 });
  }
  const page = Number(params.page);
  if (!Number.isInteger(page) || page < 1 || page > 50) {
    return NextResponse.json({ error: "Page invalide" }, { status: 400 });
  }
  const pdf = await getQuotePdfBuffer(params.id);
  if (!pdf) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  try {
    const png = await pagePdfEnPng(pdf.buffer, page, 150);
    return new NextResponse(new Uint8Array(png), {
      headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600" },
    });
  } catch {
    return NextResponse.json({ error: "Page introuvable" }, { status: 404 });
  }
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("Quote", "id", a1.params.id, () => _GET(a0, a1), () => reponseIndisponible());
}
