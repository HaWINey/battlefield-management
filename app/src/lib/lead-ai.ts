import { journal } from "@/lib/journal";
/**
 * Couche IA du Lead Engine — Phase 1.
 * Valide strictement le contrat JSON d'Jean (AiResponse) avec Zod,
 * réessaie sur sortie invalide, et fournit le repli HANDOFF déterministe.
 * Le fournisseur LLM est injectable pour les tests (défaut : getLlm()).
 */

import { z } from "zod";
import { getAssistantLlm, extractJson, type LlmMessage, type LlmProvider, estCreditEpuise } from "@/lib/llm";
import type { AiResponse } from "@/lib/lead-prompt";
import { avecConsigneNonFiable } from "@/lib/securite/non-fiable";

const champNullable = z.string().nullable().default(null);

/** Schéma Zod du contrat AiResponse — source de vérité de la validation. */
export const AiResponseSchema = z.object({
  reply: z.string().min(1),
  fields: z
    .object({
      type_projet: champNullable,
      code_postal: champNullable,
      adresse: champNullable,
      residentiel_commercial: champNullable,
      proprietaire_terrain: champNullable,
      echeancier: champNullable,
      budget_approximatif: champNullable,
    })
    .default({}),
  lead_status: z.enum(["EN_CONVERSATION", "QUALIFIE", "NON_QUALIFIE"]),
  next_action: z.enum(["ASK", "BOOK", "CONFIRM_BOOKING", "DISQUALIFY", "HANDOFF", "END"]),
  creneau_choisi: champNullable,
  handoff_reason: champNullable,
  // Contraintes d'horaire du client. .catch(null) : une préférence mal formée ne doit
  // jamais faire rejeter toute la réponse de l'IA.
  preferences_rdv: z
    .object({
      jours: z.array(z.string()).nullable().default(null),
      jours_exclus: z.array(z.string()).nullable().default(null),
      moments: z.array(z.string()).nullable().default(null),
      dates_exclues: z.array(z.string()).nullable().default(null),
      a_partir_de: z.string().nullable().default(null),
      plages: z
        .array(z.object({ jour: z.string().nullable().default(null), moment: z.string().nullable().default(null) }))
        .nullable()
        .default(null),
    })
    .nullable()
    .optional()
    .catch(null),
});

// Garantie de compilation : le schéma produit exactement le contrat AiResponse.
type AiResponseValidee = z.output<typeof AiResponseSchema>;
const _verifContrat: AiResponse = {} as AiResponseValidee;
void _verifContrat;

const FIELDS_VIDES: AiResponse["fields"] = {
  type_projet: null,
  code_postal: null,
  adresse: null,
  residentiel_commercial: null,
  proprietaire_terrain: null,
  echeancier: null,
  budget_approximatif: null,
};

/**
 * Parse et valide la sortie brute du LLM.
 * - JSON conforme (même entouré de texte/balises) → AiResponse.
 * - Texte brut sans JSON → réponse ASK avec le texte comme reply.
 * - JSON non conforme au contrat → null (l'appelant réessaie).
 */
export function parseAiResponse(raw: string): AiResponse | null {
  const parsed = extractJson<unknown>(raw);
  if (parsed !== null) {
    const result = AiResponseSchema.safeParse(parsed);
    return result.success ? result.data : null;
  }

  // Repli : le modèle a répondu en texte brut — on l'enveloppe en ASK.
  const texte = raw.replace(/```json\s*/gi, "").replace(/```/g, "").trim();
  if (texte && !texte.startsWith("{")) {
    return {
      reply: texte,
      fields: { ...FIELDS_VIDES },
      lead_status: "EN_CONVERSATION",
      next_action: "ASK",
      creneau_choisi: null,
      handoff_reason: null,
    };
  }
  return null;
}

export interface AppelIaOptions {
  system: string;
  messages: LlmMessage[];
  /** Fournisseur injectable pour les tests. Défaut : getAssistantLlm(). */
  llm?: LlmProvider;
  /** Nombre total de tentatives (défaut 3). */
  tentatives?: number;
  temperature?: number;
  maxTokens?: number;
}

/**
 * Appelle le LLM et valide la sortie; réessaie sur erreur ou JSON invalide.
 * Retourne null après épuisement des tentatives — l'appelant déclenche le HANDOFF
 * (via reponseHandoff() ou son propre traitement).
 */
export async function appelerIaAvecRetry(opts: AppelIaOptions): Promise<AiResponse | null> {
  const llm = opts.llm ?? getAssistantLlm();
  const tentatives = opts.tentatives ?? 3;

  for (let tentative = 1; tentative <= tentatives; tentative++) {
    try {
      const raw = await llm.complete({
        // Consigne « donnees_non_fiables » toujours présente (textos et formulaire = données externes).
        system: avecConsigneNonFiable(opts.system),
        messages: opts.messages,
        json: true,
        temperature: opts.temperature ?? 0.3,
        maxTokens: opts.maxTokens ?? 1000,
      });
      const reponse = parseAiResponse(raw);
      if (reponse) return reponse;
      journal.error(`[lead-ai] Sortie IA non conforme (tentative ${tentative}/${tentatives}):`, raw.slice(0, 300));
    } catch (e) {
      journal.error(
        `[lead-ai] Appel IA échoué (tentative ${tentative}/${tentatives}):`,
        estCreditEpuise(e)
          ? "crédit OpenRouter épuisé — la qualification du lead sera transférée à l'équipe (HANDOFF)"
          : (e as Error).message,
      );
    }
  }
  return null;
}

/** Repli HANDOFF déterministe, conforme au contrat, quand l'IA est illisible. */
export function reponseHandoff(raison: string): AiResponse {
  return {
    reply:
      "Merci pour votre message! Je vais vous appeler dans les prochaines 24 heures pour la suite. 😊",
    fields: { ...FIELDS_VIDES },
    lead_status: "EN_CONVERSATION",
    next_action: "HANDOFF",
    creneau_choisi: null,
    handoff_reason: raison,
  };
}
