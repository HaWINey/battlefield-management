import { NextResponse } from "next/server";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { verifyProjectToken } from "@/lib/public-link";
import { refuserAvenant } from "@/lib/projects/avenant-client";
import { texterAdmin, lienCrm } from "@/lib/notify-admin";
import { ignorerErreur } from "@/lib/journal";

export const dynamic = "force-dynamic";

const non = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/** Refus d'un avenant par le client (page de suivi du projet) : jeton HMAC du PROJET, avenant de CE projet au statut ENVOYE. */
async function _POST(request: Request, { params }: { params: { id: string; sig: string; avId: string } }) {
  let body: { note?: string };
  try {
    body = await request.json();
  } catch {
    return non("Requête invalide", 400);
  }
  const r = await refuserAvenant(params.id, params.avId, (body.note ?? "").toString());
  if (!r.ok) return non(r.error, r.code);
  void texterAdmin(`Avenant ${r.numero} REFUSÉ par le client (${r.nomProjet.slice(0, 60)}). ${lienCrm(`/projets/${params.id}`)}`, { cle: `avenant-refuse:${params.avId}` }).catch(ignorerErreur("avenant-refuse:texto"));
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  if (!verifyProjectToken(a1.params.id, a1.params.sig)) return non("Lien invalide", 403);
  return dansOrgDeLigne("Project", "id", a1.params.id, () => _POST(a0, a1), () => reponseIndisponible());
}
