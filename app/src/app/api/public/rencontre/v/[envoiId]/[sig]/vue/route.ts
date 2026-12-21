import { NextResponse } from "next/server";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { journal } from "@/lib/journal";
import { avancerVueEnvoi, enregistrerVueEnvoi, lienEnvoiValide } from "@/lib/videotheque/serveur";

export const dynamic = "force-dynamic";

/**
 * Compteur de lectures d'un envoi de la vidéothèque (page /rencontre/v). Sans `vue` : une nouvelle lecture (renvoie son
 * id) ; avec `vue` + `progression` : avance la progression. Lien signé = accès.
 */
async function _POST(request: Request, { params }: { params: { envoiId: string; sig: string } }) {
  if (!lienEnvoiValide(params.envoiId, params.sig)) return NextResponse.json({ error: "Lien invalide" }, { status: 403 });
  let corps: { vue?: string; progression?: number } = {};
  try {
    corps = await request.json();
  } catch {
    /* corps vide = nouvelle lecture */
  }
  try {
    if (typeof corps.vue === "string" && corps.vue) {
      await avancerVueEnvoi(params.envoiId, corps.vue.slice(0, 40), Number(corps.progression) || 0);
      return NextResponse.json({ ok: true });
    }
    const vue = await enregistrerVueEnvoi(params.envoiId, request.headers.get("user-agent"));
    return NextResponse.json({ ok: true, vue });
  } catch (e) {
    journal.warn("[videotheque] lecture non comptée :", (e as Error).message);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  return dansOrgDeLigne("EnvoiVideo", "id", a1.params.envoiId, () => _POST(a0, a1), () => reponseIndisponible(true));
}
