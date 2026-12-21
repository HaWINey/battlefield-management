/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T1.5, T-E) — GET /api/pap/portes?minLat&minLng&maxLat&maxLng&zoom
 * → { regroupe: false, points: PointCarte[], total } | { regroupe: true, points: GroupeCarte[], total }.
 * Ciblage (facultatif) : valeurMin/Max, valeurTerrainMin/Max, valeurBatimentMin/Max, aireTerrainMin, anneeMin/Max, achatDepuis.
 * Vendeur : seulement les portes de SES territoires. Fonction porte_a_porte exigée.
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap, erreur, nombre } from "@/lib/pap/api";
import { lireFiltreCible, pointsDeZone, zoneValide } from "@/lib/pap/portes";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await contextePap("terrain");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  const q = new URL(req.url).searchParams;
  const zone = { minLat: nombre(q.get("minLat")), minLng: nombre(q.get("minLng")), maxLat: nombre(q.get("maxLat")), maxLng: nombre(q.get("maxLng")) };
  if (!zoneValide(zone as never)) return erreur("Zone invalide (minLat, minLng, maxLat, maxLng ; 0,25° au plus).");
  const zoom = Math.max(0, Math.min(22, nombre(q.get("zoom")) ?? 16));
  const r = await pointsDeZone(ctx.orgId, ctx.gestion ? null : ctx.user.id, zone as never, zoom, new Date(), lireFiltreCible(q));
  return NextResponse.json(r);
}
