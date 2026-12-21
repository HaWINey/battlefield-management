"use client";

/**
 * Bouton « En route » : choisir dans combien de minutes on arrive, le client reçoit un texto en français avec l'heure
 * d'arrivée. Gros bouton, utilisable d'une main sur le téléphone.
 */
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Car, Loader2 } from "lucide-react";
import { enRouteProjet, enRouteRdv } from "@/app/(app)/projets/en-route-actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MINUTES = [5, 10, 15, 20, 30, 45, 60];

export function BoutonEnRoute({ cible, gros = false, className }: { cible: { projectId: string } | { leadId: string }; gros?: boolean; className?: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [enCours, demarrer] = useTransition();
  const envoyer = (minutes: number) =>
    demarrer(async () => {
      const r = "projectId" in cible ? await enRouteProjet(cible.projectId, minutes) : await enRouteRdv(cible.leadId, minutes);
      if (r.ok) { toast.success(`Texto envoyé à ${r.a} : arrivée dans environ ${minutes} minutes`); setOuvert(false); }
      else toast.error(r.error ?? "Erreur");
    });
  return (
    <div className={cn("relative", gros && "w-full", className)}>
      <Button type="button" variant="outline" size={gros ? "default" : "sm"} className={cn(gros && "min-h-12 w-full")} onClick={() => setOuvert(!ouvert)} disabled={enCours}>
        {enCours ? <Loader2 className="h-4 w-4 animate-spin" /> : <Car className="h-4 w-4" />} En route
      </Button>
      {ouvert && (
        <div className={cn("z-20 mt-2 rounded-md border bg-popover p-2 shadow-md", gros ? "w-full" : "absolute right-0 w-64")} role="dialog" aria-label="Arrivée dans combien de minutes ?">
          <p className="mb-2 text-xs text-muted-foreground">Le client reçoit un texto. On arrive dans :</p>
          <div className="grid grid-cols-4 gap-1.5">
            {MINUTES.map((m) => (
              <button key={m} type="button" disabled={enCours} onClick={() => envoyer(m)} className="min-h-11 rounded-md border text-sm font-medium hover:bg-muted disabled:opacity-50">
                {m} min
              </button>
            ))}
            <button type="button" onClick={() => setOuvert(false)} className="min-h-11 rounded-md text-sm text-muted-foreground hover:bg-muted">Annuler</button>
          </div>
        </div>
      )}
    </div>
  );
}
