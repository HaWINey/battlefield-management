import { getIdentite, ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import sharp from "sharp";
import { prismaDeLigne } from "@/lib/organisation/ligne";
import { cleTeleversement, stockage } from "@/lib/storage";
import { verifier } from "@/lib/infolettre/liens";

export const dynamic = "force-dynamic";

/**
 * Image de l'infolettre en JPEG redimensionné (Outlook ne lit pas le WebP, et une photo
 * de cellulaire de 5 Mo ne doit pas partir à chaque abonné). Lien signé : lib/infolettre/liens.ts.
 */
export async function GET(_req: Request, { params }: { params: { cle: string; sig: string } }) {
  const cle = decodeURIComponent(params.cle);
  if (!verifier(`image:${cle}`, params.sig)) return new Response("Introuvable", { status: 404 });
  let source: Buffer;
  try {
    if (cle.startsWith("doc:")) {
      // Audit 2e organisation (C3) : la photo est lue dans la compagnie du DOCUMENT (ligne trouvée), jamais dans
      // l'organisation implicite (avant : les images d'infolettre d'une autre compagnie étaient cassées).
      const ligne = await prismaDeLigne("Document", "id", cle.slice(4));
      const doc = ligne && (await ligne.db.document.findUnique({ where: { id: cle.slice(4) }, select: { cheminFichier: true } }));
      if (!ligne || !doc) return new Response("Introuvable", { status: 404 });
      source = await stockage(ligne.orgId).get(cleTeleversement(doc.cheminFichier));
    } else if (cle.startsWith("site:")) {
      const chemin = cle.slice(5).replace(/^\/+/, "");
      if (!/^assets\/img\/[\w./-]+$/.test(chemin) || chemin.includes("..")) return new Response("Introuvable", { status: 404 });
      // Images publiques du site de l'opératrice (chemins fixes de lib/infolettre/sources.ts) : identité nommée.
      const site = (await getIdentite(ORG_OPERATEUR_ID)).siteUrl;
      if (!site) return new Response("Introuvable", { status: 404 });
      const r = await fetch(`${site}/${chemin}`, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) return new Response("Introuvable", { status: 404 });
      source = Buffer.from(await r.arrayBuffer());
    } else {
      return new Response("Introuvable", { status: 404 });
    }
    const jpeg = await sharp(source).rotate().resize({ width: 1200, withoutEnlargement: true }).jpeg({ quality: 80, mozjpeg: true }).toBuffer();
    return new Response(new Uint8Array(jpeg), { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=2592000, immutable" } });
  } catch {
    return new Response("Introuvable", { status: 404 });
  }
}
