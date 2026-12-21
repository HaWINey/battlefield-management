"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { choisirRenduFinalAction } from "@/app/(app)/rendus/actions";

/** Étoile discrète posée sur une vignette : choisit ou enlève le « rendu final » du projet. */
export function BoutonRenduFinal({ projectId, documentId, estFinal }: { projectId: string; documentId: string; estFinal: boolean }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  return (
    <button
      type="button"
      disabled={enCours}
      aria-pressed={estFinal}
      title={estFinal ? "Rendu final du projet — cliquer pour l'enlever" : "Choisir comme rendu final du projet"}
      onClick={() =>
        demarrer(async () => {
          const r = await choisirRenduFinalAction({ projectId }, estFinal ? null : documentId);
          if (!r.ok) toast.error(r.error ?? "Erreur");
          router.refresh();
        })
      }
      className={cn(
        "absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border bg-background/90 transition-opacity",
        estFinal ? "text-primary" : "text-muted-foreground opacity-70 hover:opacity-100",
      )}
    >
      <Star className={cn("h-3.5 w-3.5", estFinal && "fill-current")} />
    </button>
  );
}
