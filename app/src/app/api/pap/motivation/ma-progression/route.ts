/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T7.2) — GET /api/pap/motivation/ma-progression[?vendeurId=] → MaProgressionVue
 * (objectifs du vendeur et de l'équipe avec leur progression, rang du jour et de la semaine). Vendeur : les siens
 * seulement ; gestion : `vendeurId` au choix.
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap, erreur } from "@/lib/pap/api";
import { maProgression } from "@/lib/pap/motivation-donnees";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await contextePap("terrain");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  const demande = new URL(req.url).searchParams.get("vendeurId");
  const vendeurId = ctx.gestion ? demande || ctx.user.id : ctx.user.id;
  if (!vendeurId) return erreur("Vendeur requis.");
  return NextResponse.json(await maProgression(ctx.orgId, vendeurId), { headers: { "cache-control": "no-store" } });
}
