import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prismaOrg } from "@/lib/organisation/db";
import type { Role } from "@prisma/client";
import { documentVisible } from "@/lib/securite/acces-projet";
import { cleTeleversement } from "@/lib/storage";
import { miniature, normalizeThumbWidth, servirFichier } from "@/lib/file-serve";
import { estHeic, versionAffichable } from "@/lib/images/heic";

export const dynamic = "force-dynamic";

/**
 * Sert un document : streaming + Range (vidéos qui « seek »), et miniatures
 * d'images via `?w=480` (webp caché). `?download=1` force le téléchargement.
 * Photo HEIC (iPhone, illisible par les navigateurs) : affichage et miniatures depuis sa version
 * JPEG générée à côté (lib/images/heic.ts) ; le téléchargement donne toujours l'ORIGINAL.
 */
export async function GET(
  request: Request,
  { params }: { params: { id: string } },
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  const doc = await (await prismaOrg()).db.document.findUnique({ where: { id: params.id } });
  if (!doc) {
    return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  }
  // Chargé de projet : seulement les documents de ses projets (et les pièces jointes de ses canaux de chat).
  if (!(await documentVisible({ id: session.user.id, role: session.user.role as Role }, doc))) {
    return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  }

  const url = new URL(request.url);
  const download = url.searchParams.get("download") === "1";
  let cle = cleTeleversement(doc.cheminFichier);
  let type = doc.type || "application/octet-stream";
  let filename = doc.nom;
  if (!download && estHeic(doc.type, doc.cheminFichier)) {
    try {
      cle = await versionAffichable(doc.cheminFichier);
      type = "image/jpeg";
      filename = `${doc.nom.replace(/\.(heic|heif)$/i, "")}.jpg`;
    } catch {
      // conversion impossible → comportement d'avant (l'original)
    }
  }

  // Miniature demandée pour une image → webp redimensionné, caché (.thumbs/).
  const width = normalizeThumbWidth(url.searchParams.get("w"));
  if (width && type.startsWith("image/") && !download) {
    try {
      const thumb = await miniature(cle, doc.id, width);
      return servirFichier(thumb, { type: "image/webp", filename });
    } catch {
      // image illisible par sharp → retomber sur l'original
    }
  }

  return servirFichier(cle, {
    type,
    filename,
    rangeHeader: request.headers.get("range"),
    download,
  });
}
