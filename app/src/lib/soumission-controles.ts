/**
 * Contrôles des textes IMPRIMÉS dans la soumission, avant la génération (module pur, testé) :
 * aucune note interne, pas de paragraphe en guise de titre, type cohérent avec les travaux (constats SOU-2026-0071).
 */
import type { SoumissionDraft } from "@/lib/soumission-ai";
import type { TypeSoumissionValeur } from "@/lib/soumission-types";

export const MAX_TITRE_OPTION = 120;

/** Marqueur de note interne dans un texte imprimé pour le client (null = rien). */
export function noteInterne(texte: string | null | undefined): string | null {
  const m = /\[via [^\]]*\]|\bJarvis\b|à la demande d['’][A-ZÉ]\w+|\bSOU-\d{4}-\d{3,4}\b|\bversion sans\b|\bprix de base ajusté\b/i.exec(texte ?? "");
  return m ? m[0] : null;
}

/** Avertissement si le type ne colle pas aux travaux (sous-sol en « Travaux extérieurs », pavé en « Rénovation intérieure »). */
export function typeDouteux(draft: SoumissionDraft, type: TypeSoumissionValeur): string | null {
  const tout = [draft.projet, ...draft.options.flatMap((o) => [o.titre, o.description])].join(" ").toLowerCase();
  const interieur = /sous-sol|cuisine|salle de bain|salle d['’]eau|gypse|armoires|plancher flottant|céramique murale|chambre/.test(tout);
  const exterieur = /pavé|pavage|excavation|terrassement|drain français|muret|asphalte|clôture|patio/.test(tout);
  if (type === "EXTERIEUR" && interieur && !exterieur) return "Type « Travaux extérieurs » mais les travaux semblent intérieurs (sous-sol, cuisine…) : vérifiez le type, il est imprimé sur la soumission.";
  if (type === "RENOVATION_INTERIEURE" && exterieur && !interieur) return "Type « Rénovation intérieure » mais les travaux semblent extérieurs (pavé, excavation…) : vérifiez le type.";
  return null;
}
