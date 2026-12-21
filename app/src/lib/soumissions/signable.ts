/**
 * Lot 1 (L1-04) : une soumission se signe-t-elle en ligne ? Règle UNIQUE, appelée par la route de signature
 * (api/public/soumission/[id]/[sig]/signer) ET par la page publique (app/soumission/[id]/[sig]) : la page montre un
 * bandeau au lieu du formulaire exactement quand la route refuserait.
 *
 * - BROUILLON : jamais (le lien d'un brouillon peut avoir circulé : aperçu, get_quote).
 * - REFUSE, brouillon annulé : jamais (FERMEE) ; EXPIRE ou date de validité passée (fin de journée, heure de Québec) : EXPIREE.
 * - Contrat (plan 22) « à valider » : refusé, SAUF soumission créée avant la mise en ligne du plan 22 et déjà sortie du
 *   brouillon (décision D-L1-c, choix prudent : un lien déjà chez un client continue de marcher, signature comme avant).
 * - Contrat « à revalider » (soumission changée depuis la validation) ou données manquantes : refusé.
 * - Organisation sans contrat (contrat null) : signature comme avant.
 *
 * Partie pure (testée) + `chargerEtatSignable` (lit le contrat).
 */
import { instantQuebec } from "@/lib/fuseau-quebec";
import type { StatutContrat } from "@/lib/contrat/empreinte";
import type { EtatContrat } from "@/lib/contrat/service";

/** Mise en ligne du plan 22 (contrat + garantie) : historique 2026-12-01. */
export const DEBUT_PLAN_22 = new Date("2026-12-01T15:45:00Z");

export type RaisonNonSignable = "SIGNEE" | "BROUILLON" | "FERMEE" | "EXPIREE" | "CONTRAT_A_FAIRE" | "CONTRAT_A_REVALIDER";

export interface QuotePourSignature {
  status: string;
  signedAt: Date | null;
  brouillonAnnuleLe: Date | null;
  dateValidite: Date | null;
  createdAt: Date;
}

/** Contrat de la soumission tel que chargé (null = organisation sans contrat). */
export interface ContratPourSignable {
  statut: StatutContrat;
  signee: boolean;
  manquants: string[];
}

export type EtatSignable = { ok: true } | { ok: false; raison: RaisonNonSignable };

/** Fin (exclue) du jour de validité : minuit suivant, heure de Québec. `dateValidite` est stockée à minuit UTC du jour. */
export function finDeValidite(dateValidite: Date): Date {
  return instantQuebec(dateValidite.getUTCFullYear(), dateValidite.getUTCMonth() + 1, dateValidite.getUTCDate() + 1, 0, 0);
}

export function etatSignable(q: QuotePourSignature, contrat: ContratPourSignable | null, maintenant: Date = new Date()): EtatSignable {
  if (q.signedAt) return { ok: false, raison: "SIGNEE" };
  if (q.brouillonAnnuleLe || q.status === "REFUSE") return { ok: false, raison: "FERMEE" };
  if (q.status === "EXPIRE") return { ok: false, raison: "EXPIREE" };
  if (q.dateValidite && finDeValidite(q.dateValidite).getTime() <= maintenant.getTime()) return { ok: false, raison: "EXPIREE" };
  if (q.status === "BROUILLON") return { ok: false, raison: "BROUILLON" };
  if (!contrat || contrat.signee) return { ok: true };
  if (contrat.statut === "A_FAIRE") {
    return q.createdAt.getTime() < DEBUT_PLAN_22.getTime() ? { ok: true } : { ok: false, raison: "CONTRAT_A_FAIRE" };
  }
  if (contrat.statut === "A_REVALIDER" || contrat.manquants.length > 0) return { ok: false, raison: "CONTRAT_A_REVALIDER" };
  return { ok: true };
}

/** Texte montré au client (page publique et réponse de la route). Jamais de détail interne. */
export function messageNonSignable(raison: RaisonNonSignable): string {
  switch (raison) {
    case "SIGNEE":
      return "Cette soumission est déjà signée.";
    case "FERMEE":
    case "EXPIREE":
      return "Cette soumission n'est plus valide : contactez-nous pour une version à jour.";
    case "CONTRAT_A_REVALIDER":
      return "Cette soumission est en cours de mise à jour. Nous vous avisons dès qu'elle est prête à signer.";
    case "BROUILLON":
    case "CONTRAT_A_FAIRE":
      return "Cette soumission n'est pas encore prête à être signée. Appelez-nous si vous l'attendiez.";
  }
}

/** Code HTTP de la route de signature pour chaque raison. */
export function codeNonSignable(raison: RaisonNonSignable): number {
  return raison === "FERMEE" || raison === "EXPIREE" ? 410 : 409;
}

/**
 * État + contrat de la soumission (page et route). Le contrat n'est renvoyé, prêt à montrer, que s'il est validé et
 * complet (même règle que `contratPourSignature`) ; une soumission d'avant le plan 22 sans contrat validé signe sans contrat.
 * Une erreur de chargement du contrat REMONTE (jamais de formulaire ni de signature sans contrat par accident).
 */
export async function chargerEtatSignable(
  quote: QuotePourSignature & { id: string },
  maintenant: Date = new Date(),
): Promise<{ etat: EtatSignable; contrat: EtatContrat | null }> {
  if (quote.signedAt) return { etat: { ok: false, raison: "SIGNEE" }, contrat: null };
  const { chargerContrat } = await import("@/lib/contrat/service");
  const c = await chargerContrat(quote.id);
  const etat = etatSignable(quote, c, maintenant);
  const pret = !!c && !c.signee && c.statut === "VALIDE" && c.manquants.length === 0;
  return { etat, contrat: etat.ok && pret ? c : null };
}
