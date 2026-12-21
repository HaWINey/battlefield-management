import { NextResponse } from "next/server";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { prismaOrg } from "@/lib/organisation/db";
import { cleTeleversement } from "@/lib/storage/cle";
import { servirFichier } from "@/lib/file-serve";
import { documentDuType, lienEnvoiValide } from "@/lib/videotheque/serveur";

export const dynamic = "force-dynamic";

/** Image d'aperçu d'un envoi de la vidéothèque (page publique et courriel). */
async function _GET(_request: Request, { params }: { params: { envoiId: string; sig: string } }) {
  if (!lienEnvoiValide(params.envoiId, params.sig)) return NextResponse.json({ error: "Lien invalide" }, { status: 403 });
  const envoi = await (await prismaOrg()).db.envoiVideo.findUnique({ where: { id: params.envoiId }, select: { posterId: true } });
  const poster = envoi?.posterId ? await documentDuType(envoi.posterId, "image/") : null;
  if (!poster) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  return servirFichier(cleTeleversement(poster.cheminFichier), { type: poster.type ?? "image/jpeg", filename: poster.nom });
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("EnvoiVideo", "id", a1.params.envoiId, () => _GET(a0, a1), () => reponseIndisponible());
}
