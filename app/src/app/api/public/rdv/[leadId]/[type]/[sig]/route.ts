import { appelezNous } from "@/lib/visualiseur/config";
import { getIdentite } from "@/lib/organisation/parametres";
import { NextResponse } from "next/server";
import { journal } from "@/lib/journal";
import { ErreurRdv, estTypeRdv, lienRdvValide, reserverPublic } from "@/lib/visualiseur/rdv-public";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";

export const dynamic = "force-dynamic";

/** Réservation depuis la page publique /rdv (lien signé : la signature fait office d'accès). */
async function _POST(request: Request, { params }: { params: { leadId: string; type: string; sig: string } }) {
  if (!estTypeRdv(params.type) || !lienRdvValide(params.leadId, params.type, params.sig)) {
    return NextResponse.json({ error: "Lien invalide" }, { status: 403 });
  }
  let corps: { creneau?: string; adresse?: string };
  try {
    corps = await request.json();
  } catch {
    return NextResponse.json({ error: "Envoi invalide" }, { status: 400 });
  }
  try {
    const r = await reserverPublic(params.leadId, params.type, String(corps.creneau ?? ""), String(corps.adresse ?? "").slice(0, 200));
    return NextResponse.json({ ok: true, texte: r.texte });
  } catch (e) {
    if (e instanceof ErreurRdv) return NextResponse.json({ error: e.message }, { status: 409 });
    journal.error("[visualiseur-rdv] réservation :", (e as Error).message);
    const identite = await getIdentite().catch(() => null);
    return NextResponse.json({ error: `Un pépin est survenu. Réessayez${identite ? ` ou ${appelezNous(identite)}` : ""}.` }, { status: 500 });
  }
}

export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  return dansOrgDeLigne("Lead", "id", a1.params.leadId, () => _POST(a0, a1), () => reponseIndisponible());
}
