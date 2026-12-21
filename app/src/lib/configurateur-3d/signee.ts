/**
 * Version signée du configurateur (I1) — code PUR, partagé par le serveur (serveur/signature.ts) et l'éditeur.
 */

export interface EnvoiChoix { id: string; createdAt: Date; traiteLe: Date | null }

/** Envoi du client à figer : le plus récent déjà appliqué par l'équipe, sinon le plus récent. null = aucun envoi. */
export function envoiAFiger<T extends EnvoiChoix>(envois: T[]): T | null {
  const tries = [...envois].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return tries.find((e) => e.traiteLe) ?? tries[0] ?? null;
}

/** Statut d'une version par rapport à la signature : « signée », « après signature » ou rien. */
export function etatVersion(version: number, versionSignee: number | null): "signee" | "apres-signature" | null {
  if (versionSignee == null) return null;
  return version === versionSignee ? "signee" : version > versionSignee ? "apres-signature" : null;
}

/** Libellé du lien (« Conception 3D de référence (version 7) »). */
export const libelleConceptionSignee = (version: number) => `Conception 3D de référence (version ${version})`;


// ── Référence après avenant (I6) ─────────────────────────────────────────────
// Une ligne ConfigurateurSignature vient d'une soumission signée (quoteId) OU d'un avenant accepté (changeOrderId).
// Clé du lien public /conception/signee/<clé>/<sig> : l'id de la soumission (liens déjà envoyés inchangés), ou
// « avenant_<id de l'avenant> » (un id de soumission, cuid, ne commence jamais par ce préfixe).
export const PREFIXE_AVENANT = "avenant_";
export const cleAvenant = (changeOrderId: string) => `${PREFIXE_AVENANT}${changeOrderId}`;
/** Identifiant de l'avenant d'une clé « avenant_… » (null = clé d'une soumission). */
export const avenantDeCle = (cle: string): string | null => (cle.startsWith(PREFIXE_AVENANT) ? cle.slice(PREFIXE_AVENANT.length) || null : null);
/** Clé du lien d'une ligne (soumission, sinon avenant). */
export const cleDeLigne = (s: { quoteId: string | null; changeOrderId: string | null; id: string }) => s.quoteId ?? (s.changeOrderId ? cleAvenant(s.changeOrderId) : s.id);
/** Recherche de la ligne d'une clé (colonne unique). */
export const ouDeCle = (cle: string): { quoteId: string } | { changeOrderId: string } => {
  const av = avenantDeCle(cle);
  return av ? { changeOrderId: av } : { quoteId: cle };
};
/** Libellé de la source d'une référence : « soumission SOU-… » ou « avenant AV-… ». */
export const sourceReference = (cle: string, numero: string | null) => (numero ? `${avenantDeCle(cle) ? "avenant" : "soumission"} ${numero}` : null);
