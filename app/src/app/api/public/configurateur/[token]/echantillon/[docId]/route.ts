import { NextResponse } from "next/server";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { prismaOrg } from "@/lib/organisation/db";
import { stockage } from "@/lib/storage";
import { resoudreToken } from "@/lib/configurateur-3d/serveur/flux";

export const dynamic = "force-dynamic";

/** Photo d'un échantillon du catalogue de finis, pour la page client (seulement une photo du catalogue). */
async function _GET(_r: Request, { params }: { params: { token: string; docId: string } }) {
  if (!(await resoudreToken(params.token))) return new NextResponse("Introuvable", { status: 404 });
  const { db } = await prismaOrg();
  const fini = await db.finiCatalogue.findFirst({ where: { imageEchantillonDocumentId: params.docId, visibleClient: true }, select: { id: true } });
  if (!fini) return new NextResponse("Introuvable", { status: 404 });
  const doc = await db.document.findUnique({ where: { id: params.docId }, select: { cheminFichier: true, type: true } });
  if (!doc?.cheminFichier || !doc.type?.startsWith("image/")) return new NextResponse("Introuvable", { status: 404 });
  const buf = await stockage().get(doc.cheminFichier);
  return new NextResponse(new Uint8Array(buf), { headers: { "content-type": doc.type, "cache-control": "private, max-age=3600" } });
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("ConfigurateurPartage", "token", a1.params.token, () => _GET(a0, a1), () => reponseIndisponible(true));
}
