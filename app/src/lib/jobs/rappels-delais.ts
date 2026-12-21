/**
 * Délais des rappels automatiques au client avant une VISITE ou un APPEL (Réglages → Disponibilités), par organisation.
 * Réglage absent : REMINDER_OFFSETS_HOURS (défaut 24 h et 2 h). Réglage vide = aucun rappel pour ce type.
 * Module PUR (importé par l'interface) ; lecture et écriture en base : rappels-delais-reglage.ts.
 */
export type TypeRappel = "visite" | "appel";

export const CLES_RAPPELS: Record<TypeRappel, string> = { visite: "rappels:visite", appel: "rappels:appel" };
/** Choix offerts dans l'interface (heures avant le rendez-vous). */
export const CHOIX_HEURES_RAPPEL = [72, 48, 24, 12, 4, 2, 1, 0.5] as const;
export const MAX_RAPPELS = 4;

/** « 24,2 » ou [24, 2] → heures valides (0 < h ≤ 168), sans doublon, de la plus lointaine à la plus proche. */
export function normaliserHeures(v: string | readonly unknown[] | null | undefined): number[] {
  const brut = Array.isArray(v) ? v : String(v ?? "").split(",");
  const nombres = brut.map((x) => Number(String(x).trim().replace(",", "."))).filter((n) => Number.isFinite(n) && n > 0 && n <= 168);
  return [...new Set(nombres)].sort((a, b) => b - a).slice(0, MAX_RAPPELS);
}

export function heuresParDefaut(): number[] {
  return normaliserHeures(process.env.REMINDER_OFFSETS_HOURS ?? "24,2");
}

/** Le type d'un Appointment (« Appel », « VISITE_SOUMISSION »…) est-il un appel ? */
export function estTypeAppel(type: string | null | undefined): boolean {
  return /appel/i.test(type ?? "");
}

/** Libellé d'un délai : 0,5 → « 30 min », 24 → « 24 h ». */
export function libelleHeures(h: number): string {
  return h < 1 ? `${Math.round(h * 60)} min` : `${h} h`;
}

/** Moments d'envoi encore à venir. */
export function momentsDepuisHeures(date: Date, heures: readonly number[], maintenant = new Date()): { heures: number; runAt: Date }[] {
  return heures.map((h) => ({ heures: h, runAt: new Date(date.getTime() - h * 3600_000) })).filter((m) => m.runAt > maintenant);
}
