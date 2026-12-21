/**
 * I1 : version signée du configurateur. Envoi figé, choix gardés, images au dossier du projet, idempotence, lien de la
 * conception de référence (sans base : prismaOrg simulé en mémoire, carte graphique simulée).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import demoCuisine from "../fixtures/demo-cuisine.json";
import { CATALOGUE_PILOTE } from "../materials/catalogue";
import { configSceneSchema } from "../scene/schema";

const h = vi.hoisted(() => ({
  quote: null as null | Record<string, unknown>,
  configurateurs: [] as Record<string, unknown>[],
  envois: [] as Record<string, unknown>[],
  signatures: [] as Record<string, unknown>[],
  documents: [] as Record<string, unknown>[],
  docMaj: [] as Record<string, unknown>[],
  activites: [] as string[],
  rendus: 0,
  versionsDemandees: [] as number[],
}));

vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => ({
    orgId: "org_test",
    db: {
      quote: { findUnique: async () => h.quote, findMany: async () => (h.quote ? [{ id: h.quote.id, numero: h.quote.numero, signedAt: h.quote.signedAt }] : []) },
      estimate: { findFirst: async () => ({ id: "est1" }) },
      configurateur: { findFirst: async ({ where }: { where: Record<string, unknown> }) => h.configurateurs.find((c) => Object.entries(where).every(([k, v]) => k === "statut" || c[k] === v)) ?? null },
      configurateurChoix: { findMany: async () => h.envois },
      configurateurVersion: { findUnique: async ({ where }: { where: { configurateurId_version: { version: number } } }) => { h.versionsDemandees.push(where.configurateurId_version.version); return { scene: demoCuisine }; } },
      configurateurSignature: {
        findUnique: async ({ where }: { where: { quoteId: string } }) => h.signatures.find((s) => s.quoteId === where.quoteId) ?? null,
        findFirst: async () => h.signatures.at(-1) ?? null,
        findMany: async () => h.signatures,
        create: async ({ data }: { data: Record<string, unknown> }) => { const l = { id: `sig${h.signatures.length + 1}`, createdAt: new Date(), ...data }; h.signatures.push(l); return l; },
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => { const l = h.signatures.find((x) => x.id === where.id)!; Object.assign(l, data); return l; },
      },
      folder: { findFirst: async () => ({ id: "dossier3d" }), create: async () => ({ id: "dossier3d" }) },
      document: {
        create: async ({ data }: { data: Record<string, unknown> }) => { const d = { id: `doc${h.documents.length + 1}`, ...data }; h.documents.push(d); return d; },
        updateMany: async (a: Record<string, unknown>) => { h.docMaj.push(a); return { count: 1 }; },
      },
      activity: { create: async ({ data }: { data: { contenu: string } }) => { h.activites.push(data.contenu); return data; } },
    },
  }),
}));
vi.mock("@/lib/storage", () => ({ stockage: () => ({ put: async () => undefined }), nouvelleCle: async (n: string) => `cle/${n}` }));
vi.mock("./service", async () => {
  const { completerChoix } = await import("../scene/schema");
  return {
    baseCrm: () => "https://crm.exemple",
    catalogueOrg: async () => CATALOGUE_PILOTE,
    choixDeLigne: (scene: Parameters<typeof completerChoix>[0], l: { variantes: Record<string, string>; finis: Record<string, string> }) => completerChoix(scene, { variantes: l.variantes, finis: l.finis }),
  };
});
vi.mock("sharp", () => ({ default: () => ({ flatten: () => ({ png: () => ({ toBuffer: async () => Buffer.from("plan") }) }) }) }));
vi.mock("./rendu-gpu", () => ({
  rendreSurServeur: async (_id: string, travaux: { vue: string }[], opts: { scene?: unknown }) => {
    h.rendus++;
    if (!opts.scene) throw new Error("scène de la version signée attendue");
    return { version: 9, erreurs: [], images: travaux.map((t) => ({ vue: t.vue, photo: false, png: Buffer.from("png"), type: "image/png", ms: 1 })) };
  },
}));

import { chargerConceptionSignee, figerVersionSignee, signaturesDeProjet, signerConceptionSignee, verifierConceptionSignee } from "./signature";
import { envoiAFiger, etatVersion, libelleConceptionSignee } from "../signee";

const SCENE = configSceneSchema.parse(demoCuisine);
const ZONE = SCENE.zones.find((z) => (z.variantes?.length ?? 0) > 1)!;
const AUTRE = ZONE.variantes!.find((v) => v.id !== (ZONE.defaut ?? ZONE.variantes![0].id))!;
const t = (min: number) => new Date(Date.UTC(2026, 11, 1, 12, min));

beforeEach(() => {
  process.env.AUTH_SECRET = "secret-de-test";
  h.quote = { id: "q1", numero: "SOU-2026-0100", signedAt: t(90), leadId: "lead1", clientId: "cl1", projectId: "proj1" };
  h.configurateurs = [{ id: "cfg1", titre: "Cuisine Démo", version: 9, leadId: "lead1", clientId: "cl1", projectId: null, estimateId: "est1" }];
  h.envois = [];
  h.signatures = [];
  h.documents = [];
  h.docMaj = [];
  h.activites = [];
  h.rendus = 0;
  h.versionsDemandees = [];
});

describe("code pur", () => {
  it("envoi à figer : le plus récent appliqué, sinon le plus récent", () => {
    const a = { id: "a", createdAt: t(1), traiteLe: t(2) }, b = { id: "b", createdAt: t(5), traiteLe: null }, c = { id: "c", createdAt: t(3), traiteLe: null };
    expect(envoiAFiger([b, a, c])?.id).toBe("a");
    expect(envoiAFiger([c, b])?.id).toBe("b");
    expect(envoiAFiger([])).toBeNull();
  });
  it("état d'une version par rapport à la signature", () => {
    expect(etatVersion(7, 7)).toBe("signee");
    expect(etatVersion(8, 7)).toBe("apres-signature");
    expect(etatVersion(6, 7)).toBeNull();
    expect(etatVersion(7, null)).toBeNull();
    expect(libelleConceptionSignee(7)).toBe("Conception 3D de référence (version 7)");
  });
  it("lien signé de la soumission", () => {
    expect(verifierConceptionSignee("q1", signerConceptionSignee("q1"))).toBe(true);
    expect(verifierConceptionSignee("q2", signerConceptionSignee("q1"))).toBe(false);
  });
});

describe("figer à la signature", () => {
  it("fige la version du dernier envoi du client avec SES choix, images et plan au dossier du projet", async () => {
    h.envois = [{ id: "ch1", createdAt: t(10), traiteLe: null, variantes: { [ZONE.id]: AUTRE.id }, finis: {}, imageDocumentId: "docClient", partage: { versionFigee: 4 } }];
    const r = await figerVersionSignee("q1");
    expect(r).toMatchObject({ version: 4, deja: false, configurateurId: "cfg1" });
    expect(h.versionsDemandees).toEqual([4]);
    const s = h.signatures[0] as { version: number; choixId: string; choix: { variantes: Record<string, string> }; imageDocumentIds: string[]; planDocumentId: string; projectId: string; recapitulatif: string };
    expect(s.choixId).toBe("ch1");
    expect(s.choix.variantes[ZONE.id]).toBe(AUTRE.id);
    expect(s.projectId).toBe("proj1");
    expect(s.imageDocumentIds[0]).toBe("docClient");
    expect(s.imageDocumentIds.length).toBeGreaterThan(1);
    expect(s.planDocumentId).toBeTruthy();
    expect(s.recapitulatif).toContain(`${ZONE.titre} : ${AUTRE.titre}`);
    expect(h.documents.every((d) => d.projectId === "proj1" && d.folderId === "dossier3d")).toBe(true);
    expect(h.docMaj[0]).toMatchObject({ where: { id: "docClient", projectId: null }, data: { projectId: "proj1" } });
    expect(h.activites[0]).toContain("Conception 3D de référence (version 4)");
  });

  it("sans envoi du client : version courante, choix par défaut", async () => {
    const r = await figerVersionSignee("q1");
    expect(r?.version).toBe(9);
    expect((h.signatures[0] as { choixId: string | null }).choixId).toBeNull();
  });

  it("idempotente : un deuxième appel ne refait rien (rattache seulement le projet)", async () => {
    h.quote = { ...h.quote, projectId: null };
    await figerVersionSignee("q1");
    const docs = h.documents.length;
    h.quote = { ...h.quote, projectId: "proj2" };
    const r = await figerVersionSignee("q1");
    expect(r?.deja).toBe(true);
    expect(h.signatures).toHaveLength(1);
    expect(h.documents.length).toBe(docs);
    expect((h.signatures[0] as { projectId: string }).projectId).toBe("proj2");
  });

  it("rien à figer : soumission non signée, ou aucun configurateur", async () => {
    h.quote = { ...h.quote, signedAt: null };
    expect(await figerVersionSignee("q1")).toBeNull();
    h.quote = { ...h.quote, signedAt: t(90) };
    h.configurateurs = [];
    expect(await figerVersionSignee("q1")).toBeNull();
    expect(h.signatures).toHaveLength(0);
  });

  it("carte graphique absente : la version est quand même figée (plan seulement)", async () => {
    const r = await figerVersionSignee("q1", { rendre: false });
    expect(r?.images).toBe(1);
    expect(h.rendus).toBe(0);
  });
});

describe("lecture", () => {
  it("fiche projet et page publique", async () => {
    h.envois = [{ id: "ch1", createdAt: t(10), traiteLe: t(11), variantes: { [ZONE.id]: AUTRE.id }, finis: {}, imageDocumentId: null, partage: { versionFigee: 4 } }];
    await figerVersionSignee("q1");
    const p = await signaturesDeProjet("proj1");
    expect(p[0]).toMatchObject({ version: 4, numero: "SOU-2026-0100", libelle: "Conception 3D de référence (version 4)" });
    expect(p[0].lien).toMatch(/\/conception\/signee\/q1\/[0-9a-f]{24}$/);
    const c = await chargerConceptionSignee("q1", signerConceptionSignee("q1"));
    expect(c?.version).toBe(4);
    expect(c?.choix.variantes[ZONE.id]).toBe(AUTRE.id);
    expect(await chargerConceptionSignee("q1", "mauvaise")).toBeNull();
  });
});
