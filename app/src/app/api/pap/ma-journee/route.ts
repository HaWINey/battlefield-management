/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.1, T4.1) — GET /api/pap/ma-journee → MaJournee (lib/pap/equipe.ts) :
 * ce que le téléphone garde hors ligne (territoires, portes, revisites, statuts, catégories, aide-mémoire, villes, permis).
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap } from "@/lib/pap/api";
import { maJournee } from "@/lib/pap/equipe";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await contextePap("terrain");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  return NextResponse.json(await maJournee(ctx.orgId, ctx.user), { headers: { "cache-control": "no-store" } });
}
