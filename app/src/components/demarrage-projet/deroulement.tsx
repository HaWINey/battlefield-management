import { CheckCircle2, Circle, Flag } from "lucide-react";
import { fmtJour } from "./libelles";

/**
 * Module 16 — déroulement du projet tel que le client le voit : étapes et dates, SANS heures, coûts ni fournisseurs
 * (données de `deroulementProjet`, lib/projects/lecture.ts). Composant sans état ni action : réutilisable tel quel
 * par le portail client.
 */
export interface EtapeDeroulement {
  id: string;
  libelle: string;
  debut: string;
  fin: string;
  jalon: boolean;
  terminee: boolean;
}

export function Deroulement({ etapes, vide = "Aucune étape planifiée pour le moment." }: { etapes: EtapeDeroulement[]; vide?: string }) {
  if (!etapes.length) return <p className="text-sm text-muted-foreground">{vide}</p>;
  return (
    <ol className="relative space-y-3 border-l border-border pl-5" data-deroulement>
      {etapes.map((e) => (
        <li key={e.id} className="relative">
          <span className="absolute -left-[1.9rem] top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-background">
            {e.terminee ? (
              <CheckCircle2 className="h-4 w-4 text-success" aria-label="Terminée" />
            ) : e.jalon ? (
              <Flag className="h-4 w-4 text-primary" aria-hidden />
            ) : (
              <Circle className="h-4 w-4 text-muted-foreground" aria-hidden />
            )}
          </span>
          <p className={e.terminee ? "text-sm text-muted-foreground line-through decoration-1" : "text-sm font-medium"}>{e.libelle}</p>
          <p className="text-xs text-muted-foreground">
            {e.jalon || e.fin === e.debut ? fmtJour(e.debut, "long") : `Du ${fmtJour(e.debut, "jour")} au ${fmtJour(e.fin, "jour")}`}
          </p>
        </li>
      ))}
    </ol>
  );
}
