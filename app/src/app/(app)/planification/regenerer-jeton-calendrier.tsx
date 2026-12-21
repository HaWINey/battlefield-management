"use client";

/**
 * L2A-16 — bouton « Régénérer l'adresse » du flux iCal (Planification → Agenda) : si l'adresse a fui, l'ancienne cesse
 * aussitôt de fonctionner. Confirmation à l'écran : chaque agenda abonné (iPhone, Google) devra se réabonner.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { confirmer } from "@/components/ui/confirmation";
import { regenererJetonCalendrier } from "./agenda-actions";

export function RegenererJetonCalendrier() {
  const router = useRouter();
  const [enCours, setEnCours] = useState(false);

  async function regenerer() {
    const ok = await confirmer({
      titre: "Régénérer l'adresse du calendrier ?",
      message: "L'adresse actuelle cessera aussitôt de fonctionner. Chaque agenda abonné (iPhone, Google, etc.) devra se réabonner avec la nouvelle adresse.",
      action: "Régénérer",
      destructif: true,
    });
    if (!ok) return;
    setEnCours(true);
    const res = await regenererJetonCalendrier();
    setEnCours(false);
    if (res.ok) {
      toast.success("Nouvelle adresse créée — réabonne tes agendas.");
      router.refresh();
    } else toast.error(res.error ?? "Erreur");
  }

  return (
    <button
      type="button"
      onClick={regenerer}
      disabled={enCours}
      className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-60"
    >
      <RefreshCw className="h-3.5 w-3.5" /> {enCours ? "…" : "Régénérer l'adresse"}
    </button>
  );
}
