"use client";

import { Monitor, Radio, Users, WifiOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { phrasePresence, type PresencePublique } from "@/lib/fiches/direct/salle";
import type { Conflit } from "@/lib/fiches/direct/fusion";

/**
 * Pastilles des personnes présentes sur le relevé et de leur cible (« Jean mesure le mur 3 »).
 * Rien n'est affiché quand on est seul et connecté : l'écran du chantier reste dégagé.
 */
export function Presence({ presents, connecte, conflits = [], className }: {
  presents: (PresencePublique & { moi: boolean })[];
  connecte: boolean;
  conflits?: Conflit[];
  className?: string;
}) {
  const autres = presents.filter((p) => !p.moi);
  if (connecte && autres.length === 0 && conflits.length === 0) return null;
  return (
    <div data-presence className={cn("flex flex-wrap items-center gap-2 text-sm", className)} aria-live="polite">
      {!connecte && (
        <span className="inline-flex min-h-9 items-center gap-1 rounded-full border border-warning-bord bg-warning-doux px-3 font-medium text-warning">
          <WifiOff className="h-4 w-4" /> Direct coupé, reprise automatique
        </span>
      )}
      {autres.length > 0 && <Users className="h-4 w-4 text-muted-foreground" aria-hidden />}
      {autres.map((p) => (
        <span key={p.appareil} data-presence-personne={p.nom}
          className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3",
            p.role === "terrain" ? "border-primary bg-primary/10 text-foreground" : "border-border bg-muted text-muted-foreground")}>
          {p.role === "terrain" ? <Radio className="h-4 w-4 text-primary" /> : <Monitor className="h-4 w-4" />}
          <span className="font-medium">{phrasePresence(p)}</span>
        </span>
      ))}
      {conflits.length > 0 && (
        <span data-presence-conflits className="inline-flex min-h-9 items-center rounded-full border border-destructive-bord bg-destructive-doux px-3 text-destructive">
          {conflits.length === 1
            ? `${conflits[0].auteur ?? "Quelqu'un"} a modifié un élément que ${conflits[0].retirePar ?? "l'autre personne"} a retiré : il reste retiré.`
            : `${conflits.length} changements faits sur des éléments retirés : ils restent retirés.`}
        </span>
      )}
    </div>
  );
}
