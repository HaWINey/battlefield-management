import { NextResponse } from "next/server";
import { cleTeleversement, stockage } from "@/lib/storage";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { verifyProjectToken } from "@/lib/public-link";
import { photoAvisPublique } from "@/lib/projects/avis";

export const dynamic = "force-dynamic";

const introuvable = () => NextResponse.json({ error: "Introuvable" }, { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * Photo avant / après de la page publique d'avis (/suivi/<projet>/<jeton>/avis) : jeton du PROJET, image de CE projet
 * choisie pour l'avis (lib/projects/avis.ts → photoAvisPublique). Servie en JPEG (accepté partout pour un avis Google),
 * redimensionnée et réencodée SANS EXIF ni GPS, au nom neutre ; `?dl=1` = téléchargement. Jamais l'original.
 * Toute cause de refus = le même 404.
 */
async function _GET(request: Request, { params }: { params: { id: string; sig: string; docId: string } }) {
  const doc = await photoAvisPublique(params.id, params.sig, params.docId);
  if (!doc) return introuvable();
  const url = new URL(request.url);
  const largeur = url.searchParams.get("w") === "480" ? 480 : 2000;
  const source = await stockage().versFichierLocal(cleTeleversement(doc.cheminFichier));
  let jpeg: Buffer;
  try {
    const sharp = (await import("sharp")).default;
    jpeg = await sharp(source.chemin).rotate().resize({ width: largeur, withoutEnlargement: true }).jpeg({ quality: 86 }).toBuffer();
  } catch {
    return introuvable();
  } finally {
    await source.nettoyer();
  }
  const nom = `${doc.photoAvis === "AVANT" ? "avant" : "apres"}-${doc.id.slice(-5)}.jpg`;
  return new NextResponse(new Uint8Array(jpeg), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(jpeg.length),
      "Content-Disposition": `${url.searchParams.get("dl") === "1" ? "attachment" : "inline"}; filename="${nom}"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  if (!verifyProjectToken(a1.params.id, a1.params.sig)) return introuvable();
  return dansOrgDeLigne("Project", "id", a1.params.id, () => _GET(a0, a1), () => reponseIndisponible());
}
