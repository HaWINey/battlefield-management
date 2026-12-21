import { jourQuebec } from "@/lib/projects/calendrier";

/**
 * Jour (AAAA-MM-JJ) de l'échéance d'une tâche à faire. Une échéance saisie comme une DATE est enregistrée à minuit UTC :
 * son jour est celui de l'UTC (sinon elle recule d'un jour à Québec). Une échéance avec une heure : jour de Québec.
 */
export function jourEcheance(d: Date): string {
  const minuitUtc = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
  return minuitUtc ? d.toISOString().slice(0, 10) : jourQuebec(d);
}
