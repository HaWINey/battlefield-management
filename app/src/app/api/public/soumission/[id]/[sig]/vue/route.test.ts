import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ auth: vi.fn(), enregistrer: vi.fn() }));
vi.mock("@/auth", () => ({ auth: h.auth }));
vi.mock("@/lib/organisation/ligne", () => ({ dansOrgDeLigne: (_t: string, _c: string, _v: string, fn: () => unknown) => fn() }));
vi.mock("@/lib/organisation/statut", () => ({ reponseIndisponible: () => new Response("indisponible", { status: 503 }) }));
vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/soumission-vues", () => ({ enregistrerVueSoumission: h.enregistrer, estRobot: () => false }));

import { POST } from "./route";
import { signQuoteToken } from "@/lib/public-link";

const appel = (cookie?: string) =>
  POST(new Request("https://crm.test/api/public/soumission/q1/x/vue", { method: "POST", headers: { "user-agent": "Mozilla/5.0 (iPhone)", ...(cookie ? { cookie } : {}) } }), { params: { id: "q1", sig: signQuoteToken("q1") } });

describe("POST vue (L4-13)", () => {
  beforeEach(() => {
    vi.stubEnv("AUTH_SECRET", "secret-test");
    h.auth.mockResolvedValue(null);
    h.enregistrer.mockResolvedValue(true);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("visiteur sans témoin ni session : compté, aucun témoin posé", async () => {
    const res = await appel();
    expect(await res.json()).toEqual({ ok: true, compte: true });
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("témoin de l'équipe présent (même déconnecté) : pas compté", async () => {
    const res = await appel("autre=2; operatrice_equipe=1");
    expect(await res.json()).toMatchObject({ compte: false, equipe: true });
    expect(h.enregistrer).not.toHaveBeenCalled();
  });

  it("session du CRM : pas comptée et le témoin est posé (HttpOnly, 1 an)", async () => {
    h.auth.mockResolvedValue({ user: { id: "u1" } });
    const res = await appel();
    expect(await res.json()).toMatchObject({ compte: false, equipe: true });
    const c = res.headers.get("set-cookie") ?? "";
    expect(c).toContain("operatrice_equipe=1");
    expect(c.toLowerCase()).toContain("httponly");
    expect(c).toContain("Path=/api/public/soumission");
    expect(h.enregistrer).not.toHaveBeenCalled();
  });

  it("lien faux : 403", async () => {
    const res = await POST(new Request("https://crm.test/x", { method: "POST" }), { params: { id: "q1", sig: "faux" } });
    expect(res.status).toBe(403);
  });
});
