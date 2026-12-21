import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Formate un montant en dollars canadiens. */
export function formatCAD(value: number | string | null | undefined): string {
  const n = typeof value === "string" ? parseFloat(value) : value ?? 0;
  return new Intl.NumberFormat("fr-CA", {
    style: "currency",
    currency: "CAD",
  }).format(Number.isFinite(n as number) ? (n as number) : 0);
}

/**
 * Formate un JOUR (date de pièce comptable, enregistrée à midi ou minuit UTC) en français (ex: 26 juin 2026), lu en UTC :
 * même jour partout, aussi dans le navigateur (formatDate y montrerait la veille pour une date à minuit UTC).
 */
export function formatJour(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}

/**
 * Formate une date en français (ex: 26 juin 2026), jour de QUÉBEC (le serveur tourne en UTC : un instant du soir passait
 * au lendemain). Une date civile stockée à minuit UTC pile (tâches de chantier, échéances…) garde son jour : elle est lue
 * en UTC. `civile` force l'un ou l'autre.
 */
export function formatDate(value: Date | string | null | undefined, o: { civile?: boolean } = {}): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  const civile = o.civile ?? d.getTime() % 86_400_000 === 0;
  return new Intl.DateTimeFormat("fr-CA", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: civile ? "UTC" : "America/Toronto",
  }).format(d);
}

/**
 * Jour d'un INSTANT (envoyé le, lancé le, créé le) en heure de Québec (ex: 16 décembre 2026), même présentation que
 * formatDate. Le serveur tourne en UTC : sans fuseau, un envoi après 19 h (20 h l'été) s'affichait au lendemain.
 * Ne pas l'utiliser pour une date « jour » stockée à minuit UTC (compta) : elle reculerait d'un jour (formatDate).
 */
export function formatDateQuebec(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("fr-CA", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "America/Toronto",
  }).format(d);
}

/** Date + heure en français (ex: 26 juin 2026, 14:05). */
export function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("fr-CA", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    // Le serveur tourne en UTC : sans fuseau, l'heure affichée avait 4-5 h d'avance.
    timeZone: "America/Toronto",
  }).format(d);
}

/** Date longue française avec jour de semaine (ex: vendredi 3 juillet), heure de Toronto. */
export function formatDateFR(d: Date): string {
  return new Intl.DateTimeFormat("fr-CA", {
    weekday: "long", day: "numeric", month: "long",
    timeZone: "America/Toronto",
  }).format(d);
}

/** Date courte numérique (ex: 2026-06-26) pour les inputs/tables. */
export function formatDateShort(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  return d.toISOString().slice(0, 10);
}

const PALETTE = [
  "#db2777",
  "#2563eb",
  "#d97706",
  "#9333ea",
  "#dc2626",
  "#0891b2",
  "#65a30d",
  "#db2777",
];

/** Couleur stable dérivée d'un identifiant (pour distinguer les projets). */
export function colorFromId(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash << 5) - hash + id.charCodeAt(i);
    hash |= 0;
  }
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

/** Valeur d'un input type=datetime-local (yyyy-mm-ddThh:mm) en heure locale. */
export function toDateTimeLocalInput(value: Date | string | null | undefined): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "";
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 16);
}

/** Valeur d'un input type=date (yyyy-mm-dd) ou chaîne vide. */
export function toDateInputValue(value: Date | string | null | undefined): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}
