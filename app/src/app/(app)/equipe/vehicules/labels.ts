import type { VehicleType, VehicleStatut } from "@prisma/client";

// Libellés partagés — module NON client, importable par les Server Components
// (une constante exportée depuis un fichier "use client" casse le manifeste RSC).
export const TYPE_LABEL: Record<VehicleType, string> = {
  AUTO: "Automobile",
  CAMION: "Camion",
  REMORQUE: "Remorque",
  EQUIPEMENT: "Équipement",
};

export const STATUT_LABEL: Record<VehicleStatut, string> = {
  ACTIF: "Actif",
  VENDU: "Vendu",
  HORS_SERVICE: "Hors service",
};
