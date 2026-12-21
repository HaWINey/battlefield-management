"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { marquerTraite } from "./actions";

/**
 * « Marquer traité » : le fil sort de la boîte sans réponse, jusqu'au prochain message du client.
 * Passe 17 : `canal` (messenger, instagram, partenaires, sous-traitants) → `leadId` est alors le refId de la ligne.
 */
export function BoutonTraite({ leadId, apres, canal }: { leadId: string; apres?: string; canal?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pending}
        title="Sans répondre (ex. « ok merci ») : le fil revient au prochain message du client"
        onClick={() =>
          start(async () => {
            setErreur(null);
            const r = await marquerTraite(leadId, canal ?? "");
            if (!r.ok) { setErreur(r.error ?? "Erreur"); return; }
            if (apres) router.push(apres);
            router.refresh();
          })
        }
      >
        <Check className="h-4 w-4" /> {pending ? "…" : "Marquer traité"}
      </Button>
      {erreur && <span className="text-xs text-destructive">{erreur}</span>}
    </span>
  );
}
