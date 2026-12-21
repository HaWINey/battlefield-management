import { NextResponse } from "next/server";
import { prismaOrg } from "@/lib/organisation/db";
import { cleTeleversement } from "@/lib/storage";
import { miniature, servirFichier } from "@/lib/file-serve";
import { lienExpire, verifierPlanche } from "@/lib/materiaux/avis";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";

export const dynamic = "force-dynamic";

/**
 * Rendu IA d'une planche montré sur la page publique /apercu : lien signé de la planche ET document listé dans ses
 * rendus (jamais un autre fichier du dossier). Toujours une version réduite (webp 1600 px) : nom de fichier neutre.
 */
async function _GET(_request: Request, { params }: { params: { id: string; sig: string; docId: string } }) {
  if (!verifierPlanche(params.id, params.sig)) return NextResponse.json({ error: "Lien invalide" }, { status: 403 });
  const { db } = await prismaOrg();
  const p = await db.plancheMateriaux.findUnique({ where: { id: params.id }, select: { renduIds: true, avisEnvoyeAt: true } });
  if (!p || lienExpire(p.avisEnvoyeAt) || !p.renduIds.includes(params.docId)) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  const doc = await db.document.findUnique({ where: { id: params.docId }, select: { id: true, cheminFichier: true, type: true } });
  if (!doc || !doc.type?.startsWith("image/")) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  const thumb = await miniature(cleTeleversement(doc.cheminFichier), doc.id, 1600);
  return servirFichier(thumb, { type: "image/webp", filename: "rendu.webp" });
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("PlancheMateriaux", "id", a1.params.id, () => _GET(a0, a1), () => reponseIndisponible());
}
