"use client";

import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

type Action = () => Promise<{ ok: boolean; error?: string }>;

/**
 * Désabonnement au CLIC (afficher la page ne change rien : les filtres anti-pourriel qui ouvrent les liens ne
 * désabonnent personne), puis « Annuler » pendant 10 minutes.
 */
export function FormulaireDesabonnement({ desabonner, annuler, fait }: { desabonner: Action; annuler: Action; fait: string }) {
  const [etat, setEtat] = useState<"abonne" | "desabonne" | "reabonne">("abonne");
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const lancer = (action: Action, suivant: "desabonne" | "reabonne") => async () => {
    setBusy(true);
    setErreur(null);
    try {
      const r = await action();
      if (r.ok) setEtat(suivant);
      else setErreur(r.error ?? "Une erreur est survenue.");
    } catch {
      setErreur("Connexion impossible. Réessayez dans un instant.");
    } finally {
      setBusy(false);
    }
  };

  if (etat === "desabonne") {
    return (
      <div className="space-y-3">
        <div className="flex items-start gap-3 rounded-lg bg-muted p-4 text-sm">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
          <p>{fait}</p>
        </div>
        {erreur && <p className="text-sm text-destructive">{erreur}</p>}
        <Button variant="ghost" className="w-full" disabled={busy} onClick={lancer(annuler, "reabonne")}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Annuler (clic par erreur)
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {etat === "reabonne" && <p className="text-sm text-muted-foreground">C&apos;est annulé : votre abonnement est rétabli.</p>}
      {erreur && <p className="text-sm text-destructive">{erreur}</p>}
      <Button variant="outline" className="w-full" size="lg" disabled={busy} onClick={lancer(desabonner, "desabonne")}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Confirmer le désabonnement
      </Button>
    </div>
  );
}
