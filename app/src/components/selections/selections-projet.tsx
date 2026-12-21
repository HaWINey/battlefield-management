/**
 * Lot 8 (L8-02, côté bureau) — section « Sélections » de la fiche projet (composant SERVEUR : lit ses données).
 * Tout rôle qui lit le projet voit titres, dates et statuts ; montants (allocation, coût réel, écart) : finances seulement.
 * Écrire : rôles « projets » en écriture (bureau, chargé de projet sur ses projets). Rien n'est montré au client.
 */
import { requireUser, canEditFinance } from "@/lib/session";
import { can } from "@/lib/securite/permissions";
import { projetVisible } from "@/lib/securite/acces-projet";
import { choixFeuilleSelections, listerSelections } from "@/lib/projects/selections-donnees";
import { FeuilleSelections } from "./feuille-selections";

export async function SelectionsProjet({ projectId }: { projectId: string }) {
  const user = await requireUser();
  if (!can(user, "lire", "projets") || !(await projetVisible(user, projectId))) return null;
  const finance = canEditFinance(user.role);
  const peutModifier = can(user, "ecrire", "projets");
  const [{ selections, resume }, choix] = await Promise.all([
    listerSelections(projectId, { finance }),
    peutModifier ? choixFeuilleSelections(projectId) : Promise.resolve({ taches: [], articles: [] }),
  ]);
  return <FeuilleSelections projectId={projectId} selections={selections} resume={resume} taches={choix.taches} articles={choix.articles} finance={finance} peutModifier={peutModifier} />;
}
