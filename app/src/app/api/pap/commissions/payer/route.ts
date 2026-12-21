/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.7) — POST /api/pap/commissions/payer (gestion), corps { ids: string[],
 * periode?: { debut, fin } } → { ok: true, payees: n } (commissions DUE ou APPROUVEE → PAYEE, période gardée en note).
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap, erreur, lireJson } from "@/lib/pap/api";
import { marquerCommissionPayee } from "@/lib/pap/commissions";
import { recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(req: Request) {
  const ctx = await contextePap("gestion");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  // Approuver et payer une commission : ADMIN seulement (comme les actions pap.commissions.*), jamais OFFICE.
  if (ctx.user.role !== "ADMIN" && ctx.user.role !== "SUPERADMIN") return NextResponse.json({ error: "Réservé à l'administrateur." }, { status: 403 });
  const e = await lireJson<{ ids?: unknown; periode?: { debut?: string; fin?: string } | null }>(req, 100_000);
  if (!e || !Array.isArray(e.ids) || !e.ids.every((x) => typeof x === "string") || e.ids.length > 500) return erreur("Corps attendu : { ids: string[], periode? }.");
  const periode = e.periode && JOUR.test(e.periode.debut ?? "") && JOUR.test(e.periode.fin ?? "") ? { debut: e.periode.debut!, fin: e.periode.fin! } : null;
  let n = 0;
  for (const id of e.ids as string[]) if (await marquerCommissionPayee(ctx.orgId, id, periode)) n++;
  await recordAudit({ entityType: "USER", entityId: ctx.user.id, action: "UPDATE", user: ctx.user, summary: `Porte-à-porte : ${n} commission(s) marquée(s) payée(s)${periode ? ` (paie du ${periode.debut} au ${periode.fin})` : ""}` });
  return NextResponse.json({ ok: true, payees: n });
}
