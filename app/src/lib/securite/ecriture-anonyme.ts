/**
 * Écriture ANONYME vers une page (≠ /api) : refusée par défaut.
 *
 * Pourquoi : chaque page embarque des actions serveur appelables par POST (en-tête `Next-Action`,
 * ou formulaire multipart / urlencoded portant `$ACTION_ID_…` / `$ACTION_REF_…`, sans en-tête).
 * La fonction INTÉRIEURE passée à `action({ roles }, fn)` est enregistrée comme action à part :
 * elle ne vérifie aucun rôle. La page publique /partage/[jeton] en embarquait 11 (Fichiers :
 * supprimer, déplacer, renommer, partager…) → joignables sans connexion. Constat du 2026-11-10.
 *
 * Règle : un visiteur SANS session ne peut envoyer qu'un GET/HEAD/OPTIONS à une page, sauf sur
 * les pages publiques dont les actions sont autonomes et protégées par un lien signé (HMAC).
 * Les routes /api gardent leur propre contrôle (aucune action serveur n'y est joignable).
 * Liste vérifiée sur le manifeste des actions de l'image (server-reference-manifest.json).
 */
const LECTURE = new Set(["GET", "HEAD", "OPTIONS"]);

/** Pages publiques qui ont des actions LÉGITIMES pour un visiteur sans session. */
// /invitation/ : le propriétaire invité d'une nouvelle entreprise choisit son mot de passe (jeton à usage unique, T13.5).
// /v/ : carte d'affaires QR des vendeurs porte-à-porte (demande d'estimation : anti-robot + limites, plan 18 T7.3).
const PAGES_A_ACTIONS_PUBLIQUES = ["/fournisseur/", "/infolettre/", "/partenaire/", "/sous-traitant/", "/invitation/", "/v/"];

export function ecritureAnonymeRefusee(methode: string, chemin: string): boolean {
  if (LECTURE.has(methode.toUpperCase())) return false;
  if (chemin === "/api" || chemin.startsWith("/api/")) return false;
  if (chemin === "/login") return false;
  // Activation d'un compte du portail des sous-traitants (jeton à usage unique, avant connexion).
  if (chemin.startsWith("/portail-activation/")) return false;
  if (PAGES_A_ACTIONS_PUBLIQUES.some((p) => chemin.startsWith(p))) return false;
  return true;
}
