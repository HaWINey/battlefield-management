/**
 * L1-01 — envoi de TEST (INTERNE, hors garde) à une adresse tapée à la main : seulement l'utilisateur connecté ou un
 * utilisateur actif de l'organisation active.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ findFirst: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { membership: { findFirst: h.findFirst } } }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org1" }));

import { MESSAGE_DESTINATAIRE_TEST, memeAdresse, refusDestinataireTest } from "./destinataire-test";

beforeEach(() => h.findFirst.mockReset().mockResolvedValue(null));

describe("refusDestinataireTest", () => {
  it("sa propre adresse (casse et espaces ignorés) : permis, sans lecture", async () => {
    expect(memeAdresse(" Admin@Exemple.ca ", "admin@exemple.ca")).toBe(true);
    await expect(refusDestinataireTest(" Admin@Exemple.ca", { email: "admin@exemple.ca" })).resolves.toBeNull();
    expect(h.findFirst).not.toHaveBeenCalled();
  });

  it("utilisateur actif de l'organisation : permis ; la recherche est limitée à l'organisation active", async () => {
    h.findFirst.mockResolvedValue({ id: "m1" });
    await expect(refusDestinataireTest("assistant@exemple.ca", { email: "admin@exemple.ca" })).resolves.toBeNull();
    expect(h.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: "org1", actif: true, user: { active: true, email: { equals: "assistant@exemple.ca", mode: "insensitive" } } },
      }),
    );
  });

  it("toute autre adresse (un client) : refus avec un message clair", async () => {
    await expect(refusDestinataireTest("client@gmail.com", { email: "admin@exemple.ca" })).resolves.toBe(MESSAGE_DESTINATAIRE_TEST);
    await expect(refusDestinataireTest("client@gmail.com", {})).resolves.toBe(MESSAGE_DESTINATAIRE_TEST);
    await expect(refusDestinataireTest("  ", { email: null })).resolves.toBe(MESSAGE_DESTINATAIRE_TEST);
  });
});
