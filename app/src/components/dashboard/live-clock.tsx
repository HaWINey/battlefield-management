"use client";

import { useEffect, useState } from "react";

/** Horloge live (fuseau Québec) — touche « poste de commande ». */
export function LiveClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const heure = now
    ? new Intl.DateTimeFormat("fr-CA", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "America/Toronto" }).format(now)
    : "--:--:--";
  const jour = now
    ? new Intl.DateTimeFormat("fr-CA", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Toronto" }).format(now)
    : "";

  return (
    <div className="shrink-0 text-right">
      <p className="whitespace-nowrap font-mono text-lg font-semibold tabular-nums text-encre sm:text-3xl">{heure}</p>
      <p className="whitespace-nowrap text-xs capitalize tracking-wide text-encre/50">{jour}</p>
    </div>
  );
}
