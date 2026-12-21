"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { traiterAccident } from "@/app/(app)/m/sst/accident/actions";

/** « Marquer traité » d'un rapport d'accident soumis (action sst.accident.traiter, responsables). */
export function BoutonTraiter({ id }: { id: string }) {
  const [enCours, demarrer] = useTransition();
  const router = useRouter();
  return (
    <Button
      type="button"
      disabled={enCours}
      onClick={() =>
        demarrer(async () => {
          const r = await traiterAccident(id);
          if (r.ok) {
            toast.success("Rapport marqué traité.");
            router.refresh();
          } else toast.error(r.error ?? "Impossible.");
        })
      }
    >
      <CheckCircle2 /> Marquer traité
    </Button>
  );
}
