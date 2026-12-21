/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.7) — POST /api/pap/commissions/approuver (gestion), corps { ids: string[] }
 * → { ok: true, approuvees: n } (seulement les commissions DUE).
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap, erreur, lireJson } from "@/lib/pap/api";
import { approuverCommission } from "@/lib/pap/commissions";
import { recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const ctx = await contextePap("gestion");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  // Approuver et payer une commission : ADMIN seulement (comme les actions pap.commissions.*), jamais OFFICE.
  if (ctx.user.role !== "ADMIN" && ctx.user.role !== "SUPERADMIN") return NextResponse.json({ error: "Réservé à l'administrateur." }, { status: 403 });
  const e = await lireJson<{ ids?: unknown }>(req, 100_000);
  if (!e || !Array.isArray(e.ids) || !e.ids.every((x) => typeof x === "string") || e.ids.length > 500) return erreur("Corps attendu : { ids: string[] }.");
  let n = 0;
  for (const id of e.ids as string[]) if (await approuverCommission(ctx.orgId, id)) n++;
  await recordAudit({ entityType: "USER", entityId: ctx.user.id, action: "UPDATE", user: ctx.user, summary: `Porte-à-porte : ${n} commission(s) approuvée(s)` });
  return NextResponse.json({ ok: true, approuvees: n });
}
