"use client";

import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { desabonnerSousTraitant } from "../../../actions";

export function DesabonnerForm({ id, sig, dejaFait }: { id: string; sig: string; dejaFait: boolean }) {
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState(dejaFait);
  if (fait) {
    return (
      <div data-desabonnement="fait" className="flex items-start gap-3 rounded-lg bg-muted p-4 text-sm">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
        <p>C&apos;est fait : vous êtes désabonné(e). Désolés pour le dérangement.</p>
      </div>
    );
  }
  async function confirmer() {
    setBusy(true);
    setErreur(null);
    try {
      const r = await desabonnerSousTraitant(id, sig);
      if (r.ok) setFait(true);
      else setErreur(r.error ?? "Une erreur est survenue.");
    } catch {
      setErreur("Connexion impossible. Réessayez dans un instant.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      {erreur && <p className="text-sm text-destructive">{erreur}</p>}
      <Button data-desabonnement="confirmer" variant="outline" className="w-full" size="lg" disabled={busy} onClick={confirmer}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Confirmer le désabonnement
      </Button>
    </div>
  );
}
