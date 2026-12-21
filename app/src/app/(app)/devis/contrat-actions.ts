"use server";
/**
 * Plan 22 — onglet « Contrat » de la fiche soumission : clauses, garantie, validation. Chaque action a son entrée dans
 * le connecteur (lib/mcp/pont/modules/contrat.ts).
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { choisirClause, corrigerContrat, demanderSuggestionsIa, modifierGaranties, validerContrat, type LigneSaisie } from "@/lib/contrat/service";
import type { CorrectionsContrat } from "@/lib/contrat/types";
import { recordAudit } from "@/lib/audit";

const ROLES = ["ADMIN", "OFFICE"] as const;
const rafraichir = (quoteId: string) => revalidatePath(`/devis/${quoteId}`);

/** Active (true) ou retire (false) une clause facultative ; null = revenir à la règle. */
export const contratChoisirClause = action({ nom: "contrat.choisirClause", roles: [...ROLES] }, () => async (user, quoteId: string, code: string, inclure: boolean | null) => {
  const r = await choisirClause(user, quoteId, code, inclure);
  rafraichir(quoteId);
  return r;
});

/** Précisions de l'équipe : année de construction, copropriété, construction neuve, durée en jours ouvrables. */
export const contratCorriger = action({ nom: "contrat.corriger", roles: [...ROLES] }, () => async (user, quoteId: string, corrections: CorrectionsContrat) => {
  const { anneeConstruction, copropriete, constructionNeuve, dureeJours } = corrections ?? {};
  const r = await corrigerContrat(user, quoteId, { anneeConstruction, copropriete, constructionNeuve, dureeJours });
  rafraichir(quoteId);
  return r;
});

/** Remplace les lignes de garantie d'une soumission non signée (ajout, retrait, fusion, confirmation). */
export const contratModifierGaranties = action({ nom: "contrat.modifierGaranties", roles: [...ROLES] }, () => async (user, quoteId: string, lignes: LigneSaisie[]) => {
  const r = await modifierGaranties(user, quoteId, Array.isArray(lignes) ? lignes : []);
  rafraichir(quoteId);
  return r;
});

/** Valide le contrat et la garantie pour la version courante de la soumission (exigé avant l'envoi). */
export const contratValider = action({ nom: "contrat.valider", roles: [...ROLES] }, () => async (user, quoteId: string) => {
  const r = await validerContrat(user, quoteId);
  rafraichir(quoteId);
  return r;
});

/** Demande des suggestions IA de clauses (drapeau « contrat_ia ») : affichées à part, jamais appliquées d'office. */
export const contratSuggestionsIa = action({ nom: "contrat.suggestionsIa", roles: [...ROLES] }, () => async (user, quoteId: string) => {
  const r = await demanderSuggestionsIa(user, quoteId);
  rafraichir(quoteId);
  return r.ok ? { ok: true } : r;
});

/**
 * Envoie au client son certificat de garantie DATÉ (généré quand le projet est passé à « terminé »). Courriel
 * transactionnel sans montant. Par le connecteur et à la fin d'un projet : toujours après l'approbation de l'admin.
 */
export const contratEnvoyerCertificat = action({ nom: "contrat.envoyerCertificat", roles: ["ADMIN"] }, () => async (user, quoteId: string) => {
  const { envoyerCertificat } = await import("@/lib/contrat/certificat");
  const r = await envoyerCertificat(quoteId);
  if (!r.ok) return r;
  await recordAudit({ entityType: "QUOTE", entityId: quoteId, action: "UPDATE", user, summary: `Certificat de garantie envoyé au client (${r.a})` });
  rafraichir(quoteId);
  return { ok: true };
});
