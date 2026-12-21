import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { decisionDejaRecu, estConflitIdClient, lireIdClient } from "./serveur";

describe("lireIdClient (facultatif)", () => {
  it("absent ou vide = aucun ; UUID ou clé du PAP acceptés", () => {
    expect(lireIdClient(undefined)).toEqual({ ok: true, idClient: null });
    expect(lireIdClient(null)).toEqual({ ok: true, idClient: null });
    expect(lireIdClient("")).toEqual({ ok: true, idClient: null });
    expect(lireIdClient("3f2b8c1e-0d4a-4c55-9b1e-2a7d9e6f0c11")).toEqual({ ok: true, idClient: "3f2b8c1e-0d4a-4c55-9b1e-2a7d9e6f0c11" });
    expect(lireIdClient("abcdEFGH")).toEqual({ ok: true, idClient: "abcdEFGH" });
  });
  it("mal formé = erreur (trop court, trop long, caractères interdits, pas du texte)", () => {
    for (const v of ["abc", "a".repeat(65), "abcd/efgh", "abcd efgh", "abcd'efgh", 12345678, {}]) expect(lireIdClient(v).ok).toBe(false);
  });
});

describe("decisionDejaRecu", () => {
  it("rien = nouveau ; même auteur = déjà reçu ; autre auteur ou inconnu = refus", () => {
    expect(decisionDejaRecu(null, "u1")).toEqual({ etat: "nouveau" });
    expect(decisionDejaRecu({ id: "d1", auteurId: "u1" }, "u1")).toEqual({ etat: "deja", id: "d1" });
    expect(decisionDejaRecu({ id: "d1", auteurId: "u2" }, "u1")).toEqual({ etat: "autre" });
    expect(decisionDejaRecu({ id: "d1", auteurId: null }, "u1")).toEqual({ etat: "autre" });
  });
});

describe("estConflitIdClient", () => {
  const p2002 = (target: unknown) => new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test", meta: { target } });
  it("index unique de l'idClient (liste de champs ou nom d'index)", () => {
    expect(estConflitIdClient(p2002(["organizationId", "idClient"]))).toBe(true);
    expect(estConflitIdClient(p2002("Document_organizationId_idClient_key"))).toBe(true);
  });
  it("autre contrainte, autre code ou autre erreur : non", () => {
    expect(estConflitIdClient(p2002(["organizationId", "numero"]))).toBe(false);
    expect(estConflitIdClient(new Prisma.PrismaClientKnownRequestError("x", { code: "P2025", clientVersion: "test" }))).toBe(false);
    expect(estConflitIdClient(new Error("idClient"))).toBe(false);
  });
});
