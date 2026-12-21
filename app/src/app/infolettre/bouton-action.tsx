"use client";

import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Bouton qui appelle une action serveur et affiche le résultat (afficher la page ne change rien). */
export function BoutonAction({
  action,
  libelle,
  fait,
  dejaFait = false,
  variante = "default",
}: {
  action: () => Promise<{ ok: boolean; error?: string }>;
  libelle: string;
  fait: string;
  dejaFait?: boolean;
  variante?: "default" | "outline" | "destructive";
}) {
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [ok, setOk] = useState(dejaFait);
  if (ok) {
    return (
      <div className="flex items-start gap-3 rounded-lg bg-muted p-4 text-sm">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
        <p>{fait}</p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {erreur && <p className="text-sm text-destructive">{erreur}</p>}
      <Button
        variant={variante}
        className="w-full"
        size="lg"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErreur(null);
          try {
            const r = await action();
            if (r.ok) setOk(true);
            else setErreur(r.error ?? "Une erreur est survenue.");
          } catch {
            setErreur("Connexion impossible. Réessayez dans un instant.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {libelle}
      </Button>
    </div>
  );
}
