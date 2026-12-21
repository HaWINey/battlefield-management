/**
 * Étape 7 T7.9 (R5) — src/auth.ts : organisation et rôle effectif posés à la connexion, changement
 * d'organisation (trigger « update ») revérifié côté serveur, refus sans Membership actif.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

const h = vi.hoisted(() => ({
  cfg: null as null | Record<string, unknown>,
  user: null as null | Record<string, unknown>,
  memberships: [] as { organizationId: string; role: string; actif: boolean }[],
  cookie: undefined as string | undefined,
  /** Module 13 R15/R17 : statut des organisations (absent = ACTIVE) ; organisation de la fiche du sous-traitant. */
  statuts: {} as Record<string, string>,
  orgSousTraitant: null as string | null,
}));

vi.mock("next-auth", () => ({
  CredentialsSignin: class extends Error {},
  default: (cfg: Record<string, unknown>) => {
    h.cfg = cfg;
    return { handlers: {}, signIn: vi.fn(), signOut: vi.fn(), auth: async () => null, unstable_update: vi.fn() };
  },
}));
vi.mock("next-auth/providers/credentials", () => ({ default: (x: unknown) => x }));
vi.mock("next/headers", () => ({ headers: () => new Headers(), cookies: () => ({ get: () => (h.cookie ? { value: h.cookie } : undefined) }) }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("@/lib/securite/limite-base", () => ({ limiteParFenetre: async () => ({ ok: true }) }));
vi.mock("@/lib/rate-limit", () => ({ verifierLimite: () => ({ ok: true }) }));
vi.mock("@/lib/securite/deux-facteurs", () => ({
  verifierSecondFacteur: async () => "non_inscrit",
  doitActiver2fa: async (_u: string, role: string) => role === "COMPTABLE",
  journaliserConnexion: async () => undefined,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: async () => h.user },
    organization: { findUnique: async ({ where }: { where: { id: string } }) => ({ statut: h.statuts[where.id] ?? "ACTIVE" }) },
    membership: {
      findMany: async () => h.memberships.filter((m) => m.actif).map((m) => ({ ...m, organization: { statut: h.statuts[m.organizationId] ?? "ACTIVE" } })),
      findUnique: async ({ where }: { where: { userId_organizationId: { organizationId: string } } }) =>
        h.memberships.find((m) => m.organizationId === where.userId_organizationId.organizationId) ?? null,
    },
  },
  prismaPlateforme: { $queryRaw: async () => (h.orgSousTraitant ? [{ organizationId: h.orgSousTraitant }] : []) },
}));

await import("@/auth");
const { viderCacheStatut } = await import("./statut");
type Fn = (a: unknown) => Promise<unknown>;
const cfg = () => h.cfg as { providers: { authorize: Fn }[]; callbacks: { jwt: Fn } };
const authorize = (email = "a@b.c") => cfg().providers[0].authorize({ email, password: "secret" });
const MOT_DE_PASSE = bcrypt.hashSync("secret", 4);

beforeEach(() => {
  h.user = { id: "u1", name: "L'admin", email: "a@b.c", role: "SUPERADMIN", active: true, passwordHash: MOT_DE_PASSE };
  h.memberships = [{ organizationId: "org_principale", role: "SUPERADMIN", actif: true }];
  h.cookie = undefined;
  h.statuts = {};
  h.orgSousTraitant = null;
  viderCacheStatut();
});

describe("T7.9 — connexion", () => {
  it("Exemple (un seul Membership) : orgId = org_principale, rôle = celui du Membership (= User.role)", async () => {
    expect(await authorize("r1@b.c")).toEqual(expect.objectContaining({ id: "u1", role: "SUPERADMIN", orgId: "org_principale", doit2fa: false }));
  });
  it("dernier choix (cookie) respecté s'il est un Membership actif ; rôle de CE Membership", async () => {
    h.memberships.push({ organizationId: "org_b", role: "COMPTABLE", actif: true });
    h.cookie = "org_b";
    expect(await authorize("r2@b.c")).toEqual(expect.objectContaining({ orgId: "org_b", role: "COMPTABLE", doit2fa: true }));
    h.cookie = "org_inconnue";
    expect(await authorize("r3@b.c")).toEqual(expect.objectContaining({ orgId: "org_principale", role: "SUPERADMIN" }));
  });
  it("aucun Membership actif → connexion refusée", async () => {
    h.memberships = [{ organizationId: "org_principale", role: "ADMIN", actif: false }];
    expect(await authorize("r4@b.c")).toBeNull();
  });
  it("compte du portail : inchangé (pas de choix d'organisation)", async () => {
    h.user = { ...h.user!, role: "SOUS_TRAITANT", sousTraitantId: "st1" };
    h.memberships = [];
    expect(await authorize("r5@b.c")).toEqual(expect.objectContaining({ role: "SOUS_TRAITANT", orgId: undefined }));
  });
});

