import { describe, expect, it } from "vitest";
import { decisionPlateforme } from "./plateforme-chemins";

describe("compte de la plateforme : chemins", () => {
  it("console, 2FA et API de la plateforme permises", () => {
    for (const c of ["/admin", "/admin/comptes", "/admin/entreprises/org_x", "/admin/courriel", "/securite", "/api/auth/session", "/api/plateforme/support/fin", "/api/session/fin"]) expect(decisionPlateforme(c)).toBe("permis");
    for (const c of ["/api/auth/meta", "/api/auth/google-ads/callback"]) expect(decisionPlateforme(c)).toBe("refuse");
  });
  it("CRM d'une entreprise : pages renvoyées vers /admin, API refusées", () => {
    for (const c of ["/dashboard", "/clients", "/admin/utilisateurs", "/admin/entreprise", "/admin/gmail", "/login"]) expect(decisionPlateforme(c)).toBe("renvoi");
    for (const c of ["/api/files-raw/x.pdf", "/api/mcp", "/api/chat/canaux"]) expect(decisionPlateforme(c)).toBe("refuse");
  });
  it("un préfixe ne laisse pas passer un chemin voisin", () => {
    expect(decisionPlateforme("/admin/comptes-bidon")).toBe("renvoi");
    expect(decisionPlateforme("/administration")).toBe("renvoi");
  });
});
