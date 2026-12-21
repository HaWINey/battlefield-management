/**
 * Registre des onglets de la fiche entreprise de la console (module 13 §3.3). D'autres chantiers remplissent les onglets
 * « à venir » (T13.3 accès aux modules, T13.4 quotas, T13.7 image de marque) : ajouter ou modifier UNE ligne ici, et le
 * rendu dans app/(app)/admin/(console)/entreprises/[id]/onglets/ (registre RENDUS_ONGLETS), sans toucher à la page.
 */
export interface OngletEntreprise {
  cle: string;
  libelle: string;
  /** Pas encore construit : la fiche affiche « À venir ». */
  aVenir?: boolean;
}

export const ONGLETS_ENTREPRISE: readonly OngletEntreprise[] = [
  { cle: "general", libelle: "Général" },
  { cle: "utilisateurs", libelle: "Utilisateurs" },
  { cle: "modules", libelle: "Accès aux modules" },
  { cle: "quotas", libelle: "Quotas" },
  { cle: "historique", libelle: "Historique" },
  { cle: "marque", libelle: "Image de marque", aVenir: true },
  { cle: "cycle", libelle: "Cycle de vie" },
  { cle: "journal", libelle: "Journal" },
];

/** Onglet demandé, sinon le premier. */
export function ongletActif(cle: string | null | undefined): OngletEntreprise {
  return ONGLETS_ENTREPRISE.find((o) => o.cle === cle) ?? ONGLETS_ENTREPRISE[0];
}
