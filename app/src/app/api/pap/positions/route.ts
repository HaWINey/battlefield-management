/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §8, T2.8) — POST /api/pap/positions, corps { positions: { lat, lng, precisionM?,
 * at? }[] } → { ok: true, enregistrees } ; 409 sans quart ouvert (la position n'est JAMAIS gardée hors d'un quart).
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap, erreur, lireJson } from "@/lib/pap/api";
import { enregistrerPositions } from "@/lib/pap/quart";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const ctx = await contextePap("terrain");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  const corps = await lireJson<{ positions?: unknown }>(req, 200_000);
  if (!corps || !Array.isArray(corps.positions)) return erreur("Corps attendu : { positions: [...] }.");
  const r = await enregistrerPositions(ctx.orgId, ctx.user.id, corps.positions as never);
  if (!r.ok) return erreur(r.error, 409);
  return NextResponse.json(r);
}
