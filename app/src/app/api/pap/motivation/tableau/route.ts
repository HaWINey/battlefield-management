/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T7.1, T7.2) — GET /api/pap/motivation/tableau[?vue=tv] (gestion) :
 * classements (jour, semaine, mois), objectifs, compétitions, badges et fil des victoires ; `vue=tv` : version légère
 * du mode TV (jour, semaine, compétitions en cours, victoires), appelée toutes les 30 s.
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap } from "@/lib/pap/api";
import { tableauMotivation, tableauTv } from "@/lib/pap/motivation-donnees";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await contextePap("gestion");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  const tv = new URL(req.url).searchParams.get("vue") === "tv";
  return NextResponse.json(tv ? await tableauTv(ctx.orgId) : await tableauMotivation(ctx.orgId), { headers: { "cache-control": "no-store" } });
}
