"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarRange, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { creerProjetGantt } from "../ia/actions";

/**
 * Crée le projet + l'échéancier Gantt depuis les durées estimées sauvegardées
 * sur le devis (Soumission IA). Si le client a signé un sous-ensemble
 * d'options, seules celles-là sont planifiées.
 */
export function GanttButton({ quoteId }: { quoteId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function creer() {
    setBusy(true);
    try {
      const res = await creerProjetGantt(quoteId);
      if (res.ok && res.projectId) {
        toast.success("Projet + échéancier Gantt créés");
        router.push(`/projets/${res.projectId}`);
      } else {
        toast.error(res.error ?? "Erreur");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="outline" size="sm" onClick={creer} disabled={busy}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarRange className="h-4 w-4" />}
      Créer le projet + Gantt
    </Button>
  );
}
