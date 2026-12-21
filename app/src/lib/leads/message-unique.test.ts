import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { estProviderIdDejaEnregistre, siMessageNouveau } from "./message-unique";

const p2002 = (target: unknown) => new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "5.22.0", meta: { target } });

describe("L2B-49 — LeadMessage.providerId unique", () => {
  it("reconnaît le doublon de providerId (liste de champs ou nom d'index)", () => {
    expect(estProviderIdDejaEnregistre(p2002(["providerId"]))).toBe(true);
    expect(estProviderIdDejaEnregistre(p2002("LeadMessage_providerId_key"))).toBe(true);
    expect(estProviderIdDejaEnregistre(p2002(["organizationId", "numero"]))).toBe(false);
    expect(estProviderIdDejaEnregistre(new Error("autre"))).toBe(false);
  });

  it("siMessageNouveau : true si écrit, false si déjà enregistré, toute autre erreur remonte", async () => {
    expect(await siMessageNouveau(Promise.resolve({ id: "m1" }), "test")).toBe(true);
    expect(await siMessageNouveau(Promise.reject(p2002(["providerId"])), "test")).toBe(false);
    await expect(siMessageNouveau(Promise.reject(new Error("panne")), "test")).rejects.toThrow("panne");
  });
});
