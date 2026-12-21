import { describe, expect, it } from "vitest";
import { ecritureAnonymeRefusee } from "./ecriture-anonyme";

describe("ecritureAnonymeRefusee", () => {
  it("refuse un POST anonyme vers /partage et toute page non listée", () => {
    for (const c of ["/partage/x", "/partage/a.b", "/", "/soumission/a/b", "/dashboard", "/projets/a", "/%70artage/x", "/conditions", "/oauth/authorize", "/login/x", "/portail", "/portail/projets/a", "/invitation", "/invitations/x", "/v", "/vendeurs/x"]) {
      expect(ecritureAnonymeRefusee("POST", c), c).toBe(true);
    }
    expect(ecritureAnonymeRefusee("PUT", "/partage/x")).toBe(true);
    expect(ecritureAnonymeRefusee("delete", "/partage/x")).toBe(true);
  });
  it("laisse les lectures, /api et les pages publiques à actions signées", () => {
    expect(ecritureAnonymeRefusee("GET", "/partage/x")).toBe(false);
    expect(ecritureAnonymeRefusee("HEAD", "/partage/x")).toBe(false);
    for (const c of ["/api/public/soumission/a/b/signer", "/api/sous-traitant/tarifs", "/api/auth/callback/credentials", "/login",
      "/fournisseur/prix/a/b", "/infolettre/bloquer/a/b", "/infolettre/desabonner/t/a/b", "/partenaire/a/b/desabonner",
      "/partenaire/entente/envoyer/a/b", "/sous-traitant/a/b/desabonner", "/portail-activation/jeton", "/invitation/jeton", "/v/jean-tremblay"]) {
      expect(ecritureAnonymeRefusee("POST", c), c).toBe(false);
    }
  });
});
