/**
 * L11-04 : liste des employés (onglet Employés de /equipe) sur le tableau commun. Module neutre (testé à part).
 * Le NIP n'est jamais exporté (la colonne dit seulement s'il est défini) ; la colonne Action non plus.
 */
import type { ColonneTableau, ValeurBrute } from "@/components/ui/tableau-donnees-logique";

export const COLONNES_EMPLOYES: ColonneTableau[] = [
  { cle: "nom", titre: "Nom" },
  { cle: "cout", titre: "Coût horaire", type: "montant" },
  { cle: "nip", titre: "NIP", csv: false, cherchable: false },
  { cle: "compte", titre: "Compte mobile" },
  { cle: "statut", titre: "Statut" },
  { cle: "action", titre: "Action", align: "droite", triable: false, csv: false, cherchable: false },
];

export interface EmployeListe {
  nom: string;
  coutHoraire: number | null;
  nipDefini: boolean;
  compte: string | null;
  actif: boolean;
}

/** Valeurs brutes d'une ligne (tri, recherche, CSV). */
export function valeursEmploye(e: EmployeListe): Record<string, ValeurBrute> {
  return {
    nom: e.nom,
    cout: e.coutHoraire,
    nip: e.nipDefini ? "Défini" : null,
    compte: e.compte,
    statut: e.actif ? "Actif" : "Inactif",
    action: null,
  };
}
