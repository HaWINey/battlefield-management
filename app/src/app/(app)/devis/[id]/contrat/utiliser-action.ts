"use client";
/**
 * Plan 22 — appel d'une action du contrat depuis l'écran : attente, message, puis rafraîchissement de la fiche
 * (l'aperçu du contrat et les statuts sont relus par le composant serveur).
 */
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ResultatContrat } from "./types";

export function useActionContrat() {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const lancer = (appel: () => Promise<ResultatContrat>, succes?: string | ((r: ResultatContrat) => string), apres?: () => void) =>
    demarrer(async () => {
      try {
        const r = await appel();
        if (!r.ok) {
          toast.error(r.error ?? "Erreur");
          return;
        }
        if (succes) toast.success(typeof succes === "function" ? succes(r) : succes);
        apres?.();
        router.refresh();
      } catch {
        toast.error("Erreur inattendue : réessayez dans un instant.");
      }
    });
  return { enCours, lancer };
}
