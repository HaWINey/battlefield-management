/**
 * Quantités d'un relevé pour l'estimateur : celles de toujours (quantitesDepuisReleve, PRIORITAIRES : aucune ligne déjà
 * reliée ne change de quantité) complétées par celles du lot H (calculerQuantites), plus la note de confiance du relevé.
 */
import type { FicheSaisie } from "@/lib/fiches/types";
import { calculerQuantites, quantitesPourEstimateur } from "@/lib/fiches/aval/quantites";
import { quantitesDepuisReleve, type QuantiteReleve } from "./releve";

export interface ReleveComplet {
  quantites: Partial<Record<string, QuantiteReleve>>;
  manques: string[];
  /** Note de confiance du relevé (0-100), null si la pièce n'a pas assez de murs. Interne : jamais sur un document du client. */
  noteReleve: number | null;
}

export function releveComplet(f: FicheSaisie): ReleveComplet {
  const base = quantitesDepuisReleve(f);
  const q = calculerQuantites(f);
  return {
    quantites: { ...quantitesPourEstimateur(q), ...base.quantites },
    manques: [...new Set([...base.manques, ...q.manques])],
    noteReleve: q.noteReleve,
  };
}
