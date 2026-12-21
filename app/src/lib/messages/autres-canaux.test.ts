import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FilAutre } from "./sources/commun";

const { sociaux, partenaires, sousTraitants, traites } = vi.hoisted(() => ({ sociaux: vi.fn(), partenaires: vi.fn(), sousTraitants: vi.fn(), traites: vi.fn() }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: { messageTraite: { findMany: traites } }, orgId: "org_test" }) }));
vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("./sources/social", () => ({ filsSociaux: sociaux }));
vi.mock("./sources/partenaires", () => ({ filsPartenaires: partenaires }));
vi.mock("./sources/sous-traitants", () => ({ filsSousTraitants: sousTraitants }));

import { lireAutresCanaux } from "./autres-canaux";

const t = (iso: string) => new Date(iso);
const fil = (canal: FilAutre["canal"], refId: string, recu: string, aRepondre = true): FilAutre => ({
  canal, refId, personne: refId, detail: null,
  dernier: { entrant: aRepondre, auteur: aRepondre ? "client" : "nous", le: t(recu), extrait: "…" },
  recuLe: t(recu), traiteLe: null, aRepondre, botActif: null, lien: "/",
});

beforeEach(() => {
  traites.mockReset().mockResolvedValue([]);
  sociaux.mockReset().mockResolvedValue([fil("messenger", "m1", "2026-12-16T12:00:00Z"), fil("instagram", "i1", "2026-12-16T18:00:00Z")]);
  partenaires.mockReset().mockResolvedValue([fil("partenaires", "p1", "2026-12-16T15:00:00Z"), fil("partenaires", "p2", "2026-12-16T16:00:00Z", false)]);
  sousTraitants.mockReset().mockResolvedValue([fil("sous-traitants", "s1", "2026-12-16T14:00:00Z")]);
});

describe("boîte Messages, canaux hors leads (L7-09)", () => {
  it("tous les canaux fusionnés, triés par dernier message reçu ; vue « à répondre »", async () => {
    const r = await lireAutresCanaux({ vue: "a-repondre", canal: "tous" });
    expect(r.fils.map((f) => f.refId)).toEqual(["i1", "p1", "s1", "m1"]);
    expect(r.indisponibles).toEqual([]);
  });

  it("ChatbotX en panne : liste sans Messenger / Instagram + bandeau", async () => {
    sociaux.mockRejectedValue(new Error("ChatbotX n'a pas répondu en 4 s"));
    const r = await lireAutresCanaux({ vue: "tous", canal: "tous" });
    expect(r.fils.map((f) => f.refId)).toEqual(["p2", "p1", "s1"]);
    expect(r.indisponibles).toEqual([{ canal: "Messenger / Instagram", raison: "ChatbotX n'a pas répondu en 4 s" }]);
  });

  it("un canal choisi : seule sa source est lue", async () => {
    const r = await lireAutresCanaux({ vue: "tous", canal: "instagram" });
    expect(r.fils.map((f) => f.refId)).toEqual(["i1"]);
    expect(partenaires).not.toHaveBeenCalled();
    expect(sousTraitants).not.toHaveBeenCalled();
  });

  it("texto ou courriel : aucune source hors leads", async () => {
    expect((await lireAutresCanaux({ vue: "tous", canal: "texto" })).fils).toEqual([]);
    expect(sociaux).not.toHaveBeenCalled();
  });

  it("passe 17 : conversation Messenger marquée traitée (MessageTraite SOCIAL) = sortie de « à répondre »", async () => {
    traites.mockResolvedValue([{ refId: "m1", traiteLe: t("2026-12-16T13:00:00Z") }]);
    const r = await lireAutresCanaux({ vue: "a-repondre", canal: "messenger" });
    expect(r.fils).toEqual([]);
    expect(traites).toHaveBeenCalledWith({ where: { canal: "SOCIAL", refId: { in: ["m1", "i1"] } }, select: { refId: true, traiteLe: true } });
    expect((await lireAutresCanaux({ vue: "fermes", canal: "messenger" })).fils.map((f) => f.refId)).toEqual(["m1"]);
  });
});
