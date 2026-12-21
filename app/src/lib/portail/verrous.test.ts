/**
 * Verrous n° 1 (middleware) et n° 2 (session du CRM) face à un compte SOUS_TRAITANT.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const sessions = vi.hoisted(() => ({ courante: null as null | { user: { id: string; role: string; name: string } } }));

vi.mock("next-auth", () => ({
  CredentialsSignin: class extends Error {},
  default: () => ({
    handlers: {},
    signIn: vi.fn(),
    signOut: vi.fn(),
    auth: async () => sessions.courante,
  }),
}));
vi.mock("next-auth/providers/credentials", () => ({ default: (x: unknown) => x }));
vi.mock("next/headers", () => ({ headers: () => new Headers() }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error(`REDIRECT ${url}`), { digest: `NEXT_REDIRECT;replace;${url};307;` });
  },
}));

import { authConfig } from "@/auth.config";
import { auth } from "@/auth";
import { currentUser, requireUser, requireRole } from "@/lib/session";
import { action } from "@/server/action";

const sousTraitant = { user: { id: "u-st", role: "SOUS_TRAITANT", name: "Marco" } };
const employe = { user: { id: "u-1", role: "ADMIN", name: "L'admin" } };

type Decision = Awaited<ReturnType<NonNullable<typeof authConfig.callbacks.authorized>>>;
async function decider(session: unknown, url: string, entetes: Record<string, string> = {}, methode?: string): Promise<Decision> {
  const authorized = authConfig.callbacks.authorized!;
  const method = methode ?? (entetes["next-action"] ? "POST" : "GET");
  return authorized({
    auth: session as never,
    request: { method, nextUrl: new URL(url, "https://crm.example.com"), headers: new Headers(entetes) } as never,
  });
}

describe("verrou n° 1 — middleware (auth.config.ts)", () => {
  it("API du CRM → 403 JSON pour un sous-traitant, y compris un chemin pointé", async () => {
    for (const u of ["/api/export/devis/x", "/api/export/facture/x", "/api/files/x", "/api/files-raw/x.jpg", "/api/search?q=a", "/api/mcp"]) {
      const r = await decider(sousTraitant, u);
      expect(r instanceof Response && r.status, u).toBe(403);
    }
  });
  it("page du CRM → renvoyé au portail", async () => {
    const r = await decider(sousTraitant, "/projets/abc");
    expect(r instanceof Response && r.headers.get("location")).toBe("https://crm.example.com/portail");
  });
  it("appel d'action serveur hors du portail → 403, même sur une page publique (/partage/…)", async () => {
    for (const u of ["/partage/x", "/projets/abc", "/", "/sous-traitant/a/b"]) {
      const r = await decider(sousTraitant, u, { "next-action": "5e268030970a1bfdb75e0c9f5d3eda4b94a6e6ad" });
      expect(r instanceof Response && r.status, u).toBe(403);
    }
    expect(await decider(sousTraitant, "/portail/projets/abc", { "next-action": "abc" })).toBe(true);
  });
  it("formulaire d'action SANS en-tête (multipart $ACTION_ID_) hors du portail → 403", async () => {
    const r = await decider(sousTraitant, "/partage/x", { "content-type": "multipart/form-data; boundary=x" }, "POST");
    expect(r instanceof Response && r.status).toBe(403);
    expect(await decider(sousTraitant, "/api/portail/photos", {}, "POST")).toBe(true);
  });
  it("anonyme : écriture vers une page refusée, sauf pages publiques à actions et activation", async () => {
    for (const u of ["/partage/x", "/partage/a.b", "/portail", "/"]) {
      const r = await decider(null, u, { "next-action": "x" });
      expect(r instanceof Response && r.status, u).toBe(403);
    }
    expect(await decider(null, "/portail-activation/jeton", { "next-action": "x" })).toBe(true);
    expect(await decider(null, "/login", { "next-action": "x" })).toBe(true);
    expect(await decider(null, "/api/portail/photos", {}, "POST")).toBe(true);
  });
  it("portail et API du portail → permis", async () => {
    expect(await decider(sousTraitant, "/portail/projets/abc")).toBe(true);
    expect(await decider(sousTraitant, "/api/portail/fichiers/abc")).toBe(true);
  });
  it("comportement INCHANGÉ pour les autres : /api laissé aux routes, pages protégées par la connexion", async () => {
    expect(await decider(null, "/api/worker/jobs")).toBe(true);
    expect(await decider(employe, "/api/export/devis/x")).toBe(true);
    expect(await decider(null, "/dashboard")).toBe(false);
    expect(await decider(employe, "/dashboard")).toBe(true);
    expect(await decider(null, "/portail-activation/xyz")).toBe(true);
    expect(await decider(null, "/logo.png")).toBe(true);
  });
});

describe("verrou n° 2 — un sous-traitant n'a pas de session CRM", () => {
  beforeEach(() => {
    sessions.courante = sousTraitant;
  });
  it("auth() et currentUser() le voient NON connecté", async () => {
    expect(await auth()).toBeNull();
    expect(await currentUser()).toBeUndefined();
  });
  it("requireUser() / requireRole() le renvoient au portail", async () => {
    await expect(requireUser()).rejects.toThrow("REDIRECT /portail");
    await expect(requireRole("ADMIN", "OFFICE", "FIELD")).rejects.toThrow("REDIRECT /portail");
  });
  it("une action « connecte » (ex. schedule.setTaskProgress) ne s'exécute pas", async () => {
    const corps = vi.fn(async () => ({ ok: true }));
    const a = action({ nom: "essai", roles: "connecte" }, () => corps);
    await expect(a()).rejects.toThrow("REDIRECT /portail");
    expect(corps).not.toHaveBeenCalled();
  });
  it("un employé garde sa session (rien ne change pour lui)", async () => {
    sessions.courante = employe;
    expect((await currentUser())?.id).toBe("u-1");
  });
});

describe("R9 — 2FA obligatoire pas encore activée", () => {
  it("R9 — un compte à 2FA obligatoire non inscrit est renvoyé vers /securite, la page /securite reste ouverte", async () => {
    const autorise = authConfig.callbacks.authorized as unknown as (p: { auth: unknown; request: { nextUrl: URL; method: string } }) => unknown;
    const req = (chemin: string) => ({ nextUrl: new URL(`https://crm.test${chemin}`), method: "GET" });
    const session = { user: { id: "u", role: "ADMIN", doit2fa: true } };
    const r = autorise({ auth: session, request: req("/dashboard") }) as Response;
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("https://crm.test/securite");
    expect(autorise({ auth: session, request: req("/securite") })).toBe(true);
    expect(autorise({ auth: { user: { id: "u", role: "ADMIN" } }, request: req("/dashboard") })).toBe(true);
  });
});
