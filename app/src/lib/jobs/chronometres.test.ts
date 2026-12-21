/**
 * Tâche des chronomètres (L4-08, L4-09) : une seule cloche par lead et par chronomètre, rien la nuit, exclusions.
 * Prisma, réglages et cloche sont mockés.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const marques = new Map<string, string>();
  return {
    marques,
    nouveaux: [] as unknown[],
    aFaire: [] as unknown[],
    notifier: vi.fn(async (_n: unknown) => 1),
    db: { lead: { findMany: vi.fn() } },
  };
});
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: h.db, orgId: "org_principale" }) }));
vi.mock("@/lib/notifications/cloche", () => ({ notifier: h.notifier }));
vi.mock("@/lib/reglages", () => ({
  reglagesDe: () => ({
    lire: async () => null,
    creerSiAbsent: async (k: string, v: string) => (h.marques.has(k) ? false : (h.marques.set(k, v), true)),
    parPrefixe: async (p: string) => [...h.marques].filter(([k]) => k.startsWith(p)).map(([key, value]) => ({ key, value })),
    parCles: async (ks: string[]) => ks.filter((k) => h.marques.has(k)).map((key) => ({ key, value: h.marques.get(key)! })),
    supprimer: async (...ks: string[]) => { ks.forEach((k) => h.marques.delete(k)); },
  }),
}));

import { alerterChronometres, lireChronometres } from "./chronometres";

const M = new Date("2026-12-16T15:00:00Z"); // 10 h à Québec
const nouveau = (id: string, extra: Record<string, unknown> = {}) => ({
  id, title: `Cuisine ${id}`, description: "Refaire la cuisine", details: null, phone: "4185551234", stage: "NOUVEAU",
  createdAt: new Date(M.getTime() - 10 * 60_000), premierAppelLe: null, source: "WEB", optOut: false, assignedToId: "u1",
  _count: { activities: 0 }, ...extra,
});
const aFaire = (id: string, envoyee = false) => ({
  id, title: `Salle de bain ${id}`, description: null, details: null, phone: null, rdvAt: null, assignedToId: null,
  appointments: [{ dateHeure: new Date("2026-12-12T15:00:00Z"), dureeMin: 60, statut: "COMPLETE" }],
  quotes: envoyee ? [{ id: "q" }] : [],
});

beforeEach(() => {
  vi.clearAllMocks();
  h.marques.clear();
  h.db.lead.findMany.mockImplementation(async ({ where }: { where: { stage: string } }) => (where.stage === "NOUVEAU" ? h.nouveaux : h.aFaire));
});

describe("alerterChronometres", () => {
  it("une seule cloche par lead et par chronomètre, même en deux passages", async () => {
    h.nouveaux = [nouveau("a")];
    h.aFaire = [aFaire("b")];
    expect(await alerterChronometres(M)).toBe(2);
    expect(await alerterChronometres(new Date(M.getTime() + 60_000))).toBe(0);
    expect(h.notifier).toHaveBeenCalledTimes(2);
    expect(h.notifier.mock.calls[0][0]).toMatchObject({ type: "lead", pour: ["u1"], href: "/leads/a" });
    expect(h.notifier.mock.calls[1][0]).toMatchObject({ type: "alerte", pour: "bureau", href: "/leads/b" });
  });
  it("rien la nuit", async () => {
    h.nouveaux = [nouveau("a", { createdAt: new Date("2026-12-16T22:00:00Z") })];
    h.aFaire = [aFaire("b")];
    expect(await alerterChronometres(new Date("2026-12-17T03:00:00Z"))).toBe(0);
    expect(h.notifier).not.toHaveBeenCalled();
  });
  it("désabonné, bidon, déjà appelé (vieux lead) et soumission envoyée : aucune alerte", async () => {
    h.nouveaux = [nouveau("a", { optOut: true }), nouveau("t", { title: "Test lead" }), nouveau("c", { _count: { activities: 1 } })];
    h.aFaire = [aFaire("b", true)];
    expect(await alerterChronometres(M)).toBe(0);
  });
  it("lecture : délais et alerte déjà envoyée", async () => {
    h.nouveaux = [nouveau("a")];
    h.aFaire = [aFaire("b")];
    await alerterChronometres(M);
    const l = await lireChronometres(M);
    expect(l.nouveauxSansAppel).toEqual([expect.objectContaining({ id: "a", alerteEnvoyee: true, chrono: { minutes: 10, enRetard: true, fige: false } })]);
    expect(l.visitesSansSoumission).toEqual([expect.objectContaining({ id: "b", joursDepuisVisite: 3, enRetard: true, alerteEnvoyee: true })]);
  });
});
