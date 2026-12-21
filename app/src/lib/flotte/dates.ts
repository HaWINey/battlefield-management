/** Dates du module en America/Toronto (« lundi », « aujourd'hui », échéances). */
import { jourQuebec } from "@/lib/projects/calendrier";

/** Lundi (AAAA-MM-JJ) de la semaine de `d`, heure de Québec. */
export function lundiDe(d: Date = new Date()): string {
  const jour = jourQuebec(d);
  const t = new Date(`${jour}T12:00:00Z`);
  const dow = (t.getUTCDay() + 6) % 7; // 0 = lundi
  t.setUTCDate(t.getUTCDate() - dow);
  return t.toISOString().slice(0, 10);
}

/** Jour de la semaine (1 = lundi … 7 = dimanche) et heure (0-23) à Québec. */
export function jourHeureQuebec(d: Date = new Date()): { jour: number; heure: number } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", weekday: "short", hour: "numeric", hour12: false }).formatToParts(d);
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const heure = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const jour = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(wd) + 1;
  return { jour, heure };
}
