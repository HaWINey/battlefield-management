/**
 * Authentification par clé : la LIGNE donne l'organisation, la clé est relue dans cette organisation seulement, et le
 * créateur est revérifié (actif, ADMIN / SUPERADMIN de CETTE organisation) à chaque appel. Base simulée.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  type Ligne = { id: string; organizationId: string; nom: string; prefixe: string; creeParId: string; empreinte: string; createdAt: Date; revoqueeAt: Date | null; expireAt: Date | null; derniereUtilisation: Date | null };
  const lignes: Ligne[] = [];
  const db = {
    cleApi: {
      findFirst: vi.fn(async ({ where }: { where: { organizationId: string; empreinte: string } }) =>
        lignes.find((l) => l.organizationId === where.organizationId && l.empreinte === where.empreinte) ?? null),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
  };
  return { lignes, db, autorises: new Map<string, string>(), revocationGlobale: null as number | null };
});

vi.mock("@/lib/prisma", () => ({ prisma: h.db }));
vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/organisation/ligne", () => ({
  orgDeLigne: vi.fn(async (_t: string, _c: string, v: string) => h.lignes.find((l) => l.empreinte === v)?.organizationId ?? null),
}));
// Créateur autorisé = (userId, orgId) dans h.autorises avec un rôle d'administrateur.
vi.mock("@/lib/mcp/oauth", () => ({
  revocationGlobaleLe: vi.fn(async () => h.revocationGlobale),
  utilisateurAutorise: vi.fn(async (userId: string, orgId: string) => {
    const role = h.autorises.get(`${userId}|${orgId}`);
    return role ? { id: userId, name: "Admin", email: "a@x.test", role, active: true, orgId } : null;
  }),
}));

import { authentifierCle } from "./auth";
import { genererCle } from "./cles";

const MAINTENANT = new Date("2026-12-19T12:00:00Z");

function ajouter(orgId: string, creeParId: string, extra: Partial<(typeof h.lignes)[number]> = {}) {
  const g = genererCle();
  h.lignes.push({ id: `cle_${h.lignes.length}`, organizationId: orgId, nom: "Essai", prefixe: g.prefixe, creeParId, empreinte: g.empreinte, createdAt: new Date("2026-12-01T00:00:00Z"), revoqueeAt: null, expireAt: null, derniereUtilisation: null, ...extra });
  return g.cle;
}

beforeEach(() => {
  h.lignes.length = 0;
  h.autorises.clear();
  h.revocationGlobale = null;
  vi.clearAllMocks();
});

describe("authentifierCle", () => {
  it("clé valide d'un administrateur → identité du créateur, organisation de la clé", async () => {
    h.autorises.set("u1|org_a", "ADMIN");
    const cle = ajouter("org_a", "u1");
    const a = await authentifierCle(cle, MAINTENANT);
    expect(a).toMatchObject({ orgId: "org_a", user: { id: "u1", role: "ADMIN" }, cle: { nom: "Essai" } });
    // La relecture est filtrée sur l'organisation de la ligne (prismaPourOrg injecte organizationId).
    expect(h.db.cleApi.findFirst.mock.calls[0][0].where.organizationId).toBe("org_a");
    expect(h.db.cleApi.updateMany).toHaveBeenCalledTimes(1);
  });

  it("clé inconnue, mal formée ou jeton OAuth → refusée sans lire la clé", async () => {
    expect(await authentifierCle(genererCle().cle, MAINTENANT)).toBeNull();
    expect(await authentifierCle("bmx.abc.def", MAINTENANT)).toBeNull();
    expect(await authentifierCle("", MAINTENANT)).toBeNull();
    expect(h.db.cleApi.findFirst).not.toHaveBeenCalled();
  });

  it("révoquée ou expirée → refusée", async () => {
    h.autorises.set("u1|org_a", "SUPERADMIN");
    const revoquee = ajouter("org_a", "u1", { revoqueeAt: new Date("2026-12-18") });
    const expiree = ajouter("org_a", "u1", { expireAt: new Date("2026-12-19T11:59:59Z") });
    const future = ajouter("org_a", "u1", { expireAt: new Date("2027-01-01") });
    expect(await authentifierCle(revoquee, MAINTENANT)).toBeNull();
    expect(await authentifierCle(expiree, MAINTENANT)).toBeNull();
    expect(await authentifierCle(future, MAINTENANT)).not.toBeNull();
  });

  it("créateur rétrogradé, désactivé ou retiré de l'organisation → la clé cesse de marcher", async () => {
    const cle = ajouter("org_a", "u1");
    h.autorises.set("u1|org_a", "ADMIN");
    expect(await authentifierCle(cle, MAINTENANT)).not.toBeNull();
    h.autorises.delete("u1|org_a"); // utilisateurAutorise → null (rôle OFFICE, compte inactif ou appartenance inactive)
    expect(await authentifierCle(cle, MAINTENANT)).toBeNull();
  });

  it("isolation : le créateur est vérifié dans l'organisation DE LA CLÉ, jamais une autre", async () => {
    // u1 est administrateur de org_b mais sa clé appartient à org_a où il ne l'est pas (ou plus).
    h.autorises.set("u1|org_b", "ADMIN");
    const cle = ajouter("org_a", "u1");
    expect(await authentifierCle(cle, MAINTENANT)).toBeNull();
    h.autorises.set("u1|org_a", "ADMIN");
    expect((await authentifierCle(cle, MAINTENANT))?.orgId).toBe("org_a");
  });

  it("[F1] révocation d'urgence globale du connecteur : clés créées avant refusées (toutes organisations), clé créée après acceptée", async () => {
    h.autorises.set("u1|org_a", "ADMIN");
    h.autorises.set("u2|org_b", "SUPERADMIN");
    const avantA = ajouter("org_a", "u1", { createdAt: new Date("2026-12-10T00:00:00Z") });
    const avantB = ajouter("org_b", "u2", { createdAt: new Date("2026-12-10T00:00:00Z") });
    const apres = ajouter("org_a", "u1", { createdAt: new Date("2026-12-15T00:00:01Z") });
    expect(await authentifierCle(avantA, MAINTENANT)).not.toBeNull();
    h.revocationGlobale = new Date("2026-12-15T00:00:00Z").getTime();
    expect(await authentifierCle(avantA, MAINTENANT)).toBeNull();
    expect(await authentifierCle(avantB, MAINTENANT)).toBeNull();
    expect(await authentifierCle(apres, MAINTENANT)).not.toBeNull();
  });

  it("dernière utilisation notée au plus une fois par minute", async () => {
    h.autorises.set("u1|org_a", "ADMIN");
    const cle = ajouter("org_a", "u1", { derniereUtilisation: new Date("2026-12-19T11:59:30Z") });
    await authentifierCle(cle, MAINTENANT);
    expect(h.db.cleApi.updateMany).not.toHaveBeenCalled();
  });
});
