/**
 * Lots I4 / I3 — cycle de vie des liaisons pub (sans base ni réseau : Google / Meta simulés).
 * Approuver Google = invitation du MCC (lien déjà actif : confirmation exigée) ; approuver Meta = accès vérifié ;
 * rien n'est lu chez Google / Meta avant l'approbation ; numéros de Exemple refusés ; refus avec motif.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LiaisonPub } from "@prisma/client";

const h = vi.hoisted(() => ({
  liaisons: new Map<string, Record<string, unknown>>(),
  maj: [] as { id: string; data: Record<string, unknown> }[],
  appels: [] as string[],
  lien: null as null | { statut: string; ressource: string | null },
  testOk: true,
}));

vi.mock("./liaisons-pub-db", () => ({
  MSG_NUMERO_PRIS: "pris",
  liaisonPlateforme: async (id: string) => (h.liaisons.has(id) ? { ...h.liaisons.get(id), organisationNom: "B" } : null),
  liaisonDe: async (org: string, id: string) => (h.liaisons.get(id)?.organizationId === org ? h.liaisons.get(id) : null),
  liaisonsEnAttenteDAcces: async () => [...h.liaisons.values()].filter((l) => l.etat === "APPROUVEE" || l.etat === "INVITATION_ENVOYEE"),
  majLiaison: async (_org: string, id: string, data: Record<string, unknown>) => {
    h.maj.push({ id, data });
    const n = { ...h.liaisons.get(id), ...data };
    h.liaisons.set(id, n);
    return n;
  },
}));
vi.mock("./acces-pub", () => ({
  lienGoogle: async () => (h.appels.push("lienGoogle"), h.lien),
  inviterGoogle: async (id: string) => (h.appels.push(`inviter:${id}`), { ok: true, ressource: `customers/5550009876/customerClientLinks/${id}~1` }),
  annulerInvitationGoogle: async () => (h.appels.push("annuler"), { ok: true, message: "" }),
  testerGoogle: async () => (h.appels.push("testerGoogle"), { ok: true, message: "Accès confirmé : B.", nomCompte: "B" }),
  testerLiaison: async (type: string) => (h.appels.push(`tester:${type}`), h.testOk ? { ok: true, message: "ok", nomCompte: "Page B", proprietaire: "B inc. (1)" } : { ok: false, message: "Pas d'accès" }),
  abonnerPageLeadAds: async () => (h.appels.push("abonner"), { ok: true, message: "abonnés" }),
}));
vi.mock("@/lib/console/journal", () => ({ journaliserPlateformeAuMieux: async () => h.appels.push("journal") }));
vi.mock("@/lib/audit", () => ({ recordAudit: async () => undefined }));
vi.mock("@/lib/organisation/contexte", () => ({ avecOrganisation: (_o: string, f: () => Promise<unknown>) => f() }));

import { approuverLiaison, refuserLiaison, retirerLiaison, suivreLiaisonsEnAttente, verifierLiaison } from "./liaisons-pub-flux";

const ADMIN = { id: "admin", name: "L'admin" };
const poser = (id: string, l: Partial<LiaisonPub>) => h.liaisons.set(id, { id, organizationId: "org_b", invitation: null, ...l });

beforeEach(() => {
  h.liaisons.clear();
  h.maj.length = 0;
  h.appels.length = 0;
  h.lien = null;
  h.testOk = true;
  vi.stubEnv("GOOGLE_ADS_CUSTOMER_ID", "5550001234");
  vi.stubEnv("META_PAGE_ID", "111");
});

describe("approuver", () => {
  it("Google : invitation du MCC envoyée → INVITATION_ENVOYEE (rien de lu dans le compte)", async () => {
    poser("g1", { type: "GOOGLE_ADS_CLIENT", numero: "1234567890", etat: "DEMANDEE" });
    const r = await approuverLiaison("g1", ADMIN);
    expect(r.ok).toBe(true);
    expect(h.appels).toContain("inviter:1234567890");
    expect(h.appels).not.toContain("testerGoogle");
    expect(h.liaisons.get("g1")).toMatchObject({ etat: "INVITATION_ENVOYEE", decideParNom: "L'admin" });
    expect(h.appels).toContain("journal");
  });

  it("Google : compte DÉJÀ lié au MCC → refus sans confirmation, aucune écriture", async () => {
    poser("g2", { type: "GOOGLE_ADS_CLIENT", numero: "1234567890", etat: "DEMANDEE" });
    h.lien = { statut: "ACTIVE", ressource: "x" };
    const r = await approuverLiaison("g2", ADMIN);
    expect(r.ok).toBe(false);
    expect(h.maj).toEqual([]);
    expect(h.appels.some((a) => a.startsWith("inviter"))).toBe(false);
    const r2 = await approuverLiaison("g2", ADMIN, { confirmerDejaLie: true });
    expect(r2.ok).toBe(true);
    expect(h.liaisons.get("g2")).toMatchObject({ etat: "ACTIVE" });
  });

  it("Meta : accès lu → ACTIVE ; pas encore partagé → APPROUVEE", async () => {
    poser("m1", { type: "META_PAGE", numero: "777", etat: "DEMANDEE" });
    expect((await approuverLiaison("m1", ADMIN)).ok).toBe(true);
    expect(h.liaisons.get("m1")).toMatchObject({ etat: "ACTIVE", nomCompte: "Page B", proprietaire: "B inc. (1)", testOk: true });
    h.testOk = false;
    poser("m2", { type: "META_COMPTE_PUB", numero: "888", etat: "DEMANDEE" });
    await approuverLiaison("m2", ADMIN);
    expect(h.liaisons.get("m2")).toMatchObject({ etat: "APPROUVEE", testOk: false });
  });

  it("numéro de Exemple : jamais approuvé (même si une ligne existait)", async () => {
    poser("r1", { type: "META_PAGE", numero: "111", etat: "DEMANDEE" });
    poser("r2", { type: "GOOGLE_ADS_CLIENT", numero: "5550001234", etat: "DEMANDEE" });
    expect((await approuverLiaison("r1", ADMIN)).ok).toBe(false);
    expect((await approuverLiaison("r2", ADMIN)).ok).toBe(false);
    expect(h.appels).toEqual([]);
  });

  it("déjà approuvée : rien à refaire", async () => {
    poser("a1", { type: "META_PAGE", numero: "777", etat: "ACTIVE" });
    expect((await approuverLiaison("a1", ADMIN)).ok).toBe(false);
  });
});

describe("rien n'est lu avant l'approbation", () => {
  it("vérifier une demande : refusé, aucun appel réseau", async () => {
    poser("d1", { type: "META_COMPTE_PUB", numero: "999", etat: "DEMANDEE" });
    const r = await verifierLiaison(h.liaisons.get("d1") as unknown as LiaisonPub);
    expect(r.ok).toBe(false);
    expect(h.appels).toEqual([]);
  });
  it("suivi automatique : seulement les liaisons approuvées", async () => {
    poser("d2", { type: "META_COMPTE_PUB", numero: "999", etat: "DEMANDEE" });
    poser("p1", { type: "META_PIXEL", numero: "555", etat: "APPROUVEE" });
    const r = await suivreLiaisonsEnAttente();
    expect(r).toEqual({ verifiees: 1, activees: 1 });
    expect(h.appels.filter((a) => a.startsWith("tester"))).toEqual(["tester:META_PIXEL"]);
    expect(h.liaisons.get("d2")).toMatchObject({ etat: "DEMANDEE" });
  });
  it("Google invitation acceptée → ACTIVE à la vérification", async () => {
    poser("g3", { type: "GOOGLE_ADS_CLIENT", numero: "1234567890", etat: "INVITATION_ENVOYEE" });
    h.lien = { statut: "ACTIVE", ressource: "x" };
    const r = await verifierLiaison(h.liaisons.get("g3") as unknown as LiaisonPub);
    expect(r).toMatchObject({ ok: true, devenueActive: true });
    expect(h.liaisons.get("g3")).toMatchObject({ etat: "ACTIVE", nomCompte: "B" });
  });
  it("Google invitation encore en attente : reste INVITATION_ENVOYEE", async () => {
    poser("g4", { type: "GOOGLE_ADS_CLIENT", numero: "1234567890", etat: "INVITATION_ENVOYEE" });
    h.lien = { statut: "PENDING", ressource: "x" };
    const r = await verifierLiaison(h.liaisons.get("g4") as unknown as LiaisonPub);
    expect(r.ok).toBe(false);
    expect(h.liaisons.get("g4")).toMatchObject({ etat: "INVITATION_ENVOYEE" });
  });
});

describe("refus et retrait", () => {
  it("refus : motif obligatoire ; invitation en attente annulée", async () => {
    poser("g5", { type: "GOOGLE_ADS_CLIENT", numero: "1234567890", etat: "INVITATION_ENVOYEE", invitation: "res" });
    expect((await refuserLiaison("g5", ADMIN, "  ")).ok).toBe(false);
    expect((await refuserLiaison("g5", ADMIN, "Pas votre compte")).ok).toBe(true);
    expect(h.appels).toContain("annuler");
    expect(h.liaisons.get("g5")).toMatchObject({ etat: "REFUSEE", motif: "Pas votre compte" });
  });
  it("une entreprise ne retire que SES liaisons", async () => {
    poser("m3", { type: "META_PAGE", numero: "777", etat: "ACTIVE" });
    expect((await retirerLiaison("m3", { orgId: "org_c", user: ADMIN })).ok).toBe(false);
    expect(h.liaisons.get("m3")).toMatchObject({ etat: "ACTIVE" });
    expect((await retirerLiaison("m3", { orgId: "org_b", user: ADMIN })).ok).toBe(true);
    expect(h.liaisons.get("m3")).toMatchObject({ etat: "RETIREE" });
  });
});
