"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { verifierConnexions } from "./actions";

export function BoutonVerifier() {
  const [enCours, demarrer] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-3">
      <Button
        disabled={enCours}
        onClick={() =>
          demarrer(async () => {
            setMsg(null);
            const r = await verifierConnexions();
            setMsg(r.ok ? "Vérification terminée." : r.error ?? "Échec.");
          })
        }
      >
        {enCours ? "Vérification (1 min)…" : "Vérifier les connexions"}
      </Button>
      {msg && <span className="text-sm text-muted-foreground">{msg}</span>}
    </div>
  );
}
