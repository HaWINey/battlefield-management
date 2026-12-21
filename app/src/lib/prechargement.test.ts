import { describe, expect, it } from "vitest";
import { cibleDeNavigation, cibleDePrechargement } from "./prechargement";

const lien = (href: string | null, attrs: Record<string, string> = {}) => ({
  getAttribute: (n: string) => (n === "href" ? href : (attrs[n] ?? null)),
  hasAttribute: (n: string) => n in attrs,
});
const ici = { origin: "https://crm.example.com", pathname: "/dashboard", search: "" };

describe("préchargement à l'intention : quels liens", () => {
  it("pages internes : chemin + requête", () => {
    expect(cibleDePrechargement(lien("/clients?tab=leads"), ici)).toBe("/clients?tab=leads");
    expect(cibleDePrechargement(lien("https://crm.example.com/projets/abc"), ici)).toBe("/projets/abc");
  });
  it("jamais : externe, API, fichier, nouvel onglet, téléchargement, page courante, ancre, /demarrage, /reglages", () => {
    for (const h of ["https://exemple.com/x", "/api/pastilles", "/api/files-raw/a.pdf", "/uploads/plan.pdf", "#haut", "/dashboard", "/demarrage", "/reglages/compte", "/login"]) {
      expect(cibleDePrechargement(lien(h), ici), h).toBeNull();
    }
    expect(cibleDePrechargement(lien("/projets", { target: "_blank" }), ici)).toBeNull();
    expect(cibleDePrechargement(lien("/projets", { download: "" }), ici)).toBeNull();
    expect(cibleDePrechargement(lien("/projets", { "data-sans-prechargement": "" }), ici)).toBeNull();
    expect(cibleDePrechargement(null, ici)).toBeNull();
    expect(cibleDePrechargement(lien(null), ici)).toBeNull();
  });
});

describe("barre de navigation : quelles navigations", () => {
  it("interne, y compris /reglages (fenêtre) : chemin + requête", () => {
    expect(cibleDeNavigation(lien("/clients?tab=leads"), ici)).toBe("/clients?tab=leads");
    expect(cibleDeNavigation(lien("/reglages/compte"), ici)).toBe("/reglages/compte");
  });
  it("jamais : externe, nouvel onglet, téléchargement, ancre, page courante", () => {
    for (const h of ["https://exemple.com/x", "#haut", "/dashboard"]) expect(cibleDeNavigation(lien(h), ici), h).toBeNull();
    expect(cibleDeNavigation(lien("/projets", { target: "_blank" }), ici)).toBeNull();
    expect(cibleDeNavigation(lien("/projets", { download: "" }), ici)).toBeNull();
    expect(cibleDeNavigation(null, ici)).toBeNull();
  });
});
