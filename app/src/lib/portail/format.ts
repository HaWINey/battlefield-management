/** Mise en forme des dates du portail (heure de Québec). Module pur. */
const FMT_JOUR = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "long", year: "numeric" });
const FMT_HEURE = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" });

export const dateCourte = (d: Date | null | undefined) => (d ? FMT_JOUR.format(d) : "—");
export const dateHeure = (d: Date | null | undefined) => (d ? FMT_HEURE.format(d) : "—");

export function tailleLisible(octets: number | null): string {
  if (!octets) return "";
  if (octets < 1024 * 1024) return `${Math.max(1, Math.round(octets / 1024))} Ko`;
  return `${(octets / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`;
}
