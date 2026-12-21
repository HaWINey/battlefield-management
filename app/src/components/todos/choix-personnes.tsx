"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SelectOption } from "@/lib/queries";

/**
 * Choix de PLUSIEURS personnes pour une tâche (pastilles à cocher). Chaque personne cochée
 * est envoyée dans un champ `assignedToId` ; la première est le responsable principal.
 * `assignesPresents` signale au serveur que le choix fait partie du formulaire.
 */
export function ChoixPersonnes({
  users,
  moiId,
  initiaux,
  libelle = "Assigner à",
}: {
  users: SelectOption[];
  moiId?: string;
  /** Ids cochés au départ (défaut : moi). */
  initiaux?: string[];
  libelle?: string;
}) {
  const [choisis, setChoisis] = useState<string[]>(initiaux ?? (moiId ? [moiId] : []));
  const ordonnes = [...users].sort((a, b) => (a.id === moiId ? -1 : b.id === moiId ? 1 : 0));
  const basculer = (id: string) => setChoisis((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  return (
    <fieldset className="space-y-1">
      <legend className="text-xs text-muted-foreground">{libelle}</legend>
      <input type="hidden" name="assignesPresents" value="1" />
      {choisis.map((id) => <input key={id} type="hidden" name="assignedToId" value={id} />)}
      <div className="flex flex-wrap gap-1.5">
        {ordonnes.map((u) => {
          const actif = choisis.includes(u.id);
          return (
            <button
              key={u.id}
              type="button"
              role="checkbox"
              aria-checked={actif}
              onClick={() => basculer(u.id)}
              className={cn(
                "inline-flex h-8 items-center gap-1 rounded-full border px-3 text-xs transition-colors",
                actif ? "border-primary bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {actif && <Check className="h-3 w-3" />}
              {u.id === moiId ? "Moi" : u.label}
            </button>
          );
        })}
      </div>
      {choisis.length === 0 && <p className="text-xs text-muted-foreground">Personne de coché : la tâche sera pour vous.</p>}
    </fieldset>
  );
}
