"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { sstEnqueteCreer } from "../../actions";

/** Ouvre l'enquête (action explicite : jamais de création au simple affichage de la page). */
export function OuvrirEnquete({ registreId, accidentId }: { registreId: string | null; accidentId: string | null }) {
  const router = useRouter();
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  return (
    <div className="space-y-2">
      <Button
        type="button"
        size="lg"
        disabled={enCours}
        onClick={() =>
          demarrer(async () => {
            const r: { ok: boolean; error?: string; id?: string } = await sstEnqueteCreer({ registreId, accidentId });
            if (!r.ok || !r.id) return setErreur(r.error ?? "Erreur");
            router.push(`/sante-securite/enquetes/${r.id}`);
          })
        }
      >
        {enCours ? "Ouverture…" : "Ouvrir l'enquête"}
      </Button>
      {erreur ? <p role="alert" className="text-sm font-medium text-destructive">{erreur}</p> : null}
    </div>
  );
}
