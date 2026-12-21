import { NextResponse } from "next/server";
import { cleTeleversement } from "@/lib/storage";
import { miniature, normalizeThumbWidth, servirFichier } from "@/lib/file-serve";
import { estHeic, versionAffichable } from "@/lib/images/heic";
import { documentDuPartage, resoudrePartage } from "@/lib/fichiers/partage";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { organisationDisponible, reponseIndisponible } from "@/lib/organisation/statut";

export const dynamic = "force-dynamic";

/**
 * Fichier d'un lien de partage public (sans compte). Le fichier doit appartenir au partage ;
 * lien révoqué / expiré / inconnu → 404 (sans dire pourquoi). `?download=1` seulement si le lien
 * permet le téléchargement (sinon 403) ; `?w=` = miniature. Sans session : le stockage est lu dans
 * l'organisation de la LIGNE (le partage et son document, étape 7 R7).
 */
export async function GET(request: Request, { params }: { params: { jeton: string; docId: string } }) {
  const p = await resoudrePartage(params.jeton);
  if (p && !(await organisationDisponible(p.organizationId))) return reponseIndisponible(); // module 13 R15/R17
  const doc = p ? await documentDuPartage(p, params.docId) : null;
  if (!p || !doc) return NextResponse.json({ error: "Lien invalide ou expiré" }, { status: 404, headers: { "X-Robots-Tag": "noindex" } });
  return avecOrganisation(doc.organizationId, () => servir(request, p, doc));
}

type Partage = NonNullable<Awaited<ReturnType<typeof resoudrePartage>>>;
type Doc = NonNullable<Awaited<ReturnType<typeof documentDuPartage>>>;

async function servir(request: Request, p: Partage, doc: Doc): Promise<NextResponse> {
  const url = new URL(request.url);
  const download = url.searchParams.get("download") === "1";
  if (download && !p.telechargement) return NextResponse.json({ error: "Téléchargement non permis sur ce lien" }, { status: 403 });

  let cle = cleTeleversement(doc.cheminFichier);
  let type = doc.type || "application/octet-stream";
  let filename = doc.nom;
  if (!download && estHeic(doc.type, doc.cheminFichier)) {
    try { cle = await versionAffichable(doc.cheminFichier); type = "image/jpeg"; filename = `${doc.nom.replace(/\.(heic|heif)$/i, "")}.jpg`; } catch { /* original */ }
  }
  const width = normalizeThumbWidth(url.searchParams.get("w"));
  if (width && type.startsWith("image/") && !download) {
    try { return servirFichier(await miniature(cle, doc.id, width), { type: "image/webp", filename }); } catch { /* original */ }
  }
  // Texte affiché tel quel, jamais interprété comme une page (pas de HTML d'un fichier servi sur notre domaine).
  if (!download && (type.includes("html") || type.includes("svg") || type.includes("xml"))) type = "text/plain; charset=utf-8";
  const r = await servirFichier(cle, { type, filename, rangeHeader: request.headers.get("range"), download });
  r.headers.set("X-Robots-Tag", "noindex");
  r.headers.set("X-Content-Type-Options", "nosniff");
  r.headers.set("Cache-Control", "private, no-store");
  return r;
}
