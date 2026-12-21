import { describe, expect, it, vi } from "vitest";
import type { PrismaClient, Role } from "@prisma/client";
import type { CtxWidget, DefinitionWidget } from "../types";
import { WIDGETS_VENTES, bornes, prenom, quiEtOu, sansCoordonnees } from "./ventes";

const maintenant = new Date("2026-12-18T17:00:00Z"); // vendredi 12 h à Québec

function ctx(db: Record<string, unknown>, role: Role = "ADMIN"): CtxWidget {
  return { db: db as unknown as PrismaClient, organizationId: "org1", utilisateur: { id: "u1", role, nom: "Moi", resourceId: null }, maintenant, peutBanque: false };
}
const w = (id: string): DefinitionWidget => {
  const d = WIDGETS_VENTES.find((x) => x.id === id);
  if (!d) throw new Error(`widget ${id} absent`);
  return d;
};

describe("catalogue ventes : définitions", () => {
  it("au moins 22 widgets, ids uniques et bien formés, dont les trois obligatoires", () => {
    const ids = WIDGETS_VENTES.map((x) => x.id);
    expect(ids.length).toBeGreaterThanOrEqual(22);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^ventes\.[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(ids).toEqual(expect.arrayContaining(["ventes.a-repondre", "ventes.rdv-du-jour", "ventes.soumissions-a-signer"]));
  });
  it("chaque widget a titre, description, rôles du bureau, tailles et catégorie « ventes »", () => {
    for (const d of WIDGETS_VENTES) {
      expect(d.titre.length).toBeGreaterThan(2);
      expect(d.description.length).toBeGreaterThan(10);
      expect(d.categorie).toBe("ventes");
      expect(d.tailles.length).toBeGreaterThanOrEqual(1);
      expect(d.roles).toEqual(expect.arrayContaining(["ADMIN", "OFFICE"]));
      for (const r of ["FIELD", "SOUS_TRAITANT", "VENDEUR_PAP", "COMPTABLE"] as Role[]) expect(d.roles).not.toContain(r);
    }
  });
  it("les widgets d'argent ne sont jamais offerts au chargé de projet", () => {
    for (const id of ["ventes.valeur-a-signer", "ventes.signees-periode", "ventes.soumissions-a-signer"]) expect(w(id).roles).not.toContain("CHARGE_PROJET");
  });
});

describe("aides", () => {
  it("prénom seul, sans téléphone ni courriel", () => {
    expect(prenom("Amélie Tremblay")).toBe("Amélie");
    expect(prenom("418-555-1234 Jean")).toBe("Jean");
    expect(prenom(null)).toBe("Client");
    expect(quiEtOu("Luc Roy", "Lévis")).toBe("Luc · Lévis");
    expect(sansCoordonnees("Appeler Luc au 418 555-1234 ou luc@x.ca")).not.toMatch(/\d{3}|@/);
  });
  it("bornes de semaine : du lundi au dimanche, heure de Québec", () => {
    const b = bornes("semaine", maintenant);
    expect(b.debut.toISOString()).toBe("2026-12-14T05:00:00.000Z");
    expect(b.fin.toISOString()).toBe("2026-12-21T05:00:00.000Z");
    expect(b.debutPrec.toISOString()).toBe("2026-12-07T05:00:00.000Z");
  });
});

describe("chargeurs", () => {
  it("à répondre : garde le fil dont le client a écrit en dernier et non traité", async () => {
    const recu = new Date("2026-12-18T13:00:00Z");
    const db = {
      lead: {
        findMany: vi.fn().mockResolvedValue([
          { id: "a", title: "Amélie Tremblay", city: "Québec", optOut: false, engagementStatus: "NOUVEAU", messages: [{ direction: "INBOUND", channel: "SMS", createdAt: recu }] },
          { id: "b", title: "Bob Roy", city: null, optOut: false, engagementStatus: "NOUVEAU", messages: [{ direction: "OUTBOUND", channel: "SMS", createdAt: recu }] },
          { id: "c", title: "Carl Côté", city: null, optOut: false, engagementStatus: "NOUVEAU", messages: [{ direction: "INBOUND", channel: "EMAIL", createdAt: recu }] },
        ]),
      },
      messageTraite: { findMany: vi.fn().mockResolvedValue([{ refId: "c", traiteLe: new Date("2026-12-18T14:00:00Z") }]) },
    };
    const r = await w("ventes.a-repondre").charger(ctx(db), {}, "moyen");
    expect(r.genre).toBe("liste");
    if (r.genre !== "liste") return;
    expect(r.lignes).toHaveLength(1);
    expect(r.lignes[0].titre).toBe("Amélie · Québec");
    expect(r.lignes[0].lien).toBe("/messages?lead=a");
    expect(r.lignes[0].ton).toBe("alerte"); // 4 h ouvrables d'attente
  });

  it("RDV du jour : le chargé de projet ne voit que les siens, sans lien", async () => {
    const findMany = vi.fn().mockResolvedValue([{ id: "r1", leadId: "l1", dateHeure: new Date("2026-12-18T19:00:00Z"), type: "Appel", statut: "CONFIRME", lead: { title: "Luc Roy", city: "Lévis" } }]);
    const r = await w("ventes.rdv-du-jour").charger(ctx({ appointment: { findMany } }, "CHARGE_PROJET"), { portee: "tous" }, "moyen");
    const where = findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([{ assigneeId: "u1" }, { assigneeId: null, lead: { assignedToId: "u1" } }]);
    expect(where.statut).toEqual({ not: "ANNULE" });
    expect(r.genre).toBe("liste");
    if (r.genre !== "liste") return;
    expect(r.lignes[0]).toMatchObject({ titre: "Luc · Lévis", sous: "Appel", valeur: "14 h" });
    expect(r.lignes[0].lien).toBeUndefined();
    expect(r.lien).toBeUndefined();
  });

  it("soumissions à signer : chaude d'abord, montant avant taxes masquable", async () => {
    const db = {
      quote: {
        findMany: vi.fn().mockResolvedValue([
          { id: "q1", numero: "SOU-1", sousTotal: 10000, lead: { title: "Ana B" }, client: null },
          { id: "q2", numero: "SOU-2", sousTotal: 20000, lead: { title: "Zoé C" }, client: null },
        ]),
      },
      soumission: { findMany: vi.fn().mockResolvedValue([{ quoteId: "q1", envoyeeAt: new Date("2026-11-01T15:00:00Z") }, { quoteId: "q2", envoyeeAt: new Date("2026-12-10T15:00:00Z") }]) },
      vueSoumission: { groupBy: vi.fn().mockResolvedValue([{ quoteId: "q2", _count: { _all: 3 }, _max: { createdAt: new Date("2026-12-17T15:00:00Z") } }]) },
    };
    const r = await w("ventes.soumissions-a-signer").charger(ctx(db), { montant: false }, "moyen");
    expect(r.genre).toBe("liste");
    if (r.genre !== "liste") return;
    expect(r.lignes.map((l) => l.titre)).toEqual(["SOU-2 · Zoé", "SOU-1 · Ana"]);
    expect(r.lignes[0].ton).toBe("bon");
    expect(r.lignes[1].ton).toBe("alerte");
    expect(r.lignes.every((l) => l.valeur === undefined)).toBe(true);
    const petit = await w("ventes.soumissions-chaudes").charger(ctx(db), {}, "petit");
    expect(petit).toMatchObject({ genre: "chiffre", valeur: "1" });
  });

  it("nouveaux leads : chiffre et tendance contre la période d'avant", async () => {
    const count = vi.fn().mockResolvedValueOnce(7).mockResolvedValueOnce(4);
    const r = await w("ventes.nouveaux-leads").charger(ctx({ lead: { count } }), { periode: "semaine" }, "petit");
    expect(r).toMatchObject({ genre: "chiffre", valeur: "7", tendance: { sens: "hausse", texte: "4 la semaine passée" } });
  });

  it("raccourcis : liens internes seulement", async () => {
    const r = await w("ventes.raccourcis").charger(ctx({}), {}, "moyen");
    expect(r.genre).toBe("actions");
    if (r.genre === "actions") for (const b of r.boutons) expect(b.lien.startsWith("/")).toBe(true);
  });
});