describe("T7.9 — changement d'organisation (jwt, trigger update)", () => {
  const jeton = () => ({ uid: "u1", role: "SUPERADMIN", orgId: "org_principale", doit2fa: false });
  it("Membership actif → orgId et rôle effectif changent", async () => {
    h.memberships.push({ organizationId: "org_b", role: "ADMIN", actif: true });
    const t = await cfg().callbacks.jwt({ token: jeton(), trigger: "update", session: { orgId: "org_b" } });
    expect(t).toEqual(expect.objectContaining({ orgId: "org_b", role: "ADMIN" }));
  });
  it("sans Membership actif (ou inexistant) → jeton inchangé (refus)", async () => {
    h.memberships.push({ organizationId: "org_c", role: "ADMIN", actif: false });
    for (const orgId of ["org_c", "org_x"]) {
      const t = await cfg().callbacks.jwt({ token: jeton(), trigger: "update", session: { orgId } });
      expect(t).toEqual(expect.objectContaining({ orgId: "org_principale", role: "SUPERADMIN" }));
    }
  });
  it("lecture ordinaire (sans trigger) : jeton d'avant T7.9 sans orgId gardé tel quel", async () => {
    const t = await cfg().callbacks.jwt({ token: { uid: "u1", role: "ADMIN" } });
    expect(t).toEqual({ uid: "u1", role: "ADMIN" });
  });
});

describe("Module 13 R15/R17 — entreprise suspendue ou fermée", () => {
  it("seule entreprise suspendue → refus avec message (code entreprise_suspendue), après le mot de passe", async () => {
    h.memberships = [{ organizationId: "org_b", role: "ADMIN", actif: true }];
    h.statuts = { org_b: "SUSPENDUE" };
    await expect(authorize("s1@b.c")).rejects.toMatchObject({ code: "entreprise_suspendue" });
    h.statuts = { org_b: "FERMEE" };
    viderCacheStatut();
    await expect(authorize("s2@b.c")).rejects.toMatchObject({ code: "entreprise_fermee" });
  });
  it("mauvais mot de passe : refus ordinaire (le statut n'est jamais révélé)", async () => {
    h.memberships = [{ organizationId: "org_b", role: "ADMIN", actif: true }];
    h.statuts = { org_b: "SUSPENDUE" };
    expect(await cfg().providers[0].authorize({ email: "s3@b.c", password: "faux" })).toBeNull();
  });
  it("membre aussi d'une autre entreprise : connecté dans celle qui est active (même si le cookie vise la suspendue)", async () => {
    h.memberships.push({ organizationId: "org_b", role: "ADMIN", actif: true });
    h.statuts = { org_b: "SUSPENDUE" };
    h.cookie = "org_b";
    expect(await authorize("s4@b.c")).toEqual(expect.objectContaining({ orgId: "org_principale" }));
  });
  it("Exemple : jamais bloquée, même si un statut était lu", async () => {
    h.statuts = { org_principale: "SUSPENDUE" };
    expect(await authorize("s5@b.c")).toEqual(expect.objectContaining({ orgId: "org_principale" }));
  });
  it("changement d'organisation vers une entreprise suspendue → jeton inchangé", async () => {
    h.memberships.push({ organizationId: "org_b", role: "ADMIN", actif: true });
    h.statuts = { org_b: "SUSPENDUE" };
    const t = await cfg().callbacks.jwt({ token: { uid: "u1", role: "SUPERADMIN", orgId: "org_principale" }, trigger: "update", session: { orgId: "org_b" } });
    expect(t).toEqual(expect.objectContaining({ orgId: "org_principale", role: "SUPERADMIN" }));
  });
  it("compte du portail d'une entreprise suspendue : connexion refusée ; session marquée portailSuspendu", async () => {
    h.user = { ...h.user!, role: "SOUS_TRAITANT", sousTraitantId: "st1" };
    h.memberships = [];
    h.orgSousTraitant = "org_b";
    h.statuts = { org_b: "SUSPENDUE" };
    await expect(authorize("s6@b.c")).rejects.toMatchObject({ code: "entreprise_suspendue" });
    const t = await cfg().callbacks.jwt({ token: { uid: "u-st-1", role: "SOUS_TRAITANT" } });
    expect(t).toEqual(expect.objectContaining({ portailSuspendu: true }));
  });
});
