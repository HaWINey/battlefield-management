"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { creerFactureDepuisDevis } from "../../comptabilite/actions";

/** Crée la facture (options retenues) depuis un devis accepté, puis l'ouvre. */
export function FacturerButton({ quoteId }: { quoteId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  return (
    <Button
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await creerFactureDepuisDevis(quoteId);
          if (r.ok && r.id) {
            toast.success("Facture créée — vérifiez puis « Envoyer & comptabiliser »");
            router.push(`/comptabilite/factures/${r.id}`);
          } else toast.error(r.error ?? "Erreur");
        })
      }
    >
      <FileText className="h-4 w-4" /> {pending ? "Création…" : "Facturer"}
    </Button>
  );
}
