/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.10) — POST /api/pap/cognages, corps { cognages: EntreeCognage[] } (100 au
 * plus) → { acceptes: idClient[], refuses: { idClient, raison }[] }. IDEMPOTENT par idClient (file hors ligne).
 * Le vendeur est celui de la session (lib/pap/cognage.ts).
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap, erreur, lireJson } from "@/lib/pap/api";
import { enregistrerCognages, type EntreeCognage } from "@/lib/pap/cognage";

export const dynamic = "force-dynamic";
const MAX_LOT = 100;

export async function POST(req: Request) {
  const ctx = await contextePap("terrain");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  const corps = await lireJson<{ cognages?: unknown }>(req, 2_000_000);
  if (!corps || !Array.isArray(corps.cognages)) return erreur("Corps attendu : { cognages: [...] }.");
  if (corps.cognages.length > MAX_LOT) return erreur(`Au plus ${MAX_LOT} cognages par envoi.`, 413);
  const r = await enregistrerCognages(ctx.orgId, ctx.user, corps.cognages as EntreeCognage[]);
  return NextResponse.json(r);
}
