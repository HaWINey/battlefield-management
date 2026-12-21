import { NextResponse } from "next/server";
import { verifyQuoteToken } from "@/lib/public-link";
import { prismaOrg } from "@/lib/organisation/db";
import { stockage } from "@/lib/storage";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { imagesConception, lireConception } from "@/lib/configurateur-3d/conception-soumission";

export const dynamic = "force-dynamic";

/**
 * Image n (1, 2, 3…) de la section « Votre conception » d'une soumission (G3) : image réaliste puis vues 3D, telles que
 * gardées à la génération (copies JPEG). Même accès que la page de signature (lien signé HMAC).
 */
async function _GET(_request: Request, { params }: { params: { id: string; sig: string; n: string } }) {
  if (!verifyQuoteToken(params.id, params.sig)) return NextResponse.json({ error: "Lien invalide" }, { status: 403 });
  const n = Number(params.n);
  if (!Number.isInteger(n) || n < 1 || n > 10) return NextResponse.json({ error: "Image invalide" }, { status: 400 });
  const q = await (await prismaOrg()).db.quote.findUnique({ where: { id: params.id }, select: { aiDraft: true } });
  const draft = (q?.aiDraft as { draft?: { conception?: unknown; sansConception?: boolean } } | null)?.draft;
  const c = draft && !draft.sansConception ? lireConception(draft.conception) : null;
  const im = c ? imagesConception(c)[n - 1] : null;
  if (!im) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  const octets = await stockage().get(im.cle).catch(() => null);
  if (!octets) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  return new NextResponse(new Uint8Array(octets), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("Quote", "id", a1.params.id, () => _GET(a0, a1), () => reponseIndisponible());
}
