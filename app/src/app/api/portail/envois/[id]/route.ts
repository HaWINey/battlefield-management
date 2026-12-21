import { NextResponse } from "next/server";
import { exigerPortailApi } from "@/lib/portail/garde";
import { monEnvoi } from "@/lib/portail/lecture";
import { tracerPortail } from "@/lib/portail/trace";
import { cleTeleversement, organisationProprietaire } from "@/lib/storage";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { miniature, servirFichier } from "@/lib/file-serve";

export const dynamic = "force-dynamic";

/** Jamais gardée par le navigateur : après un retrait d'accès, plus rien ne s'affiche. */
function sansCache(r: NextResponse): NextResponse {
  r.headers.set("Cache-Control", "private, no-store");
  return r;
}

/**
 * UNE photo que le sous-traitant a LUI-MÊME envoyée (vignette ou grande taille).
 *   1. authentification + 2. rôle SOUS_TRAITANT + compte actif : exigerPortailApi() ;
 *   3. monEnvoi() ne trouve la photo QUE si elle a été envoyée par CE compte, sur CE projet, et que
 *      l'attribution du projet est active (vue portail.envoi → projet → attribution).
 * La photo d'un autre sous-traitant, d'un collègue, une photo interne de Exemple, ou toute photo après
 * un retrait d'accès → 404. La photo reste rangée côté Exemple (dossier « à valider ») : rien ne bouge.
 * ?vignette=1 : miniature (affichée dans la page du chantier, déjà journalisée « chantier consulté ») ;
 * sinon la photo en grand, journalisée « photo revue ».
 * Sans session d'organisation (compte du portail) : le stockage est lu dans l'organisation de la LIGNE —
 * celle dont l'espace contient le chemin du document trouvé par les vues du portail (étape 7 R7 ; les vues
 * n'exposent pas organizationId et le chemin de lecture n'a pas de connexion au CRM, voir sources.test.ts).
 */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const compte = await exigerPortailApi();
  if (compte instanceof NextResponse) return compte;
  const photo = await monEnvoi(compte.id, params.id);
  if (!photo) return NextResponse.json({ error: "Photo introuvable." }, { status: 404 });
  const cle = cleTeleversement(photo.chemin);
  return avecOrganisation(organisationProprietaire(cle), async () => {
    if (new URL(request.url).searchParams.get("vignette") === "1") {
      try {
        return sansCache(await servirFichier(await miniature(cle, params.id, 480), { type: "image/webp", filename: photo.nom }));
      } catch {
        return NextResponse.json({ error: "Photo illisible." }, { status: 404 });
      }
    }
    await tracerPortail(photo.compte, `photo revue « ${photo.nom} »`, "UPDATE");
    return sansCache(await servirFichier(cle, { type: photo.type ?? "image/jpeg", filename: photo.nom, rangeHeader: request.headers.get("range") }));
  });
}
