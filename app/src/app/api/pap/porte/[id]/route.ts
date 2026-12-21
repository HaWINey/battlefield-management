/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.2, T2.9, T2.12) — GET /api/pap/porte/[id ou ref:<idRqa>] → FichePorte
 * (lib/pap/portes.ts). Vendeur : 404 hors de ses territoires. Consultation d'une fiche avec lead = journal d'accès.
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap, erreur } from "@/lib/pap/api";
import { fichePorte } from "@/lib/pap/portes";
import { journaliserAccesPap } from "@/lib/pap/journal-acces";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: { id: string } }) {
  const ctx = await contextePap("terrain");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  const id = decodeURIComponent(params.id ?? "");
  if (!/^(ref:)?[A-Za-z0-9_-]{1,80}$/.test(id)) return erreur("Identifiant invalide.");
  const f = await fichePorte(ctx.orgId, { userId: ctx.user.id, vendeur: !ctx.gestion }, id);
  if (!f) return erreur("Porte introuvable.", 404);
  if (f.lead) await journaliserAccesPap(ctx.user, "fiche_lead", f.lead.id, `porte ${f.porte.id ?? id}`);
  return NextResponse.json(f);
}
