import { beforeEach, describe, expect, it, vi } from "vitest";

/** Route GET de la cloche (L3-03) : 401 sans session ; sinon les notifications de l'utilisateur de la session seulement. */
const etat = vi.hoisted(() => ({ user: null as null | { id: string; role: string } }));
vi.mock("@/lib/session", () => ({ currentUser: vi.fn(async () => etat.user) }));
vi.mock("@/lib/notifications/cloche", () => ({
  mesNotifications: vi.fn(async (userId: string) => ({
    nonLues: 1,
    liste: [{ id: `n-${userId}`, type: "tache", titre: "T", corps: null, href: null, lue: false, le: "2026-12-16T12:00:00.000Z" }],
  })),
  typesCoupes: vi.fn(async () => ["lead"]),
}));

import { GET } from "./route";
import { mesNotifications, typesCoupes } from "@/lib/notifications/cloche";

describe("GET /api/notifications", () => {
  beforeEach(() => { vi.mocked(mesNotifications).mockClear(); vi.mocked(typesCoupes).mockClear(); });

  it("401 sans session, rien n'est lu", async () => {
    etat.user = null;
    const r = await GET();
    expect(r.status).toBe(401);
    expect(mesNotifications).not.toHaveBeenCalled();
  });

  it("lit seulement les notifications de l'utilisateur de la session", async () => {
    etat.user = { id: "u1", role: "FIELD" };
    const r = await GET();
    expect(r.status).toBe(200);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(mesNotifications).toHaveBeenCalledWith("u1");
    expect(typesCoupes).toHaveBeenCalledWith("u1");
    const corps = await r.json();
    expect(corps).toMatchObject({ ok: true, nonLues: 1, coupes: ["lead"] });
    expect(corps.liste.map((n: { id: string }) => n.id)).toEqual(["n-u1"]);
  });

  it("permise aux rôles à liste blanche d'API (chargé de projet, comptable, vendeur) et aux autres", async () => {
    const { apiPermise } = await import("@/lib/securite/permissions");
    for (const r of ["CHARGE_PROJET", "COMPTABLE", "VENDEUR_PAP", "FIELD", "OFFICE", "ADMIN", "SUPERADMIN"]) {
      expect(apiPermise(r, "/api/notifications"), r).toBe(true);
    }
  });
});
