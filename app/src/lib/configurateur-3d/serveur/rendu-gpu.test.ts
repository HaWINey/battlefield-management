import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const enregistrees: { vue: string; version: number }[] = [];
vi.mock("./service", () => ({
  chargerConfigurateur: vi.fn(async () => ({ version: 3, scene: { vues: [{ id: "a" }, { id: "b" }] } })),
  catalogueOrg: vi.fn(async () => []),
  capturesCourantes: vi.fn(async () => [{ vue: "a", png: Buffer.from("x") }]),
  enregistrerCapture: vi.fn(async (_id: string, vue: string, _b: Buffer, version: number) => { enregistrees.push({ vue, version }); return { ignoree: false }; }),
}));
vi.mock("@/lib/journal", () => ({ journal: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

import { capturerVersion, rendreSurServeur, renduServeurActif } from "./rendu-gpu";

const png = Buffer.from("png").toString("base64");

describe("rendu 3D sur la carte du serveur", () => {
  beforeEach(() => { enregistrees.length = 0; process.env.RENDU3D_URL = "http://crm-rendu3d:8095"; });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.RENDU3D_URL; });

  it("coupé sans RENDU3D_URL", async () => {
    delete process.env.RENDU3D_URL;
    expect(renduServeurActif()).toBe(false);
    expect(await rendreSurServeur("c1", [{ vue: "a" }])).toBeNull();
  });

  it("service en panne : null, sans lever", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ECONNREFUSED"); }));
    expect(await rendreSurServeur("c1", [{ vue: "a" }])).toBeNull();
  });

  it("ne capture que les vues manquantes, une passe à la fois", async () => {
    const f = vi.fn(async (_u: string, init: RequestInit) => {
      const corps = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ ok: true, images: corps.travaux.map((t: { vue: string }) => ({ vue: t.vue, type: "image/png", base64: png })) }));
    });
    vi.stubGlobal("fetch", f);
    const [x, y] = await Promise.all([capturerVersion("c1"), capturerVersion("c1")]);
    expect(x).toEqual(["b"]);
    expect(y).toEqual(["b"]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(f.mock.calls[0][1].body)).travaux).toEqual([{ vue: "b" }]);
    expect(enregistrees).toEqual([{ vue: "b", version: 3 }]);
  });
});
