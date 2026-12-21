import { requireUser, canEditFinance } from "@/lib/session";
import { projetVisible } from "@/lib/securite/acces-projet";
import { planVersements } from "@/lib/projects/versements";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TableauVersements } from "./versements-tableau";

/**
 * Fiche du projet, onglet Argent — « Échéancier de facturation » (lot 8.1, L6-07) : les modalités de paiement des
 * soumissions acceptées (20 / 80, 30 / 30 / 40…), les avenants, la retenue de garantie et, pour chaque ligne, la facture à
 * préparer EN BROUILLON (rien n'est comptabilisé ni envoyé : la comptabilité reste le geste de l'admin), avec facturé /
 * encaissé / reste. Rôles des finances seulement.
 */
export async function Versements({ projectId }: { projectId: string }) {
  const user = await requireUser();
  if (!canEditFinance(user.role) || !(await projetVisible(user, projectId))) return null;
  const plan = await planVersements(projectId);
  return (
    <Card data-versements>
      <CardHeader>
        <CardTitle className="text-base">Échéancier de facturation {plan && <span className="text-xs font-normal text-muted-foreground">({plan.soumissions.length > 1 ? `soumissions ${plan.soumissions.map((x) => `${x.numero} · ${x.pourcentages.join(" / ")}`).join(" ; ")}` : `soumission ${plan.numero} · ${plan.pourcentages.join(" / ")}`})</span>}</CardTitle>
      </CardHeader>
      <CardContent>
        {!plan ? (
          <p className="text-sm text-muted-foreground">Aucune soumission acceptée sur ce projet : rien à facturer par versements.</p>
        ) : (
          <TableauVersements projectId={projectId} plan={plan} />
        )}
      </CardContent>
    </Card>
  );
}
