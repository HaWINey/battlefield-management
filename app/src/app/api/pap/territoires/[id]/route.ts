/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.1) — PUT /api/pap/territoires/[id] (gestion) EntreeTerritoire →
 * { ok, nbPortes } ; DELETE (gestion) → { ok } (désactivé, jamais effacé).
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap, erreur, lireJson } from "@/lib/pap/api";
import { desactiverTerritoire, modifierTerritoire, validerTerritoire, type EntreeTerritoire } from "@/lib/pap/territoires";

export const dynamic = "force-dynamic";

export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const ctx = await contextePap("gestion");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  const e = await lireJson<EntreeTerritoire>(req, 1_000_000);
  const invalide = e ? validerTerritoire(e) : "Corps JSON attendu.";
  if (invalide) return erreur(invalide);
  const r = await modifierTerritoire(ctx.orgId, params.id, e!);
  if (!r) return erreur("Territoire introuvable.", 404);
  return NextResponse.json({ ok: true, ...r });
}

export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  const ctx = await contextePap("gestion");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  if (!(await desactiverTerritoire(ctx.orgId, params.id))) return erreur("Territoire introuvable.", 404);
  return NextResponse.json({ ok: true });
}
