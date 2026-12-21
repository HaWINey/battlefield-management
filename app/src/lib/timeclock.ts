// Logique de pointage : heures travaillées, géorepérage, heures supplémentaires.
import { aujourdhuiQuebec, debutJourQuebec, finJourQuebec } from "@/lib/fuseau-quebec";

export const OT_WEEKLY_THRESHOLD = 40; // heures/semaine (norme Québec)
export const DEFAULT_GEOFENCE_M = 150; // rayon par défaut d'un chantier

/** Distance en mètres entre deux coordonnées (formule de haversine). */
export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** null si le chantier n'a pas de coordonnées ; sinon dans le rayon ou non. */
export function isWithinGeofence(
  empLat: number | null | undefined,
  empLng: number | null | undefined,
  projLat: number | null | undefined,
  projLng: number | null | undefined,
  rayonM?: number | null,
): boolean | null {
  if (
    projLat == null ||
    projLng == null ||
    empLat == null ||
    empLng == null
  ) {
    return null;
  }
  const d = haversineMeters(empLat, empLng, projLat, projLng);
  return d <= (rayonM ?? DEFAULT_GEOFENCE_M);
}

interface BreakLike {
  debut: Date | string;
  fin: Date | string | null;
  paye: boolean;
}

/** Heures travaillées = durée − pauses non payées terminées. */
export function workedHours(
  clockIn: Date | string,
  clockOut: Date | string,
  breaks: BreakLike[],
): number {
  const start = new Date(clockIn).getTime();
  const end = new Date(clockOut).getTime();
  const gross = Math.max(0, end - start);
  const unpaid = breaks
    .filter((b) => !b.paye && b.fin)
    .reduce((acc, b) => acc + (new Date(b.fin!).getTime() - new Date(b.debut).getTime()), 0);
  const ms = Math.max(0, gross - unpaid);
  return Math.round((ms / 3_600_000) * 100) / 100;
}

/** Sépare des heures hebdomadaires en régulières / supplémentaires. */
export function splitOvertime(weekHours: number): { regular: number; supp: number } {
  const regular = Math.min(weekHours, OT_WEEKLY_THRESHOLD);
  const supp = Math.max(0, weekHours - OT_WEEKLY_THRESHOLD);
  return { regular: Math.round(regular * 100) / 100, supp: Math.round(supp * 100) / 100 };
}

/**
 * Clé de semaine ISO (ex. 2026-W26) pour regrouper les heures, calculée sur le JOUR de Québec du pointage (un quart du
 * dimanche soir reste dans sa semaine, même s'il est déjà lundi en UTC). Un « AAAA-MM-JJ » est pris tel quel.
 */
export function weekKey(date: Date | string): string {
  const jour = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : aujourdhuiQuebec(new Date(date));
  const [a, m, j] = jour.split("-").map(Number);
  const tmp = new Date(Date.UTC(a, m - 1, j));
  const day = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Durée écoulée formatée (ex. 2 h 35) à partir d'un instant de début. */
export function elapsedLabel(from: Date | string, to: Date | string = new Date()): string {
  const ms = Math.max(0, new Date(to).getTime() - new Date(from).getTime());
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h} h ${String(m).padStart(2, "0")}` : `${m} min`;
}

/**
 * Bornes [de, a[ d'une période de paie donnée en jours de Québec (AAAA-MM-JJ, inclus) : les pointages sont des INSTANTS,
 * donc les bornes sont en heure de Québec (du 1er 0 h au 15 à minuit exclu). Jour absent ou invalide → borne ouverte.
 */
export function bornesJoursQuebec(du?: string | null, au?: string | null): { de?: Date; a?: Date } {
  const ok = (j?: string | null): j is string => !!j && /^\d{4}-\d{2}-\d{2}$/.test(j);
  return { de: ok(du) ? debutJourQuebec(du) : undefined, a: ok(au) ? finJourQuebec(au) : undefined };
}
