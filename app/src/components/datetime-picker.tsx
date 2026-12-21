"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";

/**
 * Sélecteur de date + heure pensé pour fixer un RDV rapidement :
 * boutons « Aujourd'hui / Demain », date au besoin, puis une grille de
 * pastilles d'heures (07:00 → 19:30) — un tap, c'est choisi.
 *
 * Valeur émise au format datetime-local (« YYYY-MM-DDTHH:mm »), vide si incomplet.
 * `name` ajoute un input caché pour les formulaires non contrôlés.
 */

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const TIMES: string[] = [];
for (let h = 7; h <= 19; h++) {
  TIMES.push(`${pad(h)}:00`, `${pad(h)}:30`);
}

interface Props {
  value?: string; // "YYYY-MM-DDTHH:mm" ou ""
  onChange?: (value: string) => void;
  name?: string;
  className?: string;
}

export function DateTimePicker({ value = "", onChange, name, className }: Props) {
  const [date, setDate] = useState(value ? value.slice(0, 10) : "");
  const [time, setTime] = useState(value ? value.slice(11, 16) : "");

  const emit = (d: string, t: string) => onChange?.(d && t ? `${d}T${t}` : "");

  const today = toDateStr(new Date());
  const tomorrow = toDateStr(new Date(Date.now() + 86400000));

  const dayChips = useMemo(
    () => [
      { label: "Aujourd'hui", d: today },
      { label: "Demain", d: tomorrow },
    ],
    [today, tomorrow],
  );

  function pickDate(d: string) {
    setDate(d);
    emit(d, time);
  }

  function pickTime(t: string) {
    setTime(t);
    emit(date, t);
  }

  return (
    <div className={cn("space-y-3", className)}>
      {name && <input type="hidden" name={name} value={date && time ? `${date}T${time}` : ""} />}

      <div className="flex flex-wrap items-center gap-2">
        {dayChips.map((c) => (
          <button
            key={c.d}
            type="button"
            onClick={() => pickDate(c.d)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm transition-colors",
              date === c.d
                ? "border-primary bg-primary/10 font-medium text-primary"
                : "text-muted-foreground hover:border-primary/40 hover:text-foreground",
            )}
          >
            {c.label}
          </button>
        ))}
        <Input
          type="date"
          value={date}
          onChange={(e) => pickDate(e.target.value)}
          className="h-9 w-40"
          aria-label="Date du rendez-vous"
        />
        {date && time && (
          <button
            type="button"
            onClick={() => { setDate(""); setTime(""); emit("", ""); }}
            className="text-xs text-muted-foreground underline-offset-2 hover:underline"
          >
            Effacer
          </button>
        )}
      </div>

      {date && (
        <div className="grid max-h-44 grid-cols-4 gap-1.5 overflow-y-auto rounded-md border p-2 sm:grid-cols-6">
          {TIMES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => pickTime(t)}
              className={cn(
                "rounded-md px-2 py-1.5 text-sm tabular-nums transition-all duration-100",
                time === t
                  ? "bg-primary font-semibold text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-primary/10 hover:text-foreground",
              )}
            >
              {t}
            </button>
          ))}
        </div>
      )}

      {date && !time && (
        <p className="text-xs text-muted-foreground">Choisis une heure ci-dessus.</p>
      )}
    </div>
  );
}
