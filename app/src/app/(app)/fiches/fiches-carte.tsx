import Link from "next/link";
import { Ruler } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import { NouvelleFiche } from "./nouvelle-fiche";
import { DossierBouton } from "./dossier-bouton";
import { BoutonCroquis } from "./bouton-croquis";
import { NouveauPlanMaison } from "./maison/nouveau-plan";
import { PlansMaison } from "./maison/plans-maison";
import { libelleTypePiece } from "@/lib/fiches/types";
import { ChoixProjetDossier } from "@/components/fiche/choix-projet-dossier";


/**
 * Fiches de mesures d'un projet, d'un lead ou d'un client (composant serveur).
 * Côté client : ses fiches + celles de ses leads (rattachées à la conversion).
 * Côté projet : les fiches créées depuis le projet (croquis de mesures).
 */
export async function FichesCarte({ leadId, clientId, projectId, projets }: { leadId?: string; clientId?: string; projectId?: string; /** Client à plusieurs dossiers (lot 5b) : sélecteur du projet de chaque fiche. */ projets?: { id: string; nom: string }[] }) {
  const fiches = await (await prismaOrg()).db.fichePiece.findMany({
    where: projectId ? { projectId } : leadId ? { leadId } : { clientId },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true, nom: true, type: true, updatedAt: true, projectId: true,
      murs: { select: { longueurMm: true } },
      _count: { select: { elements: true } },
    },
  });
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
        <CardTitle className="flex items-center gap-2 text-base"><Ruler className="h-4 w-4 text-primary" /> Fiches de mesures</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          {/* Dossier de plans : mêmes fiches que cette carte (page lead OU page client). */}
          {!projectId && (leadId || clientId) && <DossierBouton cible={leadId ? { leadId } : { clientId: clientId! }} nbFiches={fiches.length} />}
          {!projectId && <NouvelleFiche leadId={leadId} clientId={leadId ? undefined : clientId} />}
          <BoutonCroquis projectId={projectId} leadId={projectId ? undefined : leadId} clientId={projectId || leadId ? undefined : clientId} />
          <NouveauPlanMaison projectId={projectId} leadId={projectId ? undefined : leadId} clientId={projectId || leadId ? undefined : clientId} />
        </div>
      </CardHeader>
      <CardContent>
        {fiches.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune fiche. Relevez les murs, ouvertures et appareils d&apos;une pièce — au téléphone : « Croquis de mesures ».</p>
        ) : (
          <ul className="divide-y">
            {fiches.map((f) => {
              const mesures = f.murs.filter((m) => m.longueurMm !== null).length;
              return (
                <li key={f.id} className={projets?.length && !projectId ? "flex items-center gap-2" : undefined}>
                  <Link href={`/fiches/${f.id}`} className="flex min-w-0 flex-1 items-center justify-between gap-3 py-2 text-sm hover:text-primary">
                    <span>
                      <span className="font-medium">{f.nom}</span>
                      <span className="text-muted-foreground"> · {libelleTypePiece(f.type)}</span>
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {mesures}/{f.murs.length} murs mesurés · {f._count.elements} élément{f._count.elements > 1 ? "s" : ""} · {formatDate(f.updatedAt)}
                    </span>
                  </Link>
                  {projets?.length && !projectId ? <ChoixProjetDossier type="fiche" id={f.id} projectId={f.projectId} projets={projets} /> : null}
                </li>
              );
            })}
          </ul>
        )}
        <PlansMaison projectId={projectId} leadId={projectId ? undefined : leadId} clientId={projectId || leadId ? undefined : clientId} />
      </CardContent>
    </Card>
  );
}
