import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ executeRaw: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { $executeRaw: h.executeRaw, appSetting: { findMany: vi.fn() } }, sqlOrg: () => ({ $executeRaw: h.executeRaw }) }));
import { appelOpenRouterChat, estCreditEpuise } from "./llm";

const ok = (cout = 0.0123) =>
  new Response(JSON.stringify({ choices: [{ message: { content: "bonjour" }, finish_reason: "stop" }], usage: { cost: cout, prompt_tokens: 10, completion_tokens: 2 } }), { status: 200 });
const appel = () => appelOpenRouterChat({ outil: "test", model: "m", maxTokens: 10, messages: [{ role: "user", content: "x" }] });

beforeEach(() => {
  vi.stubEnv("OPENROUTER_API_KEY", "k");
  vi.useFakeTimers({ shouldAdvanceTime: true });
  h.executeRaw.mockResolvedValue(1);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("appelOpenRouterChat", () => {
  it("succès : contenu, coût, demande l'usage à OpenRouter, cumule le coût", async () => {
    const f = vi.fn().mockResolvedValue(ok());
    vi.stubGlobal("fetch", f);
    const r = await appel();
    expect(r).toMatchObject({ contenu: "bonjour", coutUsd: 0.0123, jetons: { entree: 10, sortie: 2 } });
    expect(JSON.parse(f.mock.calls[0][1].body).usage).toEqual({ include: true });
    await vi.waitFor(() => expect(h.executeRaw).toHaveBeenCalledTimes(2), { timeout: 10_000 }); // total du mois + par outil (délai large : serveur chargé)
  });
  it("surcharge 503 → un seul nouvel essai", async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response("busy", { status: 503 })).mockResolvedValueOnce(ok());
    vi.stubGlobal("fetch", f);
    expect((await appel()).contenu).toBe("bonjour");
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("crédit épuisé 402 → aucun nouvel essai, erreur reconnue", async () => {
    const f = vi.fn().mockResolvedValue(new Response("no credit", { status: 402 }));
    vi.stubGlobal("fetch", f);
    const e = await appel().catch((x) => x);
    expect(f).toHaveBeenCalledTimes(1);
    expect(estCreditEpuise(e)).toBe(true);
  });
  it("deux surcharges de suite → l'erreur remonte", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("busy", { status: 503 })));
    await expect(appel()).rejects.toThrow(/OpenRouter 503/);
  });
});
