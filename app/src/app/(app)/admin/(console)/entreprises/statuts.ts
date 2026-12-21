import type { StatutOrganisation } from "@prisma/client";

export const LIBELLE_STATUT: Record<StatutOrganisation, string> = { ESSAI: "Essai", ACTIVE: "Active", SUSPENDUE: "Suspendue", FERMEE: "Fermée" };
