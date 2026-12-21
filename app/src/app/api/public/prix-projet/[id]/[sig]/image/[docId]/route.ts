import { NextResponse } from "next/server";
import { prismaOrg } from "@/lib/organisation/db";
import { cleTeleversement } from "@/lib/storage";
import { miniature, servirFichier } from "@/lib/file-serve";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { lienProjetExpire, verifierReponseProjet } from "@/lib/sous-traitants/prix-projet";

export const dynamic = "force-dynamic";

/**
 * Photo « avant » ou rendu IA montré au sous-traitant sur la page du projet : lien signé de la réponse ET document listé
 * dans la demande (jamais un autre fichier du dossier). Toujours RÉENCODÉE (webp 1600 px par sharp, qui ne garde
 * aucune métadonnée : ni EXIF, ni GPS, ni appareil) et servie sous un nom neutre (« photo.webp »).
 */
async function _GET(_request: Request, { params }: { params: { id: string; sig: string; docId: string } }) {
  if (!verifierReponseProjet(params.id, params.sig)) return NextResponse.json({ error: "Lien invalide" }, { status: 403 });
  const { db } = await prismaOrg();
  const r = await db.reponsePrixProjet.findUnique({ where: { id: params.id }, select: { envoyeAt: true, demande: { select: { photoIds: true, renduIds: true } } } });
  if (!r || !r.envoyeAt || lienProjetExpire(r.envoyeAt) || ![...r.demande.photoIds, ...r.demande.renduIds].includes(params.docId)) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  const doc = await db.document.findUnique({ where: { id: params.docId }, select: { id: true, cheminFichier: true, type: true } });
  if (!doc || !doc.type?.startsWith("image/")) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  const thumb = await miniature(cleTeleversement(doc.cheminFichier), doc.id, 1600);
  return servirFichier(thumb, { type: "image/webp", filename: "photo.webp" });
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("ReponsePrixProjet", "id", a1.params.id, () => _GET(a0, a1), () => reponseIndisponible());
}
