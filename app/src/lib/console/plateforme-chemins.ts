/**
 * Chemins permis au compte de la PLATEFORME (session sans organisation, `plateforme: true`) — module pur, compatible Edge
 * (middleware). « permis » : servi ; « refuse » : API refusée (403) ; « renvoi » : page renvoyée vers /admin.
 */
const PAGES = [
  "/admin/entreprises", "/admin/inscriptions", "/admin/annonces", "/admin/conformite", "/admin/plateforme", "/admin/courriel",
  "/admin/comptes", "/admin/organisations", "/admin/plans", "/admin/acces", "/admin/retroaction",
];
const API = ["/api/auth/", "/api/plateforme/", "/api/session/fin"];
/** Connexions OAuth d'une ENTREPRISE (Meta, Google Ads) : sans objet pour le compte de la plateforme. */
const API_REFUSEES = ["/api/auth/meta", "/api/auth/google-ads"];

export type DecisionPlateforme = "permis" | "refuse" | "renvoi";

export function decisionPlateforme(chemin: string): DecisionPlateforme {
  if (chemin === "/admin" || chemin === "/securite") return "permis";
  if (PAGES.some((p) => chemin === p || chemin.startsWith(p + "/"))) return "permis";
  if (chemin.startsWith("/api/")) {
    if (API_REFUSEES.some((p) => chemin === p || chemin.startsWith(p + "/"))) return "refuse";
    return API.some((p) => chemin.startsWith(p)) ? "permis" : "refuse";
  }
  if (/\.[^/]+$/.test(chemin)) return "permis"; // ressources statiques
  return "renvoi";
}
