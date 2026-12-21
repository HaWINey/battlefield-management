import { describe, expect, it } from "vitest";
import { decisionSousTraitant } from "./chemins";

describe("verrou n° 1 — liste blanche d'un compte sous-traitant", () => {
  it.each([
    "/portail",
    "/portail/projets/abc",
    "/api/portail/fichiers/abc",
    "/api/portail/photos",
    "/api/auth/session",
    "/api/auth/signout",
    "/portail-activation/jeton",
    "/",
    "/logo.png",
    "/api/marque/org_principale/logo",
  ])("permis : %s", (c) => expect(decisionSousTraitant(c)).toBe("permis"));

  it.each([
    "/api/export/devis/x",
    "/api/export/facture/x",
    "/api/files/x",
    "/api/files-raw/x.jpg", // nom pointé sous /api : JAMAIS traité comme ressource statique
    "/api/fichiers/apercu/x",
    "/api/search",
    "/api/mcp",
    "/api/upload",
    "/api/chat/flux",
    "/api/worker/jobs",
    "/api/public/soumission/x/y",
    "/api/portailx",
    "/api/marquex/logo",
    "/api",
  ])("API refusée : %s", (c) => expect(decisionSousTraitant(c)).toBe("refuse"));

  it.each([
    "/dashboard",
    "/projets/x",
    "/clients",
    "/estimations/bibliotheque",
    "/sous-traitants",
    "/comptabilite",
    "/documents",
    "/login",
    "/portailx",
    "/portail-autre",
    "/nouvelle-page-du-crm",
  ])("page du CRM → renvoyé au portail : %s", (c) => expect(decisionSousTraitant(c)).toBe("vers-portail"));
});
