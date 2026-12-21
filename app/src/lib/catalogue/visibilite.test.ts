import { describe, expect, it } from "vitest";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { filtreCatalogueOrg } from "./visibilite";

describe("visibilité du catalogue (L2A-43)", () => {
  it("opératrice : tout le catalogue commun", () => {
    expect(filtreCatalogueOrg(ORG_OPERATEUR_ID, ["v1"])).toEqual({});
  });
  it("autre entreprise : seulement les produits de ses fournisseurs (jamais les prix de compte pro de Exemple)", () => {
    expect(filtreCatalogueOrg("autre-org", ["v9"])).toEqual({ vendorId: { in: ["v9"] } });
    expect(filtreCatalogueOrg("autre-org", [])).toEqual({ vendorId: { in: [] } });
  });
});
