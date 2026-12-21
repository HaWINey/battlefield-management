/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.5) — GET /api/pap/stats?debut=AAAA-MM-JJ&fin=AAAA-MM-JJ&groupe=
 * total|vendeur|territoire|jour|heure&vendeurId=&territoireId= (gestion) → { periode, groupe, lignes: Kpi[], total }.
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap, erreur } from "@/lib/pap/api";
import { GROUPEMENTS, statsPap, type Groupement } from "@/lib/pap/stats";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await contextePap("gestion");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  const q = new URL(req.url).searchParams;
  const aujourdhui = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
  const groupe = (q.get("groupe") ?? "total") as Groupement;
  if (!GROUPEMENTS.includes(groupe)) return erreur("Groupement invalide.");
  const r = await statsPap(ctx.orgId, { debut: q.get("debut") ?? aujourdhui, fin: q.get("fin") ?? aujourdhui, groupe, vendeurId: q.get("vendeurId"), territoireId: q.get("territoireId") });
  if (!r) return erreur("Période invalide (debut et fin en AAAA-MM-JJ).");
  return NextResponse.json(r);
}
