import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const h = vi.hoisted(() => ({ requireRole: vi.fn(), requireUser: vi.fn(), error: vi.fn(), warn: vi.fn() }));
vi.mock("@/lib/session", () => ({ requireRole: h.requireRole, requireFinance: vi.fn(), requireUser: h.requireUser }));
vi.mock("@/lib/journal", () => ({ journal: { error: h.error, warn: h.warn, info: vi.fn() } }));
import { action, ErreurChamp, type ResultatAction } from "./action";
import { AccesRefuse } from "@/lib/securite/permissions";

const erreurPrisma = (code: string) => new Prisma.PrismaClientKnownRequestError("x", { code, clientVersion: "5.22.0" });

beforeEach(() => {
  vi.clearAllMocks();
  h.requireRole.mockResolvedValue({ id: "u1", role: "ADMIN" });
});

describe("action()", () => {
  it("vérifie le rôle puis passe l'utilisateur et les arguments", async () => {
    const a = action({ nom: "t", roles: ["ADMIN"] }, () => async (user, x: number) => ({ ok: true, id: `${user.id}-${x}` }));
    expect(await a(7)).toEqual({ ok: true, id: "u1-7" });
    expect(h.requireRole).toHaveBeenCalledWith("ADMIN");
  });
  it("rôle refusé (redirection) : la fonction n'est jamais appelée", async () => {
    const redirection = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/dashboard;307;" });
    h.requireRole.mockRejectedValue(redirection);
    const fn = vi.fn();
    await expect(action({ nom: "t", roles: ["ADMIN"] }, () => fn)()).rejects.toBe(redirection);
    expect(fn).not.toHaveBeenCalled();
  });
  it("élément introuvable (P2025) → message français, pas d'exception", async () => {
    const a = action({ nom: "t", roles: ["ADMIN"] }, () => async (): Promise<ResultatAction> => { throw erreurPrisma("P2025"); });
    expect(await a()).toEqual({ ok: false, error: expect.stringContaining("introuvable") });
    expect(h.error).not.toHaveBeenCalled();
  });
  it("doublon (P2002) → message français", async () => {
    const a = action({ nom: "t", roles: ["ADMIN"] }, () => async (): Promise<ResultatAction> => { throw erreurPrisma("P2002"); });
    expect((await a()).error).toMatch(/existe déjà/);
  });
  it("erreur inattendue → journalisée + message générique", async () => {
    const a = action({ nom: "x.y", roles: ["ADMIN"] }, () => async (): Promise<ResultatAction> => { throw new Error("boum"); });
    expect(await a()).toEqual({ ok: false, error: expect.stringContaining("Erreur inattendue") });
    expect(h.error).toHaveBeenCalledWith(expect.stringContaining("x.y"), expect.any(Error));
  });
  it("L11-10 : ErreurChamp → { ok:false, error, champs } (error inchangé pour les anciens formulaires et le MCP)", async () => {
    const a = action({ nom: "t", roles: ["ADMIN"] }, () => async (): Promise<ResultatAction> => { throw new ErreurChamp("nom", "Le nom est requis"); });
    expect(await a()).toEqual({ ok: false, error: "Le nom est requis", champs: { nom: "Le nom est requis" } });
    expect(h.error).not.toHaveBeenCalled();
    expect(h.warn).toHaveBeenCalled();
  });
  it("redirect() lancée par la fonction est relancée telle quelle", async () => {
    const redirection = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;push;/x;307;" });
    const a = action({ nom: "t", roles: ["ADMIN"] }, () => async (): Promise<ResultatAction> => { throw redirection; });
    await expect(a()).rejects.toBe(redirection);
  });
});

