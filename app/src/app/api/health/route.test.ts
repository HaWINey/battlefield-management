import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ etat: vi.fn() }));
vi.mock("@/lib/sante", () => ({ etatSante: h.etat }));
import { GET } from "./route";

const detail = { ok: false, base: true, file: { enRetard: 3, plusVieuxRetardMin: 40, echoues24h: 0, bloques: 0 }, integrations: [], problemes: ["3 tâche(s) en retard"], demarreLe: "x" };
afterEach(() => vi.unstubAllEnvs());

describe("GET /api/health", () => {
  it("public : seulement { ok } (aucun détail interne)", async () => {
    h.etat.mockResolvedValue(detail);
    const res = await GET(new Request("http://x/api/health"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
  it("avec le secret worker : détail complet", async () => {
    vi.stubEnv("INTAKE_SECRET", "s");
    h.etat.mockResolvedValue(detail);
    const res = await GET(new Request("http://x/api/health", { headers: { "x-worker-secret": "s" } }));
    expect((await res.json()).problemes).toEqual(["3 tâche(s) en retard"]);
  });
  it("base injoignable → 503", async () => {
    h.etat.mockResolvedValue({ ok: false, base: false, problemes: ["base"], demarreLe: "x" });
    expect((await GET(new Request("http://x/api/health"))).status).toBe(503);
  });
});
