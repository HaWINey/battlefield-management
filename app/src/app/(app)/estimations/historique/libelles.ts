import type { StatutDocumentHistorique, StatutImportHistorique, TypeDocumentHistorique } from "@prisma/client";

export const STATUT_LOT: Record<StatutImportHistorique, string> = {
  OUVERT: "Téléversement", EN_ATTENTE: "En attente de l'analyse IA", EN_ANALYSE: "Analyse en cours", EN_PAUSE: "En pause (enveloppe)",
  A_REVISER: "À réviser", TERMINE: "Terminé",
};
export const STATUT_DOC: Record<StatutDocumentHistorique, string> = {
  RECU: "Reçu", LU: "Lu (sans IA)", EN_ANALYSE: "En analyse", A_REVISER: "À réviser", VALIDE: "Validé", REJETE: "Rejeté",
  ECHEC: "Échec", IGNORE: "Ignoré", DOUBLON: "Doublon exact", REFUSE: "Refusé",
};
export const TYPE_DOC: Record<TypeDocumentHistorique, string> = {
  INCONNU: "À classer", SOUMISSION: "Soumission", FACTURE_FOURNISSEUR: "Facture", RAPPORT: "Rapport / temps", LISTE_PRIX: "Liste de prix", HORS_SUJET: "Hors sujet",
};
export const COULEUR_DOC: Partial<Record<StatutDocumentHistorique, string>> = {
  A_REVISER: "text-emerald-700 dark:text-emerald-300", LU: "text-sky-700 dark:text-sky-300", ECHEC: "text-destructive", REFUSE: "text-destructive", DOUBLON: "text-muted-foreground",
};
