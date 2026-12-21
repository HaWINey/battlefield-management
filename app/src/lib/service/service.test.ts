import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: vi.fn() }));
vi.mock("@/lib/accounting/posting", () => ({ nextSequence: vi.fn() }));
vi.mock("./garantie", () => ({ detecterGarantie: vi.fn() }));
import { anneeService } from "./service";

describe("numéro SAV- : année de Québec", () => {
  it("31 décembre à 20 h à Québec (1er janvier 01 h UTC) → année courante", () => {
    expect(anneeService(new Date("2027-01-01T01:00:00Z"))).toBe(2026);
  });
  it("1er janvier à 00 h 30 à Québec → nouvelle année", () => {
    expect(anneeService(new Date("2027-01-01T05:30:00Z"))).toBe(2027);
  });
});
