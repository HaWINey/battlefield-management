"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ouvrirVersionModifiable } from "../../estimations/actions";

/**
 * Soumission tirée d'une estimation : ouvre le chat de Claude sur une version MODIFIABLE de l'estimation
 * (l'estimation d'origine est verrouillée depuis la génération ; une nouvelle version est créée au besoin).
 * Après les changements, « Générer la soumission client » dans l'estimation produit la nouvelle soumission.
 */
export function ModifierClaudeButton({ quoteId }: { quoteId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline" size="sm" disabled={busy} data-modifier-claude
      title="Ouvre l'estimation de cette soumission avec le chat : dites ce qu'il faut changer, joignez une photo ou un plan"
      onClick={async () => {
        setBusy(true);
        try {
          const r = await ouvrirVersionModifiable(quoteId);
          if (!r.ok || !r.id) { toast.error(r.error ?? "Erreur"); return; }
          router.push(`/estimations/${r.id}?chat=1`);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageSquare className="h-4 w-4" />}
      Modifier avec Claude
    </Button>
  );
}
