import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ statut: "ACTIVE" as string | null, appels: 0 }));
vi.mock("@/lib/prisma", () => ({
  prisma: { organization: { findUnique: async () => { h.appels++; return h.statut ? { statut: h.statut } : null; } } },
}));
const s = await import("./statut");

describe("statut d'une entreprise (module 13 R15/R17)", () => {
  it("SUSPENDUE et FERMEE bloquent ; ESSAI et ACTIVE non", () => {
    expect(s.estStatutBloque("SUSPENDUE")).toBe(true);
    expect(s.estStatutBloque("FERMEE")).toBe(true);
    expect(s.estStatutBloque("ESSAI")).toBe(false);
    expect(s.estStatutBloque("ACTIVE")).toBe(false);
    expect(s.estStatutBloque(null)).toBe(false);
  });
  it("l'opératrice (Exemple) : jamais bloquée, AUCUNE requête", async () => {
    h.appels = 0;
    h.statut = "SUSPENDUE";
    expect(await s.organisationDisponible("org_principale")).toBe(true);
    await expect(s.exigerOrganisationDisponible("org_principale")).resolves.toBeUndefined();
    expect(await s.statutOrganisation("org_principale")).toBe("ACTIVE");
    expect(h.appels).toBe(0);
  });
  it("cache de 30 s, vidé au changement de statut", async () => {
    s.viderCacheStatut();
    h.appels = 0;
    h.statut = "ACTIVE";
    expect(await s.organisationDisponible("org_b")).toBe(true);
    h.statut = "SUSPENDUE";
    expect(await s.organisationDisponible("org_b")).toBe(true);
    expect(h.appels).toBe(1);
    s.viderCacheStatut("org_b");
    expect(await s.organisationDisponible("org_b")).toBe(false);
    await expect(s.exigerOrganisationDisponible("org_b")).rejects.toBeInstanceOf(s.OrganisationIndisponible);
  });
  it("réponse publique : 503, aucun détail", async () => {
    const r = s.reponseIndisponible();
    expect(r.status).toBe(503);
    expect(await r.text()).toBe(s.MESSAGE_INDISPONIBLE);
    expect(s.resultatIndisponible()).toEqual({ ok: false, error: s.MESSAGE_INDISPONIBLE });
  });
});
