import { beforeEach, describe, expect, it, vi } from "vitest";

/** Données des créations de ⌘K (L3-07) : 401 sans session, 403 hors bureau, listes selon la fenêtre, lecture seule. */
const etat = vi.hoisted(() => ({ user: null as null | { id: string; role: string } }));
const lead = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/session", () => ({ currentUser: vi.fn(async () => etat.user) }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: vi.fn(async () => ({ db: { lead }, orgId: "org1" })) }));
vi.mock("@/lib/queries", () => ({
  getClientsForSelect: vi.fn(async () => [{ id: "c1", label: "Client 1" }]),
  getUsersForSelect: vi.fn(async () => [{ id: "u1", label: "Moi" }]),
}));
vi.mock("@/lib/organisation/parametres", () => ({ getIdentite: vi.fn(async () => ({ signature: "Exemple" })) }));

import { GET } from "./route";
import { getClientsForSelect } from "@/lib/queries";

const appel = (f: string) => GET(new Request(`http://x/api/creations/donnees?f=${f}`));

describe("GET /api/creations/donnees", () => {
  beforeEach(() => {
    vi.mocked(getClientsForSelect).mockClear();
    lead.findMany.mockReset();
  });

  it("401 sans session, 403 pour le terrain et le comptable, 400 pour une fenêtre inconnue", async () => {
    etat.user = null;
    expect((await appel("lead")).status).toBe(401);
    for (const role of ["FIELD", "COMPTABLE", "CHARGE_PROJET", "VENDEUR_PAP"]) {
      etat.user = { id: "u1", role };
      expect((await appel("lead")).status, role).toBe(403);
    }
    expect(getClientsForSelect).not.toHaveBeenCalled();
    etat.user = { id: "u1", role: "OFFICE" };
    expect((await appel("projet")).status).toBe(400);
  });

  it("lead : clients et employés ; tâche : employés et soi", async () => {
    etat.user = { id: "u1", role: "OFFICE" };
    expect(await (await appel("lead")).json()).toMatchObject({ ok: true, clients: [{ id: "c1" }], users: [{ id: "u1" }] });
    expect(await (await appel("tache")).json()).toMatchObject({ ok: true, users: [{ id: "u1" }], moiId: "u1" });
  });

  it("rdv : leads actifs non archivés, courriel au dossier et endroit, signature de l'organisation", async () => {
    etat.user = { id: "u1", role: "ADMIN" };
    lead.findMany.mockResolvedValue([
      { id: "l1", title: "Cuisine", address: "1 rue A", city: "Québec", rdvAt: new Date("2026-12-20T15:00:00Z"), rdvType: "Visite", contacts: [{ email: null }, { email: "a@b.c" }] },
      { id: "l2", title: "Sdb", address: null, city: null, rdvAt: null, rdvType: null, contacts: [] },
    ]);
    const r = await appel("rdv");
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    const corps = await r.json();
    expect(lead.findMany.mock.calls[0][0].where).toEqual({ stage: { notIn: ["GAGNE", "PERDU"] }, archivedAt: null });
    expect(corps.signature).toBe("Exemple");
    expect(corps.leads).toEqual([
      { id: "l1", titre: "Cuisine", ville: "Québec", endroit: "1 rue A, Québec", rdvAt: "2026-12-20T15:00:00.000Z", rdvType: "Visite", aCourriel: true },
      { id: "l2", titre: "Sdb", ville: null, endroit: "", rdvAt: null, rdvType: null, aCourriel: false },
    ]);
  });
});
