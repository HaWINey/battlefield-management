/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.7) — GET /api/pap/commissions/rapport?debut=AAAA-MM-JJ&fin=AAAA-MM-JJ
 * [&format=json] (gestion) → CSV du rapport de paie (heures du pointage + commissions dues), ou { lignes } en JSON.
 * Export = journal d'accès.
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap, erreur } from "@/lib/pap/api";
import { csvPaie, rapportPaie } from "@/lib/pap/commissions";
import { bornes } from "@/lib/pap/stats";
import { journaliserAccesPap } from "@/lib/pap/journal-acces";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await contextePap("gestion");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  const q = new URL(req.url).searchParams;
  const periode = { debut: q.get("debut") ?? "", fin: q.get("fin") ?? "" };
  const b = bornes(periode);
  if (!b) return erreur("Période invalide (debut et fin en AAAA-MM-JJ).");
  const lignes = await rapportPaie(ctx.orgId, b.de, new Date(b.a.getTime() - 1));
  await journaliserAccesPap(ctx.user, "export", ctx.orgId, `rapport de paie du ${periode.debut} au ${periode.fin}`);
  if (q.get("format") === "json") return NextResponse.json({ periode, lignes });
  return new Response(csvPaie(lignes, periode), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="paie-porte-a-porte-${periode.debut}-${periode.fin}.csv"`, "cache-control": "no-store" },
  });
}
