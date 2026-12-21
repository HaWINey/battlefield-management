import { cn } from "@/lib/utils";
import type { NiveauSante, PrevisionFin } from "@/lib/projects/sante";

const COULEUR: Record<NiveauSante, string> = {
  vert: "bg-success",
  jaune: "bg-warning",
  rouge: "bg-destructive",
};
const LIBELLE: Record<NiveauSante, string> = { vert: "Santé : bon", jaune: "Santé : à surveiller", rouge: "Santé : en difficulté" };

/** Pastille de santé (liste des projets, fiche). Raisons en infobulle. Composant sans état, serveur ou client. */
export function PastilleSante({ niveau, raisons = [], avecTexte = false }: { niveau: NiveauSante; raisons?: string[]; avecTexte?: boolean }) {
  const titre = [LIBELLE[niveau], ...raisons].join("\n");
  return (
    <span className="inline-flex items-center gap-1.5 text-xs" title={titre} data-sante={niveau}>
      <span className={cn("inline-block h-2.5 w-2.5 shrink-0 rounded-full", COULEUR[niveau])} aria-label={LIBELLE[niveau]} />
      {avecTexte && <span className={cn(niveau === "rouge" && "font-medium text-destructive")}>{raisons[0] ?? "Tout va bien"}</span>}
    </span>
  );
}

const jourCourt = (j: string) => new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** Prévision de fin d'après le rythme réel des heures pointées (lib/projects/sante.ts → prevoirFin). */
export function PrevisionFinChantier({ prevision }: { prevision: PrevisionFin | null }) {
  if (!prevision) return <p className="text-sm text-muted-foreground">Prévision de fin : il faut au moins 2 jours pointés et des heures prévues.</p>;
  const e = prevision.ecartJours;
  return (
    <p className="text-sm" data-prevision-fin>
      Fin probable : <strong>{jourCourt(prevision.finProbable)}</strong>
      {e != null && (
        <span className={cn("ml-1.5", e > 0 ? "text-destructive" : "text-muted-foreground")}>
          ({e === 0 ? "comme prévu" : e > 0 ? `${e} jour${e > 1 ? "s" : ""} ouvrable${e > 1 ? "s" : ""} de retard` : `${-e} jour${e < -1 ? "s" : ""} d'avance`})
        </span>
      )}
      <span className="block text-xs text-muted-foreground">
        {prevision.rythme.toLocaleString("fr-CA")} h par jour travaillé sur {prevision.joursTravailles} jours ; encore {prevision.heuresRestantes.toLocaleString("fr-CA")} h, soit {prevision.joursRestants} jour{prevision.joursRestants > 1 ? "s" : ""}.
      </span>
    </p>
  );
}
