import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  desabonnerAdresse: vi.fn(),
  reabonner: vi.fn(),
  dest: { findUnique: vi.fn() },
  client: { updateMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: {}, sqlOrg: () => ({}) }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org1", prismaPourOrg: (db: unknown) => db }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: { campagneDestinataire: h.dest, client: h.client }, orgId: "org1" }) }));
vi.mock("@/lib/organisation/ligne", () => ({ dansOrgDeLigne: (_t: string, _c: string, _v: string, fn: () => unknown) => fn() }));
vi.mock("@/lib/organisation/statut", () => ({ resultatIndisponible: () => ({ ok: false, error: "indisponible" }) }));
vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/reglages", () => ({ reglagesDe: () => ({ lire: async () => null }) }));
vi.mock("@/lib/envoi/desabonnements", () => ({ desabonnerAdresse: h.desabonnerAdresse, reabonner: h.reabonner }));

import { POST, GET } from "./route";
import { signer } from "@/lib/infolettre/liens";

const requete = (type: string, id: string, sig: string, methode = "POST") =>
  new Request(`https://crm.test/api/public/desabonner?t=${type}&id=${id}&s=${sig}`, {
    method: methode,
    ...(methode === "POST" ? { headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" } : {}),
  });

describe("POST /api/public/desabonner (un clic, RFC 8058)", () => {
  beforeEach(() => {
    vi.stubEnv("AUTH_SECRET", "secret-test");
    vi.stubEnv("AUTH_URL", "https://crm.test");
    h.dest.findUnique.mockResolvedValue({ email: "Julie@Exemple.ca", clientId: "c1", campagne: { nom: "Printemps" } });
    h.desabonnerAdresse.mockResolvedValue({ issue: "cree", leadIds: [], jobsAnnules: 0 });
    h.client.updateMany.mockResolvedValue({ count: 1 });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("signature fausse → 403, rien n'est écrit", async () => {
    expect((await POST(requete("destinataire", "d1", "faux"))).status).toBe(403);
    expect((await POST(requete("inconnu", "d1", signer("desabonner:inconnu:d1")))).status).toBe(403);
    expect(h.desabonnerAdresse).not.toHaveBeenCalled();
    expect(h.client.updateMany).not.toHaveBeenCalled();
  });

  it("bonne signature (destinataire de campagne) → 200 et l'adresse va dans la table des désabonnements", async () => {
    const res = await POST(requete("destinataire", "d1", signer("desabonner:destinataire:d1")));
    expect(res.status).toBe(200);
    expect(h.desabonnerAdresse).toHaveBeenCalledWith("Julie@Exemple.ca", expect.objectContaining({ clientId: "c1", source: expect.stringContaining("lien de désabonnement (un clic") }));
  });

  it("bonne signature (infolettre, client) → 200 et infolettreOptOut posé", async () => {
    const res = await POST(requete("client", "c1", signer("desabonner:client:c1")));
    expect(res.status).toBe(200);
    expect(h.client.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "c1", infolettreOptOut: false }, data: expect.objectContaining({ infolettreOptOut: true }) }));
    expect(h.desabonnerAdresse).not.toHaveBeenCalled();
  });

  it("destinataire disparu (campagne supprimée) → 400, rien d'écrit", async () => {
    h.dest.findUnique.mockResolvedValue(null);
    expect((await POST(requete("destinataire", "d1", signer("desabonner:destinataire:d1")))).status).toBe(400);
    expect(h.desabonnerAdresse).not.toHaveBeenCalled();
  });

  it("GET ne désabonne jamais : redirection vers la page qui confirme au clic", async () => {
    const res = await GET(requete("destinataire", "d1", signer("desabonner:destinataire:d1"), "GET"));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`https://crm.test/infolettre/desabonner/destinataire/d1/${signer("desabonner:destinataire:d1")}`);
    expect(h.desabonnerAdresse).not.toHaveBeenCalled();
  });
});
