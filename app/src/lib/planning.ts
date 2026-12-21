// Calendrier ouvrable du Québec : jours fériés, jours ouvrables, durées d'échéancier.
// Utilisé par le module Planification (Gantt) pour calculer dates de fin et cascades.

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

/** Pâques (dimanche) — algorithme de Meeus/Jones/Butcher. */
function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3=mars, 4=avril
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

/** Nième lundi (ou autre jour) d'un mois. weekday: 0=dim..6=sam. */
function nthWeekday(year: number, month: number, weekday: number, n: number): Date {
  const first = new Date(year, month, 1);
  const offset = (weekday - first.getDay() + 7) % 7;
  return new Date(year, month, 1 + offset + (n - 1) * 7);
}

const holidayCache = new Map<number, Set<string>>();

/** Jours fériés statutaires du Québec pour une année donnée. */
export function quebecHolidays(year: number): Set<string> {
  const cached = holidayCache.get(year);
  if (cached) return cached;

  const dates: Date[] = [];
  dates.push(new Date(year, 0, 1)); // Jour de l'An

  // Vendredi saint (Pâques - 2 jours)
  const easter = easterSunday(year);
  dates.push(new Date(easter.getFullYear(), easter.getMonth(), easter.getDate() - 2));

  // Journée nationale des patriotes : lundi précédant le 25 mai
  const patriotes = new Date(year, 4, 24);
  while (patriotes.getDay() !== 1) patriotes.setDate(patriotes.getDate() - 1);
  dates.push(patriotes);

  dates.push(new Date(year, 5, 24)); // Fête nationale (Saint-Jean)
  dates.push(new Date(year, 6, 1)); // Fête du Canada
  dates.push(nthWeekday(year, 8, 1, 1)); // Fête du Travail : 1er lundi de septembre
  dates.push(nthWeekday(year, 9, 1, 2)); // Action de grâce : 2e lundi d'octobre
  dates.push(new Date(year, 11, 25)); // Noël

  const set = new Set(dates.map(ymd));
  holidayCache.set(year, set);
  return set;
}

export function isWeekend(d: Date): boolean {
  const day = d.getDay();
  return day === 0 || day === 6;
}

export function isHoliday(d: Date): boolean {
  return quebecHolidays(d.getFullYear()).has(ymd(d));
}

/** Jour ouvrable = ni week-end ni férié. */
export function isBusinessDay(d: Date): boolean {
  return !isWeekend(d) && !isHoliday(d);
}

function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

/** Avance jusqu'au prochain jour ouvrable (inclus s'il l'est déjà). */
export function nextBusinessDay(d: Date): Date {
  let r = new Date(d);
  while (!isBusinessDay(r)) r = addDays(r, 1);
  return r;
}

/**
 * Date de fin d'une tâche : la date de début compte comme jour 1.
 * Une durée de 1 jour ouvrable donne dateFin = premier jour ouvrable >= dateDebut.
 */
export function computeEndDate(start: Date, dureeJours: number): Date {
  const duration = Math.max(1, Math.floor(dureeJours));
  let cur = nextBusinessDay(start);
  let counted = 1;
  while (counted < duration) {
    cur = nextBusinessDay(addDays(cur, 1));
    counted++;
  }
  return cur;
}

/** Nombre de jours ouvrables entre deux dates (bornes incluses). */
export function businessDaysBetween(start: Date, end: Date): number {
  if (end < start) return 0;
  let count = 0;
  let cur = new Date(start);
  cur.setHours(0, 0, 0, 0);
  const last = new Date(end);
  last.setHours(0, 0, 0, 0);
  while (cur <= last) {
    if (isBusinessDay(cur)) count++;
    cur = addDays(cur, 1);
  }
  return count;
}

/** Décalage en jours ouvrables (peut être négatif). */
export function shiftBusinessDays(d: Date, n: number): Date {
  if (n === 0) return new Date(d);
  const step = n > 0 ? 1 : -1;
  let remaining = Math.abs(n);
  let cur = new Date(d);
  while (remaining > 0) {
    cur = addDays(cur, step);
    if (isBusinessDay(cur)) remaining--;
  }
  return cur;
}
