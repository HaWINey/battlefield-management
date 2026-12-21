/**
 * VERROU N° 1 du portail des sous-traitants (lu par le middleware, donc compatible Edge : aucun import).
 *
 * Un compte SOUS_TRAITANT n'a PAS plus de droits qu'un visiteur anonyme, sauf le portail.
 * C'est une LISTE BLANCHE : toute adresse qui n'y est pas est refusée (API → 403) ou renvoyée
 * vers /portail (page). Une nouvelle page ou route du CRM est donc refusée d'office.
 */

export type DecisionSousTraitant = "permis" | "vers-portail" | "refuse";

/** Pages publiques (liens signés, pages légales) : un anonyme y a déjà accès. */
const PAGES_PUBLIQUES_PREFIXES = [
  "/soumission/",
  "/partage/",
  "/partenaire/",
  "/sous-traitant/",
  "/conception/",
  "/infolettre/",
  "/fournisseur/",
  "/.well-known/",
  "/portail-activation/",
] as const;
const PAGES_PUBLIQUES = new Set(["/", "/confidentialite", "/conditions"]);

export function estPagePublique(chemin: string): boolean {
  return PAGES_PUBLIQUES.has(chemin) || PAGES_PUBLIQUES_PREFIXES.some((p) => chemin.startsWith(p));
}

const estPortail = (c: string) => c === "/portail" || c.startsWith("/portail/");

/** Ressource statique du dossier public (logo, polices, service worker…) : pas une route du CRM. */
const estRessource = (c: string) => /\.[a-z0-9]{1,8}$/i.test(c);

export function decisionSousTraitant(chemin: string): DecisionSousTraitant {
  // Les API : seulement celles du portail et de l'authentification (déconnexion, session).
  if (chemin === "/api" || chemin.startsWith("/api/")) {
    if (chemin.startsWith("/api/portail/") || chemin.startsWith("/api/auth/")) return "permis";
    // Fichiers PUBLICS de l'image de marque (logo, polices du thème — module 13 §7).
    if (chemin.startsWith("/api/marque/")) return "permis";
    return "refuse";
  }
  if (estPortail(chemin)) return "permis";
  if (estPagePublique(chemin)) return "permis";
  // Une ressource statique est servie avant toute page ; une PAGE du CRM au nom pointé
  // (ex. /projets/x.pdf) est de toute façon refusée par le verrou n° 2 (gabarit du CRM).
  if (estRessource(chemin)) return "permis";
  return "vers-portail";
}

/** Lu par le middleware (Edge : pas d'accès à la base) → texte sans nom d'entreprise. */
export const MESSAGE_REFUS_API = "Accès réservé à l'équipe de l'entreprise.";
