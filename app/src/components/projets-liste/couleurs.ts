/** Couleurs des étapes (liste, vue par étape, frise), claires et sombres. Module neutre. */
export const COULEUR_ETAPE: Record<string, string> = {
  EN_CHANTIER: "bg-sky-100 text-sky-900 dark:bg-sky-900 dark:text-sky-100",
  PRET: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100",
  PAYE: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100",
  DEPOT_ATTENDU: "bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100",
  DATE_A_CONFIRMER: "bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100",
  MATERIEL_A_COMMANDER: "bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100",
  A_FACTURER: "bg-violet-100 text-violet-900 dark:bg-violet-900 dark:text-violet-100",
  A_ENCAISSER: "bg-violet-100 text-violet-900 dark:bg-violet-900 dark:text-violet-100",
  A_CLOTURER: "bg-violet-100 text-violet-900 dark:bg-violet-900 dark:text-violet-100",
};
export const COULEUR_ETAPE_DEFAUT = "bg-muted text-muted-foreground";

/** Barres pleines de la frise (lisibles en clair et en sombre). */
export const BARRE_ETAPE: Record<string, string> = {
  A_PLANIFIER: "bg-slate-400 dark:bg-slate-500",
  DEPOT_ATTENDU: "bg-amber-500",
  DATE_A_CONFIRMER: "bg-amber-500",
  MATERIEL_A_COMMANDER: "bg-amber-500",
  PRET: "bg-emerald-500",
  EN_CHANTIER: "bg-sky-500",
  A_CLOTURER: "bg-violet-500",
  A_FACTURER: "bg-violet-500",
  A_ENCAISSER: "bg-violet-500",
  PAYE: "bg-emerald-600",
  EN_PAUSE: "bg-slate-300 dark:bg-slate-600",
  ANNULE: "bg-slate-300 dark:bg-slate-600",
};
