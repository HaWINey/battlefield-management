"use client";

import { useState, useTransition } from "react";
import { MapPin, Check, Loader2, X } from "lucide-react";
import { updateWeatherLocation } from "@/app/(app)/dashboard/weather-actions";

/** Réglage du lieu météo : on tape une ville, le serveur géocode + enregistre. */
export function WeatherLocationForm({ place }: { place: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => { setError(null); setOpen(true); }}
        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        title="Changer le lieu"
      >
        <MapPin className="h-3 w-3" /> {place} <span className="opacity-60">✎</span>
      </button>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const res = await updateWeatherLocation(fd);
          if (res.ok) { setOpen(false); setError(null); }
          else setError(res.error ?? "Erreur");
        });
      }}
      className="flex items-center gap-1"
    >
      <input
        name="place"
        autoFocus
        placeholder="Ville…"
        className="h-6 w-28 rounded border bg-background px-2 text-xs outline-none focus:ring-1 focus:ring-ring"
      />
      <button type="submit" disabled={pending} className="text-muted-foreground hover:text-success" title="Valider">
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
      </button>
      <button type="button" onClick={() => setOpen(false)} className="text-muted-foreground hover:text-foreground" title="Annuler">
        <X className="h-3.5 w-3.5" />
      </button>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </form>
  );
}
