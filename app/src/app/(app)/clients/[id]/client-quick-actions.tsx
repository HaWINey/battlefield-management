"use client";

import { useTransition, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarDays, X } from "lucide-react";
import { updateClientRdv, updateClientStatut } from "../actions";
import { toDateTimeLocalInput } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const STATUTS = ["PROSPECT", "SOUMISSION_A_FAIRE", "ACTIF", "INACTIF", "PERDU"] as const;
type ClientStatut = (typeof STATUTS)[number];

const statutColor: Record<ClientStatut, string> = {
  PROSPECT: "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
  SOUMISSION_A_FAIRE: "bg-violet-100 text-violet-800 dark:bg-violet-900 dark:text-violet-200",
  ACTIF:    "bg-info-doux text-info",
  INACTIF:  "bg-warning-doux text-warning",
  PERDU:    "bg-destructive-doux text-destructive",
};

const statutLabel: Record<ClientStatut, string> = {
  PROSPECT: "Prospect",
  SOUMISSION_A_FAIRE: "Soumission à faire",
  ACTIF:    "Actif",
  INACTIF:  "Inactif",
  PERDU:    "Perdu",
};

interface Props {
  clientId: string;
  currentStatut: string;
  currentRdvAt: Date | null;
}

export function ClientQuickActions({ clientId, currentStatut, currentRdvAt }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editRdv, setEditRdv] = useState(false);
  const [rdvValue, setRdvValue] = useState(toDateTimeLocalInput(currentRdvAt) ?? "");

  function handleStatut(statut: ClientStatut) {
    if (statut === currentStatut) return;
    startTransition(async () => {
      const res = await updateClientStatut(clientId, statut);
      if (res.ok) { toast.success(`Statut → ${statutLabel[statut]}`); router.refresh(); }
      else toast.error(res.error ?? "Erreur");
    });
  }

  function handleRdvSave() {
    startTransition(async () => {
      const isoValue = rdvValue ? new Date(rdvValue).toISOString() : null;
      const res = await updateClientRdv(clientId, isoValue);
      if (res.ok) { toast.success(rdvValue ? "RDV enregistré" : "RDV effacé"); setEditRdv(false); router.refresh(); }
      else toast.error(res.error ?? "Erreur");
    });
  }

  function handleRdvClear() {
    startTransition(async () => {
      const res = await updateClientRdv(clientId, null);
      if (res.ok) { toast.success("RDV effacé"); setRdvValue(""); setEditRdv(false); router.refresh(); }
      else toast.error(res.error ?? "Erreur");
    });
  }

  return (
    <div className="space-y-4 border-t pt-4">
      {/* Statut rapide */}
      <div>
        <p className="mb-2 text-xs font-medium text-muted-foreground uppercase tracking-wide">Statut</p>
        <div className="flex flex-wrap gap-1.5">
          {STATUTS.map((s) => (
            <button
              key={s}
              onClick={() => handleStatut(s)}
              disabled={pending}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-all ${statutColor[s]} ${
                s === currentStatut
                  ? "ring-2 ring-offset-1 ring-primary scale-105"
                  : "opacity-60 hover:opacity-100"
              }`}
            >
              {statutLabel[s]}
            </button>
          ))}
        </div>
      </div>

      {/* RDV rapide */}
      <div>
        <p className="mb-2 text-xs font-medium text-muted-foreground uppercase tracking-wide">Rendez-vous</p>
        {editRdv ? (
          <div className="flex items-center gap-2">
            <Input
              type="datetime-local"
              value={rdvValue}
              onChange={(e) => setRdvValue(e.target.value)}
              className="h-8 text-sm"
              autoFocus
            />
            <Button size="sm" onClick={handleRdvSave} disabled={pending}>Sauvegarder</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditRdv(false)}>Annuler</Button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              onClick={() => setEditRdv(true)}
              className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-muted transition-colors"
            >
              <CalendarDays className="h-4 w-4 text-muted-foreground" />
              {currentRdvAt
                ? new Intl.DateTimeFormat("fr-CA", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" }).format(currentRdvAt)
                : <span className="text-muted-foreground">Fixer un RDV…</span>
              }
            </button>
            {currentRdvAt && (
              <button onClick={handleRdvClear} disabled={pending} className="text-muted-foreground hover:text-destructive transition-colors">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
