/**
 * Lot 6 — composants SERVEUR pour la fiche du projet : déficiences (avec ajout rapide) et avenants (avec le bouton
 * « Imprévu »). Ils lisent eux-mêmes leurs données (lib/projects/terrain.ts) ; montants : rôles des finances seulement.
 */
import { requireUser, canEditFinance, isOfficeOrAbove } from "@/lib/session";
import { can } from "@/lib/securite/permissions";
import { projetVisible } from "@/lib/securite/acces-projet";
import { getUsersForSelect } from "@/lib/queries";
import { listerAvenants, listerDeficiences } from "@/lib/projects/terrain";
import { Deficiences } from "./deficiences";
import { Avenants } from "./avenants";
import { Imprevu } from "./imprevu";

export async function DeficiencesProjet({ projectId, grand = false }: { projectId: string; grand?: boolean }) {
  const user = await requireUser();
  if (!can(user, "lire", "projets") || !(await projetVisible(user, projectId))) return null;
  const [items, equipe] = await Promise.all([listerDeficiences(projectId), getUsersForSelect()]);
  return (
    <Deficiences
      projectId={projectId}
      items={items.map((d) => ({ id: d.id, description: d.description, statut: d.statut, note: d.note, photoDocumentId: d.photoDocumentId, assigne: d.assigne, faitPar: d.faitPar, creeParId: d.creeParId }))}
      userId={user.id}
      peutSupprimer={isOfficeOrAbove(user.role)}
      equipe={equipe.map((u) => ({ id: u.id, name: u.label }))}
      grand={grand}
    />
  );
}

export async function AvenantsProjet({ projectId }: { projectId: string }) {
  const user = await requireUser();
  if (!can(user, "lire", "projets") || !(await projetVisible(user, projectId))) return null;
  const finance = canEditFinance(user.role);
  const avenants = await listerAvenants(projectId, { avecMontant: finance });
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">Avenants (imprévus)</p>
        <Imprevu projectId={projectId} peutChiffrer={finance} />
      </div>
      <Avenants avenants={avenants} peutChiffrer={finance} peutRepousser={isOfficeOrAbove(user.role)} />
    </div>
  );
}
