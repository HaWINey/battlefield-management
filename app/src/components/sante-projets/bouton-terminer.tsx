"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { changerStatutProjets } from "@/app/(app)/projets/lot-actions";
import { confirmer } from "@/components/ui/confirmation";

/** « Marquer le projet terminé » : action existante projets.changerStatut. Confirmation si la liste n'est pas complète. */
export function BoutonTerminer({ projectId, complete, restantes }: { projectId: string; complete: boolean; restantes: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant={complete ? "default" : "outline"}
      disabled={pending}
      onClick={async () => {
        if (!complete && !(await confirmer(`Il reste ${restantes} étape${restantes > 1 ? "s" : ""} de clôture. Marquer le projet terminé quand même ?`))) return;
        start(async () => {
          const r = await changerStatutProjets([projectId], "TERMINE");
          if (r.ok) {
            toast.success("Projet marqué terminé.");
            router.refresh();
          } else toast.error(("error" in r && typeof r.error === "string" && r.error) || "Impossible de changer le statut.");
        });
      }}
    >
      <CheckCircle2 className="mr-1.5 h-4 w-4" />
      Marquer le projet terminé
    </Button>
  );
}
