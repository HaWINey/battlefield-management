/**
 * I6 : changement après signature → brouillon d'avenant → nouvelle référence à l'acceptation (sans base : prismaOrg et
 * réglages simulés en mémoire).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import demoCuisine from "../fixtures/demo-cuisine.json";
import { CATALOGUE_PILOTE } from "../materials/catalogue";
import { choixParDefaut, configSceneSchema } from "../scene/schema";

const scene4 = configSceneSchema.parse(demoCuisine);
const scene6 = configSceneSchema.parse({ ...demoCuisine, plafond: (demoCuisine as { plafond: number }).plafond + 12 });
const DOSSERET2 = CATALOGUE_PILOTE.find((f) => f.famille === "dosserets" && f.cle !== scene4.finis.dosseret?.defaut)!;

const h = vi.hoisted(() => ({
  version: 6,
  signatures: [] as Record<string, unknown>[],
  envois: [] as Record<string, unknown>[],
  avenants: [] as Record<string, unknown>[],
  todos: [] as Record<string, unknown>[],
  activites: [] as string[],
  documents: 0,
}));

vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => ({
    orgId: "org_test",
    db: {
      quote: { findMany: async () => [{ id: "q1", numero: "SOU-2026-0100", signedAt: new Date("2026-11-01T12:00:00Z") }] },
      configurateur: { findUnique: async () => ({ titre: "Cuisine Démo", leadId: "lead1", clientId: null }) },
      configurateurVersion: { findUnique: async ({ where }: { where: { configurateurId_version: { version: number } } }) => ({ scene: where.configurateurId_version.version >= 6 ? scene6 : scene4 }) },
      configurateurChoix: { findFirst: async () => h.envois.at(-1) ?? null },
      configurateurSignature: {
        findFirst: async () => [...h.signatures].sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime())[0] ?? null,
        findMany: async () => [...h.signatures].sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime()),
        findUnique: async ({ where }: { where: { quoteId?: string; changeOrderId?: string } }) => h.signatures.find((s) => (where.quoteId ? s.quoteId === where.quoteId : s.changeOrderId === where.changeOrderId)) ?? null,
        create: async ({ data }: { data: Record<string, unknown> }) => { const l = { id: `sig${h.signatures.length + 1}`, createdAt: new Date(Date.now() + h.signatures.length), ...data }; h.signatures.push(l); return l; },
      },
      project: { findUnique: async () => ({ id: "proj1", name: "Cuisine Démo", numero: "P-12", responsableId: "u2" }) },
      changeOrder: {
        findMany: async ({ where }: { where: { id?: { in: string[] }; configurateur3d?: { path: string[]; equals: string } } }) =>
          where.id ? h.avenants.filter((a) => where.id!.in.includes(a.id as string))
            : where.configurateur3d ? h.avenants.filter((a) => (a.configurateur3d as { configurateurId?: string } | null)?.configurateurId === where.configurateur3d!.equals) : h.avenants,
        findUnique: async ({ where }: { where: { id: string } }) => h.avenants.find((a) => a.id === where.id) ?? null,
        create: async ({ data }: { data: Record<string, unknown> }) => { const a = { id: `av${h.avenants.length + 1}`, createdAt: new Date(), signedAt: null, ...data }; h.avenants.push(a); return a; },
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => { const a = h.avenants.find((x) => x.id === where.id)!; Object.assign(a, data); return a; },
      },
      todo: { create: async ({ data }: { data: Record<string, unknown> }) => { h.todos.push(data); return data; } },
      activity: { create: async ({ data }: { data: { contenu: string } }) => { h.activites.push(data.contenu); return data; } },
      folder: { findFirst: async () => ({ id: "dossier3d" }) },
      document: { create: async () => ({ id: `doc${++h.documents}` }) },
    },
  }),
}));
vi.mock("./service", async () => {
  const { completerChoix } = await import("../scene/schema");
  class ErreurConfigurateur extends Error {}
  return {
    ErreurConfigurateur,
    baseCrm: () => "https://crm.exemple",
    catalogueOrg: async () => CATALOGUE_PILOTE,
    chargerConfigurateur: async () => ({ id: "cfg1", titre: "Cuisine Démo", version: h.version, scene: h.version >= 6 ? scene6 : scene4, projectId: null }),
    choixDeLigne: (scene: Parameters<typeof completerChoix>[0], l: { variantes: Record<string, string>; finis: Record<string, string> }) => completerChoix(scene, { variantes: l.variantes, finis: l.finis }),
  };
});
vi.mock("./estimation", async () => ({ pertesOrg: async () => (await import("../metre")).PERTES_DEFAUT }));
vi.mock("@/lib/projects/terrain", () => ({ numeroAvenant: (p: string, ex: string[]) => `AV-${p}-${ex.length + 1}` }));
vi.mock("@/lib/storage", () => ({ stockage: () => ({ put: async () => undefined }), nouvelleCle: async (n: string) => `cle/${n}` }));
vi.mock("sharp", () => ({ default: () => ({ flatten: () => ({ png: () => ({ toBuffer: async () => Buffer.from("plan") }) }) }) }));

import { changementsApresSignature, preparerAvenantConfigurateur, referenceApresAvenant } from "./avenant";
import { signatureDeConfigurateur, signaturesDeProjet } from "./signature";

const ADMIN = { id: "u1", nom: "L'admin" };

beforeEach(() => {
  h.version = 6;
  h.signatures = [{ id: "sig0", configurateurId: "cfg1", quoteId: "q1", projectId: "proj1", version: 4, choix: choixParDefaut(scene4), recapitulatif: "", imageDocumentIds: [], planDocumentId: null, createdAt: new Date("2026-11-01T12:00:00Z") }];
  h.envois = [];
  h.avenants = [];
  h.todos = [];
  h.activites = [];
});

describe("changements depuis la signature", () => {
  it("version courante = signée, mêmes choix : aucun changement, avenant refusé", async () => {
    h.version = 4;
    const r = await changementsApresSignature("cfg1");
    expect(r?.changements.aucun).toBe(true);
    await expect(preparerAvenantConfigurateur("cfg1", ADMIN)).rejects.toThrow(/Aucun changement/);
  });

  it("nouvelle version + nouveaux choix du client après la signature : plan, choix et écarts du métré", async () => {
    h.envois = [{ id: "ch9", createdAt: new Date("2026-11-20T12:00:00Z"), variantes: {}, finis: { dosseret: DOSSERET2.cle } }];
    const r = (await changementsApresSignature("cfg1"))!;
    expect(r.versionSignee).toBe(4);
    expect(r.versionCourante).toBe(6);
    expect(r.choixCourants.genre).toBe("client");
    expect(r.changements.scene.some((l) => l.startsWith("Plafond"))).toBe(true);
    expect(r.changements.choix.some((l) => l.includes(DOSSERET2.nom))).toBe(true);
    expect(r.changements.metre.length).toBeGreaterThan(0);
  });
});

describe("préparer l'avenant puis l'accepter", () => {
  it("brouillon à 0 $, tâche, mise à jour au 2e appel ; à l'acceptation la version 6 devient la référence", async () => {
    const a = await preparerAvenantConfigurateur("cfg1", ADMIN);
    expect(a).toMatchObject({ numero: "AV-P-12-1", nouveau: true, version: 6, depuisVersion: 4, projectId: "proj1" });
    expect(h.avenants[0]).toMatchObject({ status: "BROUILLON", projectId: "proj1" });
    expect(Number(h.avenants[0].montant)).toBe(0);
    expect(String(h.avenants[0].description)).toMatch(/version signée 4 → version 6/);
    expect(String(h.avenants[0].description)).not.toMatch(/\$/);
    expect(h.todos).toHaveLength(1);
    expect(h.avenants[0].configurateur3d).toMatchObject({ configurateurId: "cfg1", version: 6, depuisVersion: 4 });

    const b = await preparerAvenantConfigurateur("cfg1", ADMIN);
    expect(b).toMatchObject({ avenantId: a.avenantId, nouveau: false });
    expect(h.avenants).toHaveLength(1);
    expect(h.todos).toHaveLength(1);

    // pas encore accepté : rien
    expect(await referenceApresAvenant(a.avenantId)).toBeNull();
    // signé en ligne par le client
    Object.assign(h.avenants[0], { status: "ACCEPTE", signedAt: new Date("2026-11-25T12:00:00Z") });
    const ref = (await referenceApresAvenant(a.avenantId))!;
    expect(ref).toMatchObject({ version: 6, numero: "AV-P-12-1", deja: false });
    expect(h.signatures.at(-1)).toMatchObject({ changeOrderId: a.avenantId, version: 6 });
    expect(h.signatures.at(-1)!.quoteId).toBeUndefined();
    expect(ref.lien).toMatch(new RegExp(`/conception/signee/avenant_${a.avenantId}/[0-9a-f]{24}$`));
    expect((await referenceApresAvenant(a.avenantId))!.deja).toBe(true);

    const s = (await signatureDeConfigurateur("cfg1"))!;
    expect(s).toMatchObject({ version: 6, numero: "AV-P-12-1", avenantId: a.avenantId });
    const projet = await signaturesDeProjet("proj1");
    expect(projet.map((x) => x.version)).toEqual([6, 4]);
    // la nouvelle référence ne montre plus de changement
    const apres = (await changementsApresSignature("cfg1"))!;
    expect(apres.versionSignee).toBe(6);
    expect(apres.changements.aucun).toBe(true);
  });

  it("avenant non préparé depuis le configurateur : la référence ne bouge pas", async () => {
    h.avenants = [{ id: "avX", numero: "AV-9", status: "ACCEPTE", signedAt: new Date(), projectId: "proj1", createdAt: new Date() }];
    expect(await referenceApresAvenant("avX")).toBeNull();
  });
});
