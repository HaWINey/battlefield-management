import { NextResponse } from "next/server";
import { exigerPortailApi } from "@/lib/portail/garde";
import { documentAttitre } from "@/lib/portail/lecture";
import { tracerPortail } from "@/lib/portail/trace";
import { cleTeleversement, organisationProprietaire } from "@/lib/storage";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { servirFichier } from "@/lib/file-serve";
import { estHeic, versionAffichable } from "@/lib/images/heic";

export const dynamic = "force-dynamic";

/**
 * Fichier du DOSSIER ATTITRÉ d'un projet attitré.
 *   1. authentification + 2. rôle SOUS_TRAITANT + compte actif : exigerPortailApi() ;
 *   3. rattachement : documentAttitre() ne trouve un document QUE dans le dossier attitré d'un
 *      projet dont l'attribution est active (vues portail.document → dossier → projet → attribution).
 * Tout autre document (autre projet, hors dossier attitré, soumission, facture…) → 404.
 * Sans session d'organisation (compte du portail) : le stockage est lu dans l'organisation de la LIGNE —
 * celle dont l'espace contient le chemin du document trouvé par les vues du portail (étape 7 R7 ; les vues
 * n'exposent pas organizationId et le chemin de lecture n'a pas de connexion au CRM, voir sources.test.ts).
 */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const compte = await exigerPortailApi();
  if (compte instanceof NextResponse) return compte;
  const doc = await documentAttitre(compte.id, params.id);
  if (!doc) return NextResponse.json({ error: "Fichier introuvable." }, { status: 404 });
  await tracerPortail(doc.compte, `fichier ouvert « ${doc.nom} »`, "UPDATE");

  const telecharger = new URL(request.url).searchParams.get("telecharger") === "1";
  return avecOrganisation(organisationProprietaire(cleTeleversement(doc.chemin)), async () => {
    let cle = cleTeleversement(doc.chemin);
    let type = doc.type ?? "application/octet-stream";
    if (!telecharger && estHeic(doc.type, doc.chemin)) {
      try {
        cle = await versionAffichable(doc.chemin);
        type = "image/jpeg";
      } catch {
        /* original servi tel quel */
      }
    }
    return servirFichier(cle, { type, filename: doc.nom, rangeHeader: request.headers.get("range"), download: telecharger });
  });
}
