import { journal } from "@/lib/journal";
import { NextResponse } from "next/server";
import { prismaOrg } from "@/lib/organisation/db";
import { FichierIntrouvable, cleTeleversement, stockage } from "@/lib/storage";
import { currentUser } from "@/lib/session";
import { estBureau } from "@/lib/fichiers/explorateur";
import { apercuOffice, genreOffice, OFFICE_MAX_OCTETS, pageHtml } from "@/lib/fichiers/apercu-office";

export const dynamic = "force-dynamic";

/**
 * Visionneuse de Fichiers : aperçu HTML lecture seule d'un Word / Excel (lib/fichiers/apercu-office.ts).
 * Rien n'est stocké. Accès = celui du navigateur Fichiers : bureau, sinon ses propres fichiers
 * ou ceux d'un dossier qu'on peut voir. CSP stricte : aucun script, aucune ressource externe.
 */
const ENTETES = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "private, no-store",
  "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
  "X-Content-Type-Options": "nosniff",
};

function message(texte: string, status: number) {
  return new Response(pageHtml("Aperçu", `<p class="note" style="text-align:center;margin-top:40px">${texte}</p>`), { status, headers: ENTETES });
}

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });

  const doc = await (await prismaOrg()).db.document.findUnique({
    where: { id: params.id },
    select: { nom: true, type: true, cheminFichier: true, uploadedById: true, folderId: true },
  });
  if (!doc) return message("Fichier introuvable.", 404);

  if (!estBureau(user) && doc.uploadedById !== user.id) {
    const { peutVoirDossier } = await import("@/app/(app)/documents/actions");
    if (!doc.folderId || !(await peutVoirDossier(user, doc.folderId))) return message("Fichier inaccessible.", 403);
  }

  const genre = genreOffice(doc.type, doc.nom);
  if (!genre) return message("Pas d'aperçu pour ce type de fichier.", 415);

  const cle = cleTeleversement(doc.cheminFichier);
  try {
    const infos = await stockage().stat(cle);
    if (!infos) throw new FichierIntrouvable(cle);
    if (infos.taille > OFFICE_MAX_OCTETS) return message("Fichier trop gros pour l'aperçu (plus de 25 Mo) — téléchargez-le.", 413);
    return new Response(await apercuOffice(await stockage().get(cle), genre, doc.nom), { headers: ENTETES });
  } catch (e) {
    journal.error("[apercu-office]", params.id, (e as Error).message);
    return message("Aperçu impossible : le fichier est peut-être abîmé ou dans un ancien format (.doc). Téléchargez-le pour l'ouvrir.", 422);
  }
}
