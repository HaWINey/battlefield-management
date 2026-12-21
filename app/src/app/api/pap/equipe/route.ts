/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.4) — GET /api/pap/equipe (gestion) → { membres: MembreEquipe[],
 * activite: Activite[] } (lib/pap/equipe.ts). Refusé au vendeur (middleware et ici).
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap } from "@/lib/pap/api";
import { equipePap } from "@/lib/pap/equipe";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await contextePap("gestion");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  return NextResponse.json(await equipePap(ctx.orgId), { headers: { "cache-control": "no-store" } });
}
