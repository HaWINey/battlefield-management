/**
 * L2B-44 — le refus du service du poste local garde sa raison (corps JSON) et un refus qui cache une session expirée
 * (HTTP 409 pendant que /sante la dit expirée) remonte session="expiree" pour que l'import alerte l'admin.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ warn: vi.fn() }));
vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: h.warn, error: vi.fn() } }));
vi.mock("@/lib/finances-privees/verrou", () => ({ config: () => ({ orgId: "org_principale" }) }));

import { masquer, telechargerTransactions } from "./client";

function repondre(status: number, corps: unknown) {
  return new Response(JSON.stringify(corps), { status, headers: { "content-type": "application/json" } });
}

beforeEach(() => {
  vi.stubEnv("COMPTA_CHROME_URL", "http://poste-local.test:8092");
  vi.stubEnv("COMPTA_CHROME_API_KEY", "cle-test");
  h.warn.mockClear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("telechargerTransactions — refus du poste local", () => {
  it("HTTP 409 : raison gardée ; /sante dit la session expirée → session « expiree »", async () => {
    const f = vi.fn(async (u: URL) =>
      u.pathname === "/sante"
        ? repondre(200, { ok: true, sessions: { accesd: { etat: "expiree", verifieLe: "2026-11-23T10:00:00Z", detail: "Session expirée (maintien)." } } })
        : repondre(409, { ok: false, error: "Une tâche est déjà en cours." }),
    );
    vi.stubGlobal("fetch", f);
    const r = await telechargerTransactions("accesd", "2026-11-20");
    expect(r).toMatchObject({ ok: false, session: "expiree", error: "Service du poste local (HTTP 409) : Une tâche est déjà en cours." });
    expect(h.warn).toHaveBeenCalledTimes(1);
    expect(String(h.warn.mock.calls[0][0])).toContain("HTTP 409");
  });

  it("HTTP 409 avec session connectée : pas de session expirée inventée", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: URL) =>
      u.pathname === "/sante" ? repondre(200, { ok: true, sessions: { accesd: { etat: "connecte" } } }) : repondre(409, { ok: false, error: "occupé" }),
    ));
    const r = await telechargerTransactions("accesd");
    expect(r.ok).toBe(false);
    expect(r.session).toBeUndefined();
    expect(r.error).toContain("occupé");
  });

  it("session expirée annoncée par le poste local lui-même : renvoyée telle quelle, sans appel à /sante", async () => {
    const f = vi.fn(async () => repondre(200, { ok: false, session: "expiree" }));
    vi.stubGlobal("fetch", f);
    const r = await telechargerTransactions("bnc" as never);
    expect(r).toMatchObject({ ok: false, session: "expiree" });
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("masquer", () => {
  it("aucun numéro de compte ni montant dans une raison journalisée", () => {
    expect(masquer("Page ouverte ≠ compte 1036-1 00-404-01 : arrêt.")).not.toMatch(/\d{3}/);
    expect(masquer("Solde 2 178,35 $")).toBe("Solde ••• $");
    expect(masquer("Une tâche est déjà en cours.")).toBe("Une tâche est déjà en cours.");
  });
});
