import { describe, expect, it } from "vitest";
import { Prisma, PrismaClient } from "@prisma/client";
import { ORG_SCOPED_MODELS, ContexteOrganisationManquant, contextePresent, verifierContexte } from "./modeles";
import { HORS_ORGANISATION, LOTS_A_FAIRE, LOTS_FAITS } from "./lots";

/**
 * Étape 7 R2 — test GÉNÉRÉ depuis le DMMF Prisma (aucune base) : chaque modèle scopé refuse une
 * requête sans organisation, et tout modèle qui porte organizationId est scopé (ou en liste blanche).
 */
const modeles = Prisma.dmmf.datamodel.models;
const avecOrganisation = modeles.filter((m) => m.fields.some((f) => f.name === "organizationId" && f.kind === "scalar")).map((m) => m.name);
const scopes = ORG_SCOPED_MODELS as readonly string[];
const delegue = (nom: string) => nom.charAt(0).toLowerCase() + nom.slice(1);

describe("R2 — modèles scopés par organisation (DMMF)", () => {
  it("R2 — tout modèle du DMMF qui porte organizationId est dans ORG_SCOPED_MODELS (sauf liste blanche)", () => {
    const oublies = avecOrganisation.filter((m) => !scopes.includes(m) && !(m in HORS_ORGANISATION));
    expect(oublies).toEqual([]);
  });

  it("R2 — chaque modèle de ORG_SCOPED_MODELS existe et porte organizationId", () => {
    expect(scopes.filter((m) => !avecOrganisation.includes(m))).toEqual([]);
  });

  it("R2 — chaque modèle du schéma est scopé, hors organisation ou dans un lot à faire (une seule fois)", () => {
    const places = [...scopes, ...Object.keys(HORS_ORGANISATION).filter((m) => !scopes.includes(m)), ...LOTS_A_FAIRE.flatMap((l) => l.modeles)];
    expect(modeles.map((m) => m.name).filter((m) => !places.includes(m))).toEqual([]);
    expect(places.filter((m, i) => places.indexOf(m) !== i)).toEqual([]);
    // Un lot fait = tous ses modèles scopés.
    expect(LOTS_FAITS.flatMap((l) => l.modeles).filter((m) => !scopes.includes(m))).toEqual([]);
  });

  describe.each(scopes.map((m) => [m]))("R2 — %s sans organisation", (modele) => {
    it.each(["findMany", "findFirst", "findUnique", "count", "aggregate", "groupBy", "update", "updateMany", "delete", "deleteMany", "upsert", "create", "createMany", "inconnue"])(
      "R2 — %s sans organizationId → ContexteOrganisationManquant",
      (op) => {
        expect(() => verifierContexte(modele, op, op.startsWith("create") ? { data: { id: "x" } } : { where: { id: "x" } })).toThrow(ContexteOrganisationManquant);
        expect(() => verifierContexte(modele, op, undefined)).toThrow(ContexteOrganisationManquant);
      },
    );
    it("R2 — avec organizationId explicite → accepté", () => {
      expect(() => verifierContexte(modele, "findMany", { where: { organizationId: "o1" } })).not.toThrow();
      expect(() => verifierContexte(modele, "create", { data: { organizationId: "o1" } })).not.toThrow();
      expect(() => verifierContexte(modele, "createMany", { data: [{ organizationId: "o1" }] })).not.toThrow();
      expect(() => verifierContexte(modele, "upsert", { where: { organizationId: "o1" }, create: { organizationId: "o1" }, update: {} })).not.toThrow();
    });
  });

  it("R2 — AccountTemplate (T7.9) : modèle de la plateforme, en liste blanche, sans organizationId", () => {
    expect(modeles.some((m) => m.name === "AccountTemplate")).toBe(true);
    expect(avecOrganisation).not.toContain("AccountTemplate");
    expect(scopes).not.toContain("AccountTemplate");
    expect(HORS_ORGANISATION.AccountTemplate).toBeTruthy();
    expect(() => verifierContexte("AccountTemplate", "findMany", {})).not.toThrow();
  });

  it("R2 — un modèle non scopé passe sans organisation", () => {
    expect(() => verifierContexte("User", "findMany", {})).not.toThrow();
    expect(() => verifierContexte(undefined, "$executeRaw", {})).not.toThrow();
  });

  it("R2 — cas limites : organisation vide, createMany partiel, upsert sans create", () => {
    expect(contextePresent("findMany", { where: { organizationId: "" } })).toBe(false);
    expect(contextePresent("findMany", { where: { organizationId: { in: ["a", "b"] } } })).toBe(false);
    expect(contextePresent("createMany", { data: [{ organizationId: "o1" }, { cle: "x" }] })).toBe(false);
    expect(contextePresent("upsert", { where: { organizationId: "o1" }, create: {} })).toBe(false);
  });
});

/**
 * Même garde, par le VRAI client de lib/prisma (middleware $use), sans base : la base visée n'existe
 * pas, donc seule la garde peut répondre ContexteOrganisationManquant (avant tout SQL).
 */
describe("R2 — garde du client Prisma (sans base)", async () => {
  process.env.DATABASE_URL = "postgresql://aucun:aucun@127.0.0.1:1/aucune?connect_timeout=1";
  const { prisma } = await import("@/lib/prisma");
  const client = prisma as unknown as Record<string, Record<string, (a?: unknown) => Promise<unknown>>>;
  it.each(scopes.map((m) => [m]))("R2 — %s : findMany / count / create sans organisation → ContexteOrganisationManquant", async (modele) => {
    const d = client[delegue(modele)];
    await expect(d.findMany()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(d.count()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(d.create({ data: {} })).rejects.toBeInstanceOf(ContexteOrganisationManquant);
  });
  it("R2 — le client de lib/prisma est bien un PrismaClient", () => {
    expect(prisma).toBeInstanceOf(PrismaClient);
  });
});
