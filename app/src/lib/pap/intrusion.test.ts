/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §8, T1.1) — TEST D'INTRUSION : un vendeur porte-à-porte (VENDEUR_PAP) qui
 * appelle directement une API de gestion ou une page du CRM est refusé (403 JSON / renvoi à /terrain), au middleware
 * (auth.config.ts) comme dans les routes elles-mêmes (lib/pap/acces.ts).
 */
import { describe, expect, it } from "vitest";
import { authConfig } from "@/auth.config";
import { estGestionnairePap, refusGestionPap } from "./acces";

const maintenant = Date.now();
const vendeur = { user: { id: "u-v", role: "VENDEUR_PAP", name: "Jo", connecteLe: maintenant - 3600_000 } };
const admin = { user: { id: "u-a", role: "ADMIN", name: "L'admin", connecteLe: maintenant - 3600_000 } };

type Decision = Awaited<ReturnType<NonNullable<typeof authConfig.callbacks.authorized>>>;
async function decider(session: unknown, url: string, methode = "GET", entetes: Record<string, string> = {}): Promise<Decision> {
  return authConfig.callbacks.authorized!({
    auth: session as never,
    request: { method: methode, nextUrl: new URL(url, "https://crm.example.com"), headers: new Headers(entetes) } as never,
  });
}

describe("intrusion d'un vendeur porte-à-porte (middleware)", () => {
  it("API de gestion du porte-à-porte → 403", async () => {
    for (const u of ["/api/pap/equipe", "/api/pap/stats?vendeur=x", "/api/pap/commissions/rapport?debut=2026-01-01", "/api/pap/commissions/approuver"]) {
      const r = await decider(vendeur, u);
      expect(r instanceof Response && r.status, u).toBe(403);
    }
  });
  it("API du CRM → 403 (leads, fichiers, recherche, exports, pointage, MCP)", async () => {
    for (const u of ["/api/leads", "/api/files/abc", "/api/search?q=a", "/api/export/devis/x", "/api/timeclock", "/api/mcp", "/api/clients"]) {
      const r = await decider(vendeur, u, "POST");
      expect(r instanceof Response && r.status, u).toBe(403);
    }
  });
  it("page du CRM → renvoyé à /terrain", async () => {
    for (const u of ["/dashboard", "/clients?tab=leads", "/porte-a-porte", "/comptabilite", "/projets/abc", "/reglages/porte-a-porte"]) {
      const r = await decider(vendeur, u);
      expect(r instanceof Response && r.headers.get("location"), u).toBe("https://crm.example.com/terrain");
    }
  });
  it("son appli et ses API passent", async () => {
    expect(await decider(vendeur, "/terrain")).toBe(true);
    expect(await decider(vendeur, "/api/pap/portes?minLat=1")).toBe(true);
    expect(await decider(vendeur, "/api/pap/cognages", "POST")).toBe(true);
  });
  it("session de plus de 12 h → fin de session (pages) ou 401 (API)", async () => {
    const vieux = { user: { ...vendeur.user, connecteLe: maintenant - 13 * 3600_000 } };
    const p = await decider(vieux, "/terrain");
    expect(p instanceof Response && p.headers.get("location")).toBe("https://crm.example.com/api/session/fin?raison=expiree");
    const a = await decider(vieux, "/api/pap/portes");
    expect(a instanceof Response && a.status).toBe(401);
    // L'administrateur n'a pas cette limite.
    expect(await decider({ user: { ...admin.user, connecteLe: maintenant - 48 * 3600_000 } }, "/api/pap/stats")).toBe(true);
  });
});

describe("intrusion d'un vendeur porte-à-porte (routes)", () => {
  it("garde de gestion : 403 pour le vendeur et le terrain, permis au bureau", async () => {
    for (const role of ["VENDEUR_PAP", "FIELD", "CHARGE_PROJET", "COMPTABLE"] as const) {
      expect(estGestionnairePap({ id: "u", role })).toBe(false);
      const r = refusGestionPap({ id: "u", role });
      expect(r?.status, role).toBe(403);
    }
    for (const role of ["SUPERADMIN", "ADMIN", "OFFICE"] as const) {
      expect(estGestionnairePap({ id: "u", role })).toBe(true);
      expect(refusGestionPap({ id: "u", role })).toBeNull();
    }
  });
});
