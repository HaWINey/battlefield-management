import { NextResponse } from "next/server";
import { appelInterneValide } from "@/lib/securite/secret";
import { hacherIp } from "@/lib/visualiseur/config";
import { ErreurVisualiseur, creerRendu } from "@/lib/visualiseur/rendu";
import { appareil, ipVisiteur, repondre, repondreErreur, turnstileValide } from "@/lib/visualiseur/requete";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { orgDuSiteWeb } from "@/lib/organisation/canaux";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Photo + pièce + style → aperçu flouté. Le rendu net n'est jamais dans cette réponse. */
async function _POST(request: Request) {
  if (!appelInterneValide(request, "x-intake-secret")) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const a = appareil(request);
  try {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new ErreurVisualiseur(400, "requete", "Envoi invalide. Rechargez la page et réessayez.");
    }
    const ip = ipVisiteur(request);
    if (!(await turnstileValide(form.get("cf-turnstile-response") as string | null, ip))) {
      throw new ErreurVisualiseur(403, "turnstile", "La vérification anti-robot a échoué. Rechargez la page et réessayez.");
    }
    const photo = form.get("photo");
    if (!(photo instanceof Blob) || photo.size === 0) throw new ErreurVisualiseur(400, "photo", "Choisissez une photo de la pièce.");
    if (photo.size > 10 * 1024 * 1024) throw new ErreurVisualiseur(400, "photo", "La photo dépasse 10 Mo. Choisissez une photo plus légère.");
    let options: unknown;
    try {
      options = JSON.parse(String(form.get("options") ?? "{}"));
    } catch {
      throw new ErreurVisualiseur(400, "options", "Option inconnue. Rechargez la page et réessayez.");
    }
    const r = await creerRendu({
      deviceId: a.id, ipHash: hacherIp(ip), piece: String(form.get("room") ?? ""), style: String(form.get("style") ?? ""),
      options, photo: Buffer.from(await photo.arrayBuffer()),
    });
    return repondre(r, 200, a.nouveau);
  } catch (e) {
    return repondreErreur(e, a.nouveau);
  }
}

export async function POST(a0: Parameters<typeof _POST>[0]) {
  return avecOrganisation(await orgDuSiteWeb(), () => _POST(a0));
}
