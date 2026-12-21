import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { Readable } from "node:stream";
import { prisma } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { refusFonction } from "@/lib/acces/garde";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { stockage } from "@/lib/storage";
import { utilisateurDepot } from "@/lib/historique/api";
import { apercuOffice, genreOffice, OFFICE_MAX_OCTETS, pageHtml } from "@/lib/fichiers/apercu-office";

export const dynamic = "force-dynamic";

/** Types affichés tels quels dans le navigateur (aperçu de la révision) ; tout le reste est téléchargé. */
const EN_LIGNE = new Set(["application/pdf", "image/jpeg", "image/png"]);
const CSP_APERCU = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox";

/**
 * Original d'un document d'historique (révision, lot H3) : PDF et images en ligne, Word / Excel en aperçu HTML
 * (`?apercu=1`, sans script), sinon en téléchargement (`?download=1`). Lecture : permise aussi en lecture seule (GET).
 * Organisation de la session seulement : l'identifiant d'un document d'une autre organisation donne 404.
 */
export async function GET(req: Request, { params }: { params: { id: string } }) {
  if (!(await auth())?.user) return NextResponse.json({ ok: false, error: "Non autorisé" }, { status: 401 });
  const refus = await refusFonction("import_historique", req);
  if (refus) return refus;
  const user = await utilisateurDepot();
  if (!user) return NextResponse.json({ ok: false, error: "Non autorisé" }, { status: 401 });
  const orgId = await getOrgId();
  const doc = await prismaPourOrg(prisma, orgId).documentHistorique.findUnique({ where: { id: params.id, organizationId: orgId }, select: { nom: true, mime: true, cleStockage: true, taille: true } });
  if (!doc || !doc.cleStockage) return NextResponse.json({ ok: false, error: "Original introuvable." }, { status: 404 });
  const url = new URL(req.url);
  const nomAscii = doc.nom.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const nomUtf8 = encodeURIComponent(doc.nom);
  try {
    if (url.searchParams.get("apercu") === "1") {
      const genre = genreOffice(doc.mime, doc.nom);
      const entetes = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store", "Content-Security-Policy": CSP_APERCU, "X-Content-Type-Options": "nosniff" };
      if (!genre) return new Response(pageHtml("Aperçu", "<p class=\"note\">Pas d'aperçu pour ce type de fichier.</p>"), { status: 415, headers: entetes });
      if (doc.taille > OFFICE_MAX_OCTETS) return new Response(pageHtml("Aperçu", "<p class=\"note\">Fichier trop gros pour l'aperçu : téléchargez-le.</p>"), { status: 413, headers: entetes });
      return new Response(await apercuOffice(await stockage(orgId).get(doc.cleStockage), genre, doc.nom), { headers: entetes });
    }
    const enLigne = EN_LIGNE.has(doc.mime ?? "") && url.searchParams.get("download") !== "1";
    const flux = await stockage(orgId).getStream(doc.cleStockage);
    return new Response(Readable.toWeb(flux) as ReadableStream, {
      headers: {
        "Content-Type": enLigne ? doc.mime! : "application/octet-stream",
        "Content-Disposition": `${enLigne ? "inline" : "attachment"}; filename="${nomAscii}"; filename*=UTF-8''${nomUtf8}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    journal.warn(`[historique] original ${params.id} illisible`, (e as Error).message);
    return NextResponse.json({ ok: false, error: "Original illisible au stockage." }, { status: 404 });
  }
}
