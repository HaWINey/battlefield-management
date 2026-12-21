/**
 * Lot I3 — webhook Lead Ads routé par page (sans base) : page de Exemple → Exemple ; page d'une liaison ACTIVE → son
 * entreprise ; page demandée mais pas approuvée, ou inconnue → lead IGNORÉ (rien lu chez Meta, rien créé).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";

const h = vi.hoisted(() => ({
  liaisons: new Map<string, { organizationId: string; etat: string }>(),
  traites: [] as { org: string; leadgen: string }[],
  org: "" as string,
}));
vi.mock("@/lib/integrations/liaisons-pub-db", () => ({ orgDuNumeroActif: async (_t: string, n: string) => h.liaisons.get(n) ?? null, numeroDejaLieAilleurs: async () => false }));
vi.mock("@/lib/organisation/contexte", () => ({
  getOrgId: async () => h.org,
  avecOrganisation: async (org: string, f: () => Promise<unknown>) => {
    const avant = h.org;
    h.org = org;
    try {
      return await f();
    } finally {
      h.org = avant;
    }
  },
}));
vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => ({ orgId: h.org, db: { lead: { findFirst: async () => null, update: async () => ({}) }, activity: { create: async () => ({}) } } }),
}));
vi.mock("@/lib/marketing/meta-ads", () => ({
  fetchMetaLead: async (id: string) => {
    if (id.startsWith("ERR")) throw new Error("Meta L: (#17) User request limit reached");
    h.traites.push({ org: h.org, leadgen: id });
    return { id, created_time: "", field_data: [{ name: "full_name", values: ["France Essai"] }] };
  },
  nomFormulaireMeta: async () => null,
}));
vi.mock("@/lib/lead-intake", () => ({ creerLeadEntrant: async () => ({ leadId: `lead-${h.org}`, contacted: false, emailed: false }), telephoneValide: () => false }));
vi.mock("@/lib/sms", () => ({ toE164: (t: string) => t }));
// Lot 11 : aucune ligne CanalEntrant (table vide) → la page de Exemple (META_PAGE_ID) reste à Exemple. Une page inconnue va
// à Exemple (dite au journal) tant qu'aucune autre compagnie n'a de page ACTIVE, sinon elle est rejetée (+ alerte).
vi.mock("@/lib/prisma", () => ({
  prisma: {},
  prismaPlateforme: {
    $queryRaw: async (bouts: TemplateStringsArray, ...v: string[]) =>
      bouts.join("?").includes('"LiaisonPub"') && [...h.liaisons.values()].some((l) => l.etat === "ACTIVE" && l.organizationId !== v[0]) ? [{ un: 1 }] : [],
  },
}));
vi.mock("@/lib/notify-admin", () => ({ alerterBug: async () => true }));

import { orgDeLaPageMeta } from "@/lib/organisation/canaux";
import { POST } from "./route";

const SECRET = "secret-app-meta";
function requete(entrees: { page: string; leadgen: string }[]) {
  const corps = JSON.stringify({ object: "page", entry: entrees.map((e) => ({ id: e.page, time: 1, changes: [{ field: "leadgen", value: { leadgen_id: e.leadgen, page_id: e.page } }] })) });
  const sig = "sha256=" + createHmac("sha256", SECRET).update(corps, "utf8").digest("hex");
  return new Request("https://x/api/webhooks/meta-leads", { method: "POST", body: corps, headers: { "x-hub-signature-256": sig } });
}

beforeEach(() => {
  h.liaisons.clear();
  h.traites.length = 0;
  vi.stubEnv("META_APP_SECRET", SECRET);
  vi.stubEnv("META_PAGE_ID", "100");
});

describe("organisation d'une page Meta", () => {
  it("Exemple, entreprise active, demande non approuvée, inconnue", async () => {
    h.liaisons.set("200", { organizationId: "org_b", etat: "ACTIVE" });
    h.liaisons.set("300", { organizationId: "org_c", etat: "DEMANDEE" });
    expect(await orgDeLaPageMeta("100")).toBe("org_principale");
    expect(await orgDeLaPageMeta("200")).toBe("org_b");
    expect(await orgDeLaPageMeta("300")).toBeNull();
    expect(await orgDeLaPageMeta("999")).toBeNull();
    expect(await orgDeLaPageMeta(null)).toBeNull(); // lot 11 : sans page = rejet, plus « par défaut chez Exemple »
    expect(await orgDeLaPageMeta("")).toBeNull();
  });
  it("sans META_PAGE_ID, aucune autre compagnie avec une page active : page inconnue = Exemple (dite au journal), page en demande = ignorée", async () => {
    vi.stubEnv("META_PAGE_ID", "");
    h.liaisons.set("300", { organizationId: "org_c", etat: "DEMANDEE" });
    expect(await orgDeLaPageMeta("999")).toBe("org_principale");
    expect(await orgDeLaPageMeta("300")).toBeNull();
  });
});

describe("webhook", () => {
  it("chaque lead est traité dans l'organisation de SA page ; page non approuvée ignorée sans lecture", async () => {
    h.liaisons.set("200", { organizationId: "org_b", etat: "ACTIVE" });
    h.liaisons.set("300", { organizationId: "org_c", etat: "INVITATION_ENVOYEE" });
    const res = await POST(requete([{ page: "100", leadgen: "L1" }, { page: "200", leadgen: "L2" }, { page: "300", leadgen: "L3" }, { page: "999", leadgen: "L4" }]));
    const j = (await res.json()) as { results: { leadgenId: string; leadId?: string; skipped?: string }[] };
    expect(h.traites).toEqual([{ org: "org_principale", leadgen: "L1" }, { org: "org_b", leadgen: "L2" }]);
    expect(j.results).toEqual([
      { leadgenId: "L1", leadId: "lead-org_principale" },
      { leadgenId: "L2", leadId: "lead-org_b" },
      { leadgenId: "L3", skipped: "page non liée" },
      { leadgenId: "L4", skipped: "page non liée" },
    ]);
  });
  it("un lead non importé → 500 pour que Meta renvoie la notification ; les autres sont importés", async () => {
    const res = await POST(requete([{ page: "100", leadgen: "L1" }, { page: "100", leadgen: "ERR2" }]));
    expect(res.status).toBe(500);
    const j = (await res.json()) as { results: { leadgenId: string; leadId?: string; error?: string }[] };
    expect(j.results[0]).toEqual({ leadgenId: "L1", leadId: "lead-org_principale" });
    expect(j.results[1].error).toMatch(/limit/);
  });
  it("tout importé → 200", async () => {
    expect((await POST(requete([{ page: "100", leadgen: "L1" }]))).status).toBe(200);
  });
  it("signature invalide : refus, rien de traité", async () => {
    const r = requete([{ page: "100", leadgen: "L1" }]);
    const faux = new Request(r.url, { method: "POST", body: await r.text(), headers: { "x-hub-signature-256": "sha256=" + "0".repeat(64) } });
    expect((await POST(faux)).status).toBe(401);
    expect(h.traites).toEqual([]);
  });
});
