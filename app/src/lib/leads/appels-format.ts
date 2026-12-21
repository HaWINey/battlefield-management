/** Affichage des appels sans réponse (module neutre : utilisable dans le navigateur). Voir lib/leads/appels.ts. */

export interface ResumeAppels {
  n: number;
  /** Dernier appel (ISO). */
  dernier: string;
}

/** « aujourd'hui 14 h 05 », « hier 9 h 30 », « mar. 24 nov. » (heure de Québec). Fonction pure (testée). */
export function quandAppel(iso: string, maintenant = new Date()): string {
  const d = new Date(iso);
  const jour = (x: Date) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(x);
  const heure = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", hour: "numeric", minute: "2-digit", hourCycle: "h23" }).format(d);
  if (jour(d) === jour(maintenant)) return `aujourd'hui ${heure}`;
  if (jour(d) === jour(new Date(maintenant.getTime() - 86_400_000))) return `hier ${heure}`;
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", weekday: "short", day: "numeric", month: "short" }).format(d);
}

/** « 3 appels · dernier hier 14 h 05 ». */
export function libelleAppels(r: ResumeAppels, maintenant = new Date()): string {
  return `${r.n} appel${r.n > 1 ? "s" : ""} · dernier ${quandAppel(r.dernier, maintenant)}`;
}
