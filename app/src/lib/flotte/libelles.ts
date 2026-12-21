/** Libellés du module Camions et santé-sécurité (module NEUTRE : importable par les composants client et serveur). */
import type { VehicleMaintenanceType } from "@prisma/client";

export const TYPE_ENTRETIEN_LABEL: Record<VehicleMaintenanceType, string> = {
  HUILE: "Changement d'huile",
  PNEUS: "Pneus",
  ANTIROUILLE: "Antirouille",
  FREINS: "Freins",
  TRANSMISSION: "Transmission",
  LIQUIDES: "Liquides",
  REPARATION: "Réparation",
  AUTRE: "Autre",
};

export const TYPES_ENTRETIEN = Object.keys(TYPE_ENTRETIEN_LABEL) as VehicleMaintenanceType[];

/** Nom affiché d'un véhicule : « Nom (unité) ». */
export const nomVehicule = (v: { nom: string; numeroUnite?: string | null }) => (v.numeroUnite ? `${v.nom} (${v.numeroUnite})` : v.nom);

/** Jour de Québec (AAAA-MM-JJ) d'un instant. */
export const jourQuebec = (d: Date = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/** « 11 déc. 2026 » depuis une date stockée à midi UTC (jour exact). */
export const dateCourte = (d: Date | string) =>
  new Date(d).toLocaleDateString("fr-CA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
