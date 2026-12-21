/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.11) — POST /api/pap/porte/[id]/voir-role → { url, direct, adresseACopier }.
 * Lien vers la fiche OFFICIELLE de la ville (une adresse à la fois). Le CRM ne lit ni ne garde rien de cette page ;
 * chaque clic est noté au journal d'accès. Vendeur : seulement dans ses territoires.
 */
import { NextResponse } from "next/server";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap, erreur } from "@/lib/pap/api";
import { vendeurVoit, voirAuRole } from "@/lib/pap/portes";
import { journaliserAccesPap } from "@/lib/pap/journal-acces";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const ctx = await contextePap("terrain");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  const id = decodeURIComponent(params.id ?? "");
  const r = await voirAuRole(ctx.orgId, id);
  if (!r || (!ctx.gestion && !(await vendeurVoit(ctx.orgId, ctx.user.id, r.lat, r.lng)))) return erreur("Porte introuvable.", 404);
  if (!r.lien) return erreur("Aucun lien de rôle en ligne pour cette ville.", 404);
  await journaliserAccesPap(ctx.user, "voir_role", r.porte?.id ?? id, r.lien.adresseACopier);
  return NextResponse.json(r.lien);
}
