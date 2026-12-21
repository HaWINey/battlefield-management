import Link from "next/link";
import { Palette } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";
import { libelleTypePiece } from "@/lib/fiches/types";
import { libelleAvis, NOM_GAMME_PLANCHE, estGammePlanche } from "@/lib/materiaux/elements";
import { planchesDuDossier } from "@/lib/materiaux/donnees";
import { NouvellePlanche } from "./nouvelle-planche";
import { ChoixProjetDossier } from "@/components/fiche/choix-projet-dossier";

/** Planches de matériaux d'un lead ou d'un client (étape ② du dossier). */
export async function PlanchesCarte({ leadId, clientId, projets }: { leadId?: string; clientId?: string; /** Client à plusieurs dossiers (lot 5b) : sélecteur du projet de chaque planche. */ projets?: { id: string; nom: string }[] }) {
  const planches = await planchesDuDossier(leadId ? { leadId } : { clientId });
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
        <CardTitle className="flex items-center gap-2 text-base"><Palette className="h-4 w-4 text-primary" /> Choix des matériaux</CardTitle>
        <NouvellePlanche leadId={leadId} clientId={leadId ? undefined : clientId} />
      </CardHeader>
      <CardContent>
        {planches.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Aucune planche. Choisissez le style et les matériaux de la pièce avant le rendu IA : le rendu s&apos;en sert, puis la soumission.
          </p>
        ) : (
          <ul className="divide-y">
            {planches.map((p) => {
              const n = Array.isArray(p.elements) ? p.elements.length : 0;
              return (
                <li key={p.id} className={projets?.length ? "flex items-center gap-2" : undefined}>
                  <Link href={`/fiches/planche/${p.id}`} className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 py-2 text-sm hover:text-primary">
                    <span>
                      <span className="font-medium">{p.nom}</span>
                      <span className="text-muted-foreground"> · {libelleTypePiece(p.piece)}{p.style ? ` · ${p.style}` : ""}{estGammePlanche(p.gamme) ? ` · ${NOM_GAMME_PLANCHE[p.gamme]}` : ""}</span>
                    </span>
                    <span className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
                      {p.avisStatut !== "BROUILLON" && <Badge variant={p.avisStatut === "APPROUVEE" ? "default" : "secondary"}>{libelleAvis(p.avisStatut)}</Badge>}
                      {n} choix · {p.renduIds.length} rendu{p.renduIds.length > 1 ? "s" : ""} · {formatDate(p.updatedAt)}
                    </span>
                  </Link>
                  {projets?.length ? <ChoixProjetDossier type="planche" id={p.id} projectId={p.projectId} projets={projets} /> : null}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
