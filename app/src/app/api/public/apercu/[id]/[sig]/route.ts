import { NextResponse } from "next/server";
import { journal } from "@/lib/journal";
import { ErreurAvis, repondreAvis, verifierPlanche } from "@/lib/materiaux/avis";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";

export const dynamic = "force-dynamic";

/** Réponse du client depuis la page /apercu (lien signé : la signature fait office d'accès). */
async function _POST(request: Request, { params }: { params: { id: string; sig: string } }) {
  if (!verifierPlanche(params.id, params.sig)) return NextResponse.json({ error: "Lien invalide" }, { status: 403 });
  let corps: { choix?: unknown; commentaire?: unknown };
  try {
    corps = await request.json();
  } catch {
    return NextResponse.json({ error: "Envoi invalide" }, { status: 400 });
  }
  try {
    await repondreAvis(params.id, String(corps.choix ?? ""), String(corps.commentaire ?? ""));
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ErreurAvis) return NextResponse.json({ error: e.message }, { status: 409 });
    journal.error("[planche-avis] réponse :", (e as Error).message);
    return NextResponse.json({ error: "Un pépin est survenu. Réessayez ou répondez simplement à notre courriel." }, { status: 500 });
  }
}

export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  return dansOrgDeLigne("PlancheMateriaux", "id", a1.params.id, () => _POST(a0, a1), () => reponseIndisponible());
}
