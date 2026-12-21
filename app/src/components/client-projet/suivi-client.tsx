import { requireUser } from "@/lib/session";
import { can } from "@/lib/securite/permissions";
import { projetVisible } from "@/lib/securite/acces-projet";
import { getIdentite } from "@/lib/organisation/parametres";
import { lienTelephone } from "@/lib/organisation/identite";
import { telephoneSoumission } from "@/lib/soumission-identite";
import { publicSuiviUrl } from "@/lib/public-link";
import { lireSuiviClient, photosDuProjet } from "@/lib/projects/suivi-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { VueSuivi } from "./vue-suivi";
import { PanneauSuiviClient } from "./suivi-client-panneau";

/**
 * Fiche du projet — « Suivi du client » (lot 7.1) : lien de la page publique de suivi (copier, ouvrir, envoyer au
 * client par DEMANDE D'APPROBATION), case « visible au client » sur chaque photo du projet, et aperçu de ce que le
 * client voit (même rendu que la page publique). Rôles qui écrivent dans les projets ; rien sinon.
 */
export async function SuiviClient({ projectId }: { projectId: string }) {
  const user = await requireUser();
  if (!can(user, "ecrire", "projets") || !(await projetVisible(user, projectId))) return null;
  const [donnees, photos, identite] = await Promise.all([lireSuiviClient(projectId), photosDuProjet(projectId), getIdentite()]);
  if (!donnees) return null;
  const lien = publicSuiviUrl(projectId);
  return (
    <Card data-suivi-client>
      <CardHeader>
        <CardTitle className="text-base">Suivi du client <span className="text-xs font-normal text-muted-foreground">(page publique, lecture seule)</span></CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <PanneauSuiviClient projectId={projectId} lien={lien} photos={photos} />
        <details className="rounded-md border">
          <summary className="cursor-pointer select-none px-4 py-2 text-sm font-medium">Ce que le client voit</summary>
          <div className="border-t bg-muted/30 p-4">
            <VueSuivi
              d={donnees}
              urlPhoto={(id, w) => `/api/files/${encodeURIComponent(id)}?w=${w}`}
              telephone={telephoneSoumission(identite)}
              telLien={lienTelephone(identite.telephoneSoumissions)}
              courriel={identite.courriel}
            />
          </div>
        </details>
      </CardContent>
    </Card>
  );
}
