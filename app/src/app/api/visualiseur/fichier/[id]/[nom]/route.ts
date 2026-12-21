import { NextResponse } from "next/server";
import { prismaOrg } from "@/lib/organisation/db";
import { appelInterneValide } from "@/lib/securite/secret";
import { urlFichierValide, type NomFichier } from "@/lib/visualiseur/config";
import { lireFichier } from "@/lib/visualiseur/image";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";

export const dynamic = "force-dynamic";

/** Fichier privé d'un rendu, sur présentation d'une URL signée non expirée. Le rendu net exige en plus le déblocage. */
async function _GET(request: Request, { params }: { params: { id: string; nom: string } }) {
  if (!appelInterneValide(request, "x-intake-secret")) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const nom = params.nom.replace(/\.jpg$/, "");
  const url = new URL(request.url);
  if (!["avant", "apres", "apercu"].includes(nom) || !urlFichierValide(params.id, nom, url.searchParams.get("e"), url.searchParams.get("s"))) {
    return NextResponse.json({ error: "Lien invalide ou expiré" }, { status: 403 });
  }
  const rendu = await (await prismaOrg()).db.visualiseurRendu.findUnique({ where: { id: params.id }, select: { status: true, unlockedAt: true, purgedAt: true } });
  if (!rendu || rendu.status !== "done" || rendu.purgedAt) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  if (nom === "apres" && !rendu.unlockedAt) return NextResponse.json({ error: "Rendu non débloqué" }, { status: 403 });
  try {
    const contenu = await lireFichier(params.id, nom as NomFichier);
    return new NextResponse(new Uint8Array(contenu), {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex",
        ...(url.searchParams.get("dl") === "1" ? { "Content-Disposition": 'attachment; filename="rendu-exemple-construction.jpg"' } : {}),
      },
    });
  } catch {
    return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  }
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("VisualiseurRendu", "id", a1.params.id, () => _GET(a0, a1), () => reponseIndisponible());
}
