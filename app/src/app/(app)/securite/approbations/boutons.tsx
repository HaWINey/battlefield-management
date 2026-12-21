"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { approuverAction, refuserAction } from "./actions";

/**
 * Décision sur une demande d'approbation. La confirmation se fait DANS la carte (2e clic « Confirmer ») et non par
 * confirmer() : cette liste vit aussi dans la fenêtre Réglages (Dialog plein écran), où la fenêtre de confirmation
 * s'ouvrait derrière (écran assombri, rien de cliquable) et aucune approbation ne partait (2026-12-03).
 */
export function BoutonsDecision({ id, titre }: { id: string; titre: string }) {
  const [enCours, demarrer] = useTransition();
  const [aConfirmer, setAConfirmer] = useState(false);
  const router = useRouter();
  const decider = (approuver: boolean) =>
    demarrer(async () => {
      const r = await (approuver ? approuverAction(id) : refuserAction(id)).catch(() => ({ ok: false, error: "Connexion perdue." }));
      setAConfirmer(false);
      if (r.ok) toast.success(approuver ? "Approuvée et exécutée" : "Refusée : rien n'a été fait");
      else toast.error(r.error ?? "Erreur", { duration: 15_000 });
      router.refresh();
    });

  if (aConfirmer)
    return (
      <div className="flex flex-col items-end gap-2">
        <p className="max-w-xs text-right text-sm font-medium">Faire maintenant : « {titre} » ?</p>
        <div className="flex gap-2">
          <Button size="sm" disabled={enCours} onClick={() => decider(true)}>{enCours ? "Exécution…" : "Confirmer"}</Button>
          <Button size="sm" variant="outline" disabled={enCours} onClick={() => setAConfirmer(false)}>Annuler</Button>
        </div>
      </div>
    );
  return (
    <div className="flex gap-2">
      <Button size="sm" disabled={enCours} onClick={() => setAConfirmer(true)}>Approuver</Button>
      <Button size="sm" variant="outline" disabled={enCours} onClick={() => decider(false)}>Refuser</Button>
    </div>
  );
}
