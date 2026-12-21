"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { importerTransactionsAuto } from "../treso-actions";

/** Plan 20 : télécharge maintenant les transactions des comptes reliés (portail bancaire / carte de crédit). l'administrateur désigné seulement. */
export function ImporterAuto() {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <Button
        disabled={enCours}
        onClick={() =>
          demarrer(async () => {
            setMsg(null);
            const r = await importerTransactionsAuto();
            if (!r.ok) setMsg(r.error ?? "Échec.");
            else if (r.sessionsExpirees?.length) setMsg(`Session expirée : ${r.sessionsExpirees.join(", ")}. Reconnecte-toi sur le poste local (Exemple-Compta).`);
            else if (r.incomplet) setMsg("La banque est en maintenance ou le poste local est injoignable : réessaie plus tard.");
            else setMsg(`${r.ajoutees ?? 0} nouvelle(s) transaction(s), ${r.ignorees ?? 0} déjà présente(s).`);
            router.refresh();
          })
        }
      >
        {enCours ? "Téléchargement (1 à 2 min)…" : "Importer les transactions maintenant"}
      </Button>
      {msg && <span className="text-sm text-muted-foreground">{msg}</span>}
    </div>
  );
}
