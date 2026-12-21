import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Box, Wrench } from "lucide-react";
import { projetsAvecConception } from "@/lib/configurateur-3d/serveur/conception-projet";
import { canEditFinance, requireUser } from "@/lib/session";
import { can, filtreProjetsVisibles } from "@/lib/securite/permissions";
import { prismaOrg } from "@/lib/organisation/db";
import { contexteRapport, listerAvenants } from "@/lib/projects/terrain";
import { trierAvenantsTerrain } from "@/lib/projects/avenant-terrain";
import { jourQuebec } from "@/lib/projects/calendrier";
import { RapportJour } from "@/components/terrain/rapport-jour";
import { Imprevu } from "@/components/terrain/imprevu";
import { AvenantsTerrain } from "@/components/terrain/avenants-terrain";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rapport de fin de journée" };

const dateLongue = (j: string) => new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/**
 * Lot 6 — rapport de fin de journée d'un chantier (téléphone d'abord), sans bandeau de page. Projet visible seulement
 * (chargé de projet : ses projets). Rouvrir la page le même jour = modifier son rapport. Aucun prix (L6-06 : montant
 * des avenants aux rôles des finances seulement, qui les chiffrent et les font signer sur place).
 */
export default async function PageRapport({ params }: { params: { projectId: string } }) {
  const user = await requireUser();
  if (!can(user, "lire", "projets")) notFound();
  const { db } = await prismaOrg();
  const projet = await db.project.findFirst({ where: { id: params.projectId, ...filtreProjetsVisibles(user) }, select: { id: true, name: true, address: true, city: true } });
  if (!projet) notFound();
  const jour = jourQuebec(new Date());
  const finance = canEditFinance(user.role);
  const [ctx, aFaire, avec3d, avenants] = await Promise.all([contexteRapport(projet.id, user.id, jour), db.punchListItem.count({ where: { projectId: projet.id, statut: "A_FAIRE" } }), projetsAvecConception([projet.id]).catch(() => new Set<string>()), listerAvenants(projet.id, { avecMontant: finance })]);
  // L6-06 : avenants du chantier (montant : finances seulement ; le terrain voit l'état, « signé : travaux permis »).
  const vuesAvenants = trierAvenantsTerrain(avenants.map((a) => ({ id: a.id, numero: a.numero, description: a.description, impactJours: a.impactJours, statut: a.statut, montant: a.montant, envoyeLe: a.envoyeLe ? a.envoyeLe.toISOString() : null })));
  return (
    <div className="mx-auto w-full max-w-xl space-y-5 pb-24">
      <div className="flex items-center gap-2">
        <Link href="/m/jour" className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full hover:bg-muted" aria-label="Retour à ma journée">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold leading-tight">{projet.name}</h1>
          <p className="truncate text-xs text-muted-foreground">Rapport du {dateLongue(jour)}{ctx.rapport ? " (déjà envoyé : tu le modifies)" : ""}</p>
        </div>
      </div>
      <RapportJour projectId={projet.id} jour={jour} initial={ctx.rapport} heuresPointees={ctx.heuresPointees} />
      <AvenantsTerrain avenants={vuesAvenants} />
      <div className="grid gap-3 border-t pt-5">
        <Imprevu projectId={projet.id} peutChiffrer={finance} grand />
        {avec3d.has(projet.id) && (
          <Link href={`/m/conception/${projet.id}`} className="flex min-h-14 items-center justify-center gap-2 rounded-md border text-base font-medium hover:bg-muted" data-bouton-conception>
            <Box className="h-5 w-5" /> Conception 3D (plan, mesures, caissons)
          </Link>
        )}
        <Link href={`/m/deficiences/${projet.id}`} className="flex min-h-14 items-center justify-center gap-2 rounded-md border text-base font-medium hover:bg-muted">
          <Wrench className="h-5 w-5" /> Retouches avant la remise{aFaire ? ` (${aFaire} à faire)` : ""}
        </Link>
      </div>
    </div>
  );
}
