import { NextResponse } from "next/server";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { cleTeleversement } from "@/lib/storage/cle";
import { servirFichier } from "@/lib/file-serve";
import { documentsVideo, lienVideoValide } from "@/lib/rencontre/video";

export const dynamic = "force-dynamic";

/** Vidéo de préparation de l'organisation du lead (lien signé ; Range pour Safari iOS). */
async function _GET(request: Request, { params }: { params: { leadId: string; sig: string } }) {
  if (!lienVideoValide(params.leadId, params.sig)) return NextResponse.json({ error: "Lien invalide" }, { status: 403 });
  const { video } = await documentsVideo();
  if (!video) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  return servirFichier(cleTeleversement(video.cheminFichier), { type: video.type ?? "video/mp4", filename: video.nom, rangeHeader: request.headers.get("range") });
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("Lead", "id", a1.params.leadId, () => _GET(a0, a1), () => reponseIndisponible());
}
