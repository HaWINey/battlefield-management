/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.7) — GET /api/pap/commissions?statut=&vendeurId= → { commissions:
 * CommissionVue[] }. Vendeur : SES commissions seulement, sans la base de la soumission (base = null).
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap } from "@/lib/pap/api";
import { listerCommissions } from "@/lib/pap/commissions";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await contextePap("terrain");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  const q = new URL(req.url).searchParams;
  const commissions = await listerCommissions(ctx.orgId, ctx.gestion
    ? { vendeurId: q.get("vendeurId"), statut: q.get("statut") }
    : { vendeurId: ctx.user.id, statut: q.get("statut"), pourVendeur: true });
  return NextResponse.json({ commissions });
}
