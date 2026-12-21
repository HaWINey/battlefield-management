/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.1) — GET /api/pap/territoires → { territoires: TerritoireVue[] }
 * (vendeur : les siens, actifs ; gestion : tous, ?inactifs=1) ; POST (gestion) EntreeTerritoire → { ok, id, nbPortes }.
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap, erreur, lireJson } from "@/lib/pap/api";
import { creerTerritoire, listerTerritoires, validerTerritoire, type EntreeTerritoire } from "@/lib/pap/territoires";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await contextePap("terrain");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  const inactifs = new URL(req.url).searchParams.get("inactifs") === "1";
  const territoires = await listerTerritoires(ctx.orgId, ctx.gestion ? { inclureInactifs: inactifs } : { vendeurId: ctx.user.id });
  return NextResponse.json({ territoires });
}

export async function POST(req: Request) {
  const ctx = await contextePap("gestion");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  const e = await lireJson<EntreeTerritoire>(req, 1_000_000);
  const invalide = e ? validerTerritoire(e) : "Corps JSON attendu.";
  if (invalide) return erreur(invalide);
  return NextResponse.json({ ok: true, ...(await creerTerritoire(ctx.orgId, e!)) });
}
