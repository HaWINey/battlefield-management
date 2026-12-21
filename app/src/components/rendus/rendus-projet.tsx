import { prismaOrg } from "@/lib/organisation/db";
import { Card, CardContent } from "@/components/ui/card";
import { rendusDuProjet } from "@/lib/rendus/final";
import { ordreAvecFinal } from "@/lib/rendus/regles";
import { BoutonRenduFinal } from "./bouton-rendu-final";

/**
 * Rendus IA du dossier d'un projet (son lead, son client) avec le « rendu final » du projet EN PREMIER (composant
 * serveur). L'étoile choisit / enlève le rendu final (repris de l'estimation signée s'il était vide).
 */
export async function RendusProjet({ projectId }: { projectId: string }) {
  const [rendus, p] = await Promise.all([
    rendusDuProjet(projectId),
    (await prismaOrg()).db.project.findUnique({ where: { id: projectId }, select: { renduFinalId: true } }),
  ]);
  const final = p?.renduFinalId ?? null;
  return (
    <Card>
      <CardContent className="pt-6">
        {rendus.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun rendu IA dans le dossier de ce client.</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-rendus-projet>
            {ordreAvecFinal(rendus, final).map((d) => (
              <div key={d.id} className="relative">
                <a href={`/api/files/${d.id}`} target="_blank" rel="noreferrer" className="group block overflow-hidden rounded-lg border" title={d.nom}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/files/${d.id}?w=400`} alt={d.nom} className="aspect-square w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                  <p className="truncate border-t px-2 py-1 text-xs text-muted-foreground">{d.nom}</p>
                </a>
                <BoutonRenduFinal projectId={projectId} documentId={d.id} estFinal={d.id === final} />
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
