"use client";

import { useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { importerPermisMaintenant } from "./actions";

export function ImporterButton() {
  const [enCours, demarrer] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={enCours}
      data-importer
      onClick={() => demarrer(async () => {
        const r = await importerPermisMaintenant().catch(() => ({ ok: false, error: "Connexion perdue." }) as { ok: boolean; error?: string; message?: string });
        if (r.ok) toast.success(r.message ?? "Importé"); else toast.error(r.error ?? "Erreur", { duration: 15_000 });
      })}
    >
      <RefreshCw className={enCours ? "h-4 w-4 animate-spin" : "h-4 w-4"} /> {enCours ? "Import en cours…" : "Importer maintenant"}
    </Button>
  );
}
