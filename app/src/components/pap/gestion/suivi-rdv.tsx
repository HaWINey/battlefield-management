"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.5 présence aux RDV, chantier F) — deux boutons « RDV fait » / « Client
 * absent » dans la fiche d'un RDV passé (calendrier de la Planification). Action agenda.rdvSuivi (server/pap/rdv-suivi.ts).
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, UserX } from "lucide-react";
import { marquerSuiviRdvAction } from "@/server/pap/rdv-suivi";

export function SuiviRdv({ appointmentId, onFait }: { appointmentId: string; onFait?: () => void }) {
  const router = useRouter();
  const [enCours, setEnCours] = useState<"COMPLETE" | "NO_SHOW" | null>(null);
  async function marquer(suivi: "COMPLETE" | "NO_SHOW") {
    setEnCours(suivi);
    try {
      const r = await marquerSuiviRdvAction(appointmentId, suivi);
      if (!r.ok) toast.error(r.error ?? "Erreur");
      else {
        toast.success(suivi === "COMPLETE" ? "RDV marqué fait" : "Client marqué absent");
        router.refresh();
        onFait?.();
      }
    } catch {
      toast.error("Erreur inattendue");
    } finally {
      setEnCours(null);
    }
  }
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Suivi du rendez-vous">
      <button type="button" disabled={!!enCours} onClick={() => marquer("COMPLETE")} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-success/40 px-3 text-sm text-success hover:bg-success-doux disabled:opacity-60">
        <CheckCircle2 className="h-4 w-4" /> {enCours === "COMPLETE" ? "…" : "RDV fait"}
      </button>
      <button type="button" disabled={!!enCours} onClick={() => marquer("NO_SHOW")} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-warning/40 px-3 text-sm text-warning hover:bg-warning-doux disabled:opacity-60">
        <UserX className="h-4 w-4" /> {enCours === "NO_SHOW" ? "…" : "Client absent"}
      </button>
    </div>
  );
}
