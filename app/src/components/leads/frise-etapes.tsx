import { History } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { historiqueEtapes } from "@/lib/leads/historique-etapes";
import { formatDateShort } from "@/lib/utils";
import { cn } from "@/lib/utils";

const duree = (j: number) => (j < 1 ? `${Math.max(1, Math.round(j * 24))} h` : `${j.toLocaleString("fr-CA")} j`);

/** Après-vente lot A : parcours du lead (chaque étape, depuis quand, combien de temps). Composant serveur. */
export async function FriseEtapes({ leadId }: { leadId: string }) {
  const passages = await historiqueEtapes(leadId);
  if (passages.length === 0) return null;
  return (
    <Card className="h-fit" data-frise-etapes>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base"><History className="h-4 w-4" /> Parcours</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="relative space-y-3 border-l pl-4">
          {[...passages].reverse().map((p, i) => (
            <li key={`${p.depuis}-${i}`} className="relative">
              <span className={cn("absolute -left-[1.3rem] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-background", p.enCours ? "bg-primary" : "bg-muted-foreground/40")} aria-hidden />
              <p className={cn("text-sm", p.enCours && "font-semibold")}>{p.libelle}</p>
              <p className="text-xs text-muted-foreground">
                {p.debutHistorique ? `Étape au début de l'historique (${formatDateShort(p.depuis)})` : `Depuis le ${formatDateShort(p.depuis)}`}
                {" · "}{p.enCours ? `${duree(p.jours)} jusqu'ici` : duree(p.jours)}
              </p>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
