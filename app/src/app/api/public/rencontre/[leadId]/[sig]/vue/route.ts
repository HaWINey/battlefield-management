import { NextResponse } from "next/server";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { journal } from "@/lib/journal";
import { avancerVue, enregistrerVue, lienVideoValide } from "@/lib/rencontre/video";

export const dynamic = "force-dynamic";

/**
 * Compteur de lectures de la vidéo (page /rencontre). Sans `vue` : une nouvelle lecture (renvoie son id) ;
 * avec `vue` + `progression` : avance la progression de cette lecture. Lien signé = accès.
 */
async function _POST(request: Request, { params }: { params: { leadId: string; sig: string } }) {
  if (!lienVideoValide(params.leadId, params.sig)) return NextResponse.json({ error: "Lien invalide" }, { status: 403 });
  let corps: { vue?: string; progression?: number } = {};
  try {
    corps = await request.json();
  } catch {
    /* corps vide = nouvelle lecture */
  }
  try {
    if (typeof corps.vue === "string" && corps.vue) {
      await avancerVue(params.leadId, corps.vue.slice(0, 40), Number(corps.progression) || 0);
      return NextResponse.json({ ok: true });
    }
    const vue = await enregistrerVue(params.leadId, request.headers.get("user-agent"));
    return NextResponse.json({ ok: true, vue });
  } catch (e) {
    journal.warn("[rencontre] lecture non comptée :", (e as Error).message);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  return dansOrgDeLigne("Lead", "id", a1.params.leadId, () => _POST(a0, a1), () => reponseIndisponible(true));
}
