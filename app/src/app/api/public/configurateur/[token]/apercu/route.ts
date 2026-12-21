import { NextResponse } from "next/server";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { resoudreToken } from "@/lib/configurateur-3d/serveur/flux";
import { captureDeVersion } from "@/lib/configurateur-3d/serveur/service";
import { vueDepartClient } from "@/lib/configurateur-3d/scene/menu-client";

export const dynamic = "force-dynamic";

/** Image de la vue de départ (client.vueDepart, sinon la première vue) de la version figée (affichée pendant le chargement de la 3D sur la page client). */
async function _GET(_r: Request, { params }: { params: { token: string } }) {
  const r = await resoudreToken(params.token);
  const vue = r ? vueDepartClient(r.scene) : undefined;
  if (!r || !vue) return new NextResponse("Introuvable", { status: 404 });
  const img = await captureDeVersion(r.partage.configurateurId, vue.id, r.partage.versionFigee);
  if (!img) return new NextResponse("Introuvable", { status: 404 });
  return new NextResponse(new Uint8Array(img.octets), { headers: { "content-type": img.type, "cache-control": "private, max-age=600" } });
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("ConfigurateurPartage", "token", a1.params.token, () => _GET(a0, a1), () => reponseIndisponible(true));
}
