import { describe, expect, it } from "vitest";
import { injecterOrganisation, ContexteOrganisationManquant } from "./contexte";

describe("R12 — contexte d'organisation", () => {
  it("R12 — requête sur un modèle scopé sans contexte → exception", () => {
    expect(() => injecterOrganisation("findMany", {}, null, "FeatureFlag")).toThrow(ContexteOrganisationManquant);
    expect(() => injecterOrganisation("create", { data: {} }, "", "FeatureFlag")).toThrow(ContexteOrganisationManquant);
  });
  it("R12 — where et data reçoivent organizationId (lecture, écriture, upsert, createMany)", () => {
    expect(injecterOrganisation("findMany", { where: { actif: true } }, "o1")).toEqual({ where: { actif: true, organizationId: "o1" } });
    expect(injecterOrganisation("create", { data: { cle: "x" } }, "o1")).toEqual({ data: { cle: "x", organizationId: "o1" } });
    expect(injecterOrganisation("createMany", { data: [{ cle: "a" }, { cle: "b" }] }, "o1").data).toEqual([{ cle: "a", organizationId: "o1" }, { cle: "b", organizationId: "o1" }]);
    const u = injecterOrganisation("upsert", { where: { id: "1" }, create: { cle: "x" }, update: {} }, "o1");
    expect(u.where).toEqual({ id: "1", organizationId: "o1" });
    expect(u.create).toEqual({ cle: "x", organizationId: "o1" });
  });
  it("R12 — un organizationId fourni par l'appelant est écrasé par le contexte", () => {
    expect(injecterOrganisation("findMany", { where: { organizationId: "autre" } }, "o1")).toEqual({ where: { organizationId: "o1" } });
  });
});
