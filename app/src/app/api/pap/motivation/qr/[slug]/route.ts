/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T7.3) — GET /api/pap/motivation/qr/<slug>[?porte=<porteId>][&taille=px]
 * [&format=svg] → image du QR de la carte d'affaires /v/<slug> (PNG par défaut, pour l'impression des cartes et des
 * accroche-portes). `porte` : lien signé (?p=) qui rattachera le lead à cette porte. Gestion, ou le vendeur pour SA carte.
 */
import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap, erreur } from "@/lib/pap/api";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { basePublique, lienCarte } from "@/lib/pap/motivation-lien";
import { slugValide } from "@/lib/pap/vendeurs";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: { slug: string } }) {
  const ctx = await contextePap("terrain");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  if (!slugValide(params.slug)) return erreur("Identifiant invalide.", 404);
  const db = prismaPourOrg(prisma, ctx.orgId);
  const profil = await db.vendeurPap.findFirst({ where: { slug: params.slug, organizationId: ctx.orgId }, select: { userId: true } });
  if (!profil || (!ctx.gestion && profil.userId !== ctx.user.id)) return erreur("Introuvable.", 404);
  const q = new URL(req.url).searchParams;
  const porteId = q.get("porte");
  if (porteId && !(await db.porte.findFirst({ where: { id: porteId, organizationId: ctx.orgId }, select: { id: true } }))) return erreur("Porte introuvable.", 404);
  const url = lienCarte(basePublique(), params.slug, porteId, process.env.AUTH_SECRET);
  const taille = Math.min(2048, Math.max(128, Number(q.get("taille")) || 512));
  const entetes = { "cache-control": "private, max-age=300", "x-lien-carte": url };
  if (q.get("format") === "svg") {
    return new Response(await QRCode.toString(url, { type: "svg", margin: 2, width: taille, errorCorrectionLevel: "M" }), { headers: { ...entetes, "content-type": "image/svg+xml" } });
  }
  const png = await QRCode.toBuffer(url, { type: "png", margin: 2, width: taille, errorCorrectionLevel: "M" });
  return new NextResponse(new Uint8Array(png), { headers: { ...entetes, "content-type": "image/png", "content-disposition": `inline; filename="qr-${params.slug}.png"` } });
}