describe("action() — rôles de l'étape 0 et actions « connecte »", () => {
  it("chargé de projet : action « connecte » hors de sa liste → redirection, fonction jamais appelée", async () => {
    h.requireUser.mockResolvedValue({ id: "u2", role: "CHARGE_PROJET" });
    const fn = vi.fn();
    await expect(action({ nom: "documents.renameDocument", roles: "connecte" }, () => fn)()).rejects.toMatchObject({ digest: expect.stringContaining("NEXT_REDIRECT") });
    expect(fn).not.toHaveBeenCalled();
  });
  it("chargé de projet : action de sa liste → exécutée", async () => {
    h.requireUser.mockResolvedValue({ id: "u2", role: "CHARGE_PROJET" });
    const a = action({ nom: "securite.commencer2fa", roles: "connecte" }, () => async (user) => ({ ok: true, id: user.id }));
    expect(await a()).toEqual({ ok: true, id: "u2" });
  });
  it("vendeur porte-à-porte : action « connecte » du CRM → renvoyé à /terrain, fonction jamais appelée (plan 18)", async () => {
    h.requireUser.mockResolvedValue({ id: "u4", role: "VENDEUR_PAP" });
    const fn = vi.fn();
    for (const nom of ["clients.addClientActivity", "documents.renameDocument", "pap.territoires.enregistrer"]) {
      await expect(action({ nom, roles: "connecte" }, () => fn)()).rejects.toMatchObject({ digest: expect.stringContaining("/terrain") });
    }
    expect(fn).not.toHaveBeenCalled();
  });
  it("vendeur porte-à-porte : securite. permis", async () => {
    h.requireUser.mockResolvedValue({ id: "u4", role: "VENDEUR_PAP" });
    const a = action({ nom: "securite.commencer2fa", roles: "connecte" }, () => async (user) => ({ ok: true, id: user.id }));
    expect(await a()).toEqual({ ok: true, id: "u4" });
  });
  it("terrain : actions « connecte » inchangées", async () => {
    h.requireUser.mockResolvedValue({ id: "u3", role: "FIELD" });
    const a = action({ nom: "documents.renameDocument", roles: "connecte" }, () => async () => ({ ok: true }));
    expect(await a()).toEqual({ ok: true });
  });
  it("AccesRefuse (projet non assigné) → message affiché, pas d'alerte", async () => {
    const a = action({ nom: "t", roles: ["ADMIN"] }, () => async (): Promise<ResultatAction> => { throw new AccesRefuse(); });
    expect((await a()).error).toMatch(/pas assigné/);
    expect(h.error).not.toHaveBeenCalled();
  });
});

describe("action() — fabrique compilée par Next (async)", () => {
  it("une fabrique ASYNC (forme produite par next build) fonctionne", async () => {
    const a = action({ nom: "t", roles: ["ADMIN"] }, async () => async (user, x: number) => ({ ok: true, id: `${user.id}:${x}` }));
    expect(await a(3)).toEqual({ ok: true, id: "u1:3" });
  });
  it("la fabrique n'est appelée qu'APRÈS le contrôle de rôle", async () => {
    const redirection = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/dashboard;307;" });
    h.requireRole.mockRejectedValue(redirection);
    const fabrique = vi.fn(() => async () => ({ ok: true }));
    await expect(action({ nom: "t", roles: ["ADMIN"] }, fabrique)()).rejects.toBe(redirection);
    expect(fabrique).not.toHaveBeenCalled();
  });
});

describe("action() — accès « finance » et « connecte »", () => {
  it("finance → requireFinance, connecte → requireUser", async () => {
    const s = await import("@/lib/session");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const m = s as any;
    m.requireFinance = vi.fn().mockResolvedValue({ id: "f" });
    m.requireUser = vi.fn().mockResolvedValue({ id: "c" });
    expect((await action({ nom: "t", roles: "finance" }, () => async (u) => ({ ok: true, id: u.id }))()).id).toBe("f");
    expect((await action({ nom: "t", roles: "connecte" }, () => async (u) => ({ ok: true, id: u.id }))()).id).toBe("c");
  });
});

