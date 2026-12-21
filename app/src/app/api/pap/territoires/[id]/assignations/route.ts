/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.1) — PUT /api/pap/territoires/[id]/assignations (gestion),
 * corps { vendeurIds: string[] } (remplace la liste) → { ok: true, vendeurs }.
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap, erreur, lireJson } from "@/lib/pap/api";
import { assignerTerritoire } from "@/lib/pap/territoires";

export const dynamic = "force-dynamic";

export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const ctx = await contextePap("gestion");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  const e = await lireJson<{ vendeurIds?: unknown }>(req, 100_000);
  if (!e || !Array.isArray(e.vendeurIds) || !e.vendeurIds.every((x) => typeof x === "string")) return erreur("Corps attendu : { vendeurIds: string[] }.");
  const r = await assignerTerritoire(ctx.orgId, params.id, e.vendeurIds as string[]);
  if (!r.ok) return erreur(r.error);
  return NextResponse.json(r);
}
