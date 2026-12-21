/**
 * Dates des tâches de chantier (ScheduleTask) : ce sont des JOURS, enregistrés à minuit UTC (« 2026-12-01T00:00:00Z »
 * = le 1er décembre). Les relire avec `new Date(iso)` dans le navigateur les ramène à l'heure de Québec, soit la
 * VEILLE à 19 h : le calendrier et le Gantt montraient tout un jour trop tôt (constat de l'admin, 2026-11-29).
 * Ces aides passent du jour enregistré à une date LOCALE du navigateur, et retour. Module PUR.
 */

/** Jour enregistré → minuit LOCAL du même jour (`decalage` : jours ajoutés, ex. 1 = lendemain, fin exclusive). */
export function jourLocal(iso: string, decalage = 0): Date {
  const [a, m, j] = iso.slice(0, 10).split("-").map(Number);
  return new Date(a, m - 1, j + decalage);
}

/** Date locale du navigateur → jour « AAAA-MM-JJ ». */
export function jourDe(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Fin EXCLUSIVE (minuit du lendemain du dernier jour) → dernier jour « AAAA-MM-JJ ». Jamais avant `debut`. */
export function dernierJourDe(finExclusive: Date, debut: Date): string {
  const d = new Date(finExclusive.getTime() - 1);
  return jourDe(d < debut ? debut : d);
}
