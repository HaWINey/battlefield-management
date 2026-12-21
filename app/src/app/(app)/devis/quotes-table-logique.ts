/**
 * L11-02 : liste des soumissions (onglet Devis de /clients) sur le tableau commun. Colonnes, pastilles de statut et
 * valeurs brutes des cellules (tri, recherche) ; l'affichage riche (pastille de statut) est posé par quotes-table.tsx.
 */
import type { QuoteStatus } from "@prisma/client";
import type { ColonneTableau, FiltreTableau, ValeurBrute } from "@/components/ui/tableau-donnees-logique";
import { quoteStatusLabel } from "@/lib/labels";
import { libelleDevis } from "@/lib/devis-titre";

/** Mêmes colonnes qu'avant la migration ; la validité se replie sur téléphone (toujours dans la carte). */
export const COLONNES_SOUMISSIONS: ColonneTableau[] = [
  { cle: "numero", titre: "Numéro" },
  { cle: "client", titre: "Client" },
  { cle: "statut", titre: "Statut" },
  { cle: "validite", titre: "Validité", type: "date", secondaire: true },
  { cle: "total", titre: "Total", type: "montant" },
];

/** Clé de pastille d'un statut (dans l'adresse : `?f=envoye,accepte`). */
export const cleStatut = (s: QuoteStatus | string) => s.toLowerCase();

/** Une pastille par statut (même groupe : « ou »), dans l'ordre de l'ancien menu déroulant. */
export const FILTRES_SOUMISSIONS: FiltreTableau[] = Object.entries(quoteStatusLabel).map(([s, libelle]) => ({ cle: cleStatut(s), libelle, groupe: "statut" }));

export interface SoumissionBrute {
  numero: string;
  titre: string | null;
  clientName: string;
  status: QuoteStatus;
  total: number;
  dateValidite: string | null;
}

/** Valeurs brutes : le numéro porte le titre interne (cherchable comme avant) ; la validité est une date civile
 *  (AAAA-MM-JJ, comme l'ancien affichage) pour ne jamais glisser d'un jour à l'heure de Québec. */
export function valeursSoumission(q: SoumissionBrute): Record<string, ValeurBrute> {
  return {
    numero: libelleDevis(q.numero, q.titre),
    client: q.clientName,
    statut: quoteStatusLabel[q.status] ?? q.status,
    validite: q.dateValidite ? q.dateValidite.slice(0, 10) : null,
    total: q.total,
  };
}