describe("garde-fou : aucune fonction intérieure enregistrable comme action serveur", () => {
  it("dans chaque fichier \"use server\", action() reçoit une FABRIQUE « () => async (…) => … »", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const path = await import("node:path");
    const racine = path.resolve(__dirname, "..");
    const fichiers: string[] = [];
    const parcourir = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = path.join(d, n);
        if (statSync(p).isDirectory()) { if (n !== "node_modules") parcourir(p); }
        else if (/\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n)) fichiers.push(p);
      }
    };
    parcourir(racine);
    const fautes: string[] = [];
    let total = 0;
    for (const f of fichiers) {
      const code = readFileSync(f, "utf8");
      if (!/^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use server["']/.test(code)) continue;
      for (const m of code.matchAll(/\baction\(\s*\{[^{}]*\}\s*,\s*([^\s][^\n]{0,20})/g)) {
        total++;
        if (!m[1].startsWith("() => async")) fautes.push(`${path.relative(racine, f)} : ${m[1]}`);
      }
    }
    expect(total).toBeGreaterThan(150);
    expect(fautes).toEqual([]);
  });
});

const hc = vi.hoisted(() => ({ journaliser: vi.fn(), verifierConsole: vi.fn() }));
vi.mock("@/lib/console/journal", () => ({ journaliserPlateformeAuMieux: hc.journaliser }));
vi.mock("@/lib/console/garde", () => ({ verifierConsole: hc.verifierConsole }));

describe("action() — console de la plateforme et session support (module 13)", () => {
  const support = { id: "s1", reelUid: "u-admin", reelNom: "L'admin", cibleNom: "Julie", orgCibleId: "org_b", orgCibleNom: "B", lectureSeule: true, expireLe: Date.now() + 60_000 };
  it("roles « plateforme » : verifierConsole est appelé avant la fonction ; refus = fonction jamais appelée", async () => {
    const s = (await import("@/lib/session")) as any;
    s.requireUser = vi.fn().mockResolvedValue({ id: "u1", role: "ADMIN" });
    const redirection = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/dashboard;307;" });
    hc.verifierConsole.mockRejectedValueOnce(redirection);
    const fn = vi.fn();
    await expect(action({ nom: "console.x", roles: "plateforme" }, () => fn)()).rejects.toBe(redirection);
    expect(fn).not.toHaveBeenCalled();
    hc.verifierConsole.mockResolvedValueOnce({ id: "u-admin", role: "SUPERADMIN", platformRole: "SUPER_ADMIN" });
    expect(await action({ nom: "console.x", roles: "plateforme" }, () => async (u) => ({ ok: true, id: u.id }))()).toEqual({ ok: true, id: "u-admin" });
  });
  it("session support en lecture seule : action refusée, journalisée avec l'identité réelle, fonction jamais appelée", async () => {
    h.requireRole.mockResolvedValue({ id: "u-julie", role: "ADMIN", support });
    const fn = vi.fn();
    const r = await action({ nom: "clients.creer", roles: ["ADMIN"] }, () => fn)();
    expect(r).toEqual({ ok: false, error: expect.stringContaining("lecture seule") });
    expect(fn).not.toHaveBeenCalled();
    expect(hc.journaliser).toHaveBeenCalledWith(expect.objectContaining({ admin: { id: "u-admin", name: "L'admin" }, orgCibleId: "org_b", action: "SUPPORT_ACTION_REFUSEE", ressourceId: "clients.creer" }));
  });
  it("session support avec écriture permise : exécutée et journalisée (identité réelle)", async () => {
    h.requireRole.mockResolvedValue({ id: "u-julie", role: "ADMIN", support: { ...support, lectureSeule: false } });
    const r = await action({ nom: "clients.creer", roles: ["ADMIN"] }, () => async (u) => ({ ok: true, id: u.id }))();
    expect(r).toEqual({ ok: true, id: "u-julie" });
    expect(hc.journaliser).toHaveBeenCalledWith(expect.objectContaining({ action: "SUPPORT_ACTION", admin: { id: "u-admin", name: "L'admin" } }));
  });
});
