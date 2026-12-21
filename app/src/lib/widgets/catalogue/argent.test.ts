/**
 * Widgets ARGENT (vague 18) : définitions bien formées, rôles des finances seulement, garde de la banque, et quelques
 * chargeurs sur une base simulée.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: vi.fn() }));
vi.mock("@/lib/organisation/contexte", () => ({
  getOrgId: async () => "org_test",
  organisationDuClient: () => "org_test",
  prismaPourOrg: (db: unknown) => db,
}));
vi.mock("@/lib/finances-privees/verrou", () => ({ exigerAccesBanque: vi.fn(), accesBanqueCourant: vi.fn() }));
vi.mock("@/lib/accounting/reports", () => ({ etatResultats: vi.fn(), sommaireTaxes: vi.fn() }));

import type { CtxWidget } from "../types";
import { WIDGETS_ARGENT, moisComptable } from "./argent";

const INTERDITS = ["FIELD", "CHARGE_PROJET", "SOUS_TRAITANT", "VENDEUR_PAP"];
const MAINTENANT = new Date("2026-12-18T15:00:00Z");
const w = (id: string) => {
  const d = WIDGETS_ARGENT.find((x) => x.id === id);
  if (!d) throw new Error(`widget absent : ${id}`);
  return d;
};
const ctx = (db: Record<string, unknown>, peutBanque = true): CtxWidget => ({
  db: db as never,
  organizationId: "org_test",
  utilisateur: { id: "u1", role: "ADMIN", nom: "Test", resourceId: null },
  maintenant: MAINTENANT,
  peutBanque,
});

describe("catalogue argent : définitions", () => {
  it("au moins 22 widgets, ids uniques et bien formés", () => {
    expect(WIDGETS_ARGENT.length).toBeGreaterThanOrEqual(22);
    const ids = WIDGETS_ARGENT.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^argent\.[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(ids).toContain("argent.a-recevoir");
  });

  it("chaque widget a titre, description, icône, rôles et tailles ; catégorie argent", () => {
    for (const d of WIDGETS_ARGENT) {
      expect(d.titre.length, d.id).toBeGreaterThan(2);
      expect(d.description.length, d.id).toBeGreaterThan(10);
      expect(d.icone, d.id).toBeTruthy();
      expect(d.categorie).toBe("argent");
      expect(d.roles.length, d.id).toBeGreaterThan(0);
      expect(d.tailles.length, d.id).toBeGreaterThan(0);
      for (const r of d.roles) expect(INTERDITS, `${d.id} : ${r}`).not.toContain(r);
    }
  });

  it("les widgets bancaires exigent la fonction banque et des rôles d'écriture comptable", () => {
    for (const id of ["argent.transactions-a-classer", "argent.tresorerie"]) {
      expect(w(id).fonction).toBe("banque");
      expect(w(id).roles).not.toContain("OFFICE");
    }
  });

  it("mois comptable en jours UTC, lu en heure de Québec", () => {
    // 1er décembre 2 h UTC = 30 novembre au soir à Québec → novembre.
    const m = moisComptable(new Date("2026-12-01T02:00:00Z"));
    expect(m.de.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(m.fin.toISOString()).toBe("2026-11-30T23:59:59.999Z");
    expect(moisComptable(MAINTENANT, -1).de.toISOString()).toBe("2026-11-01T00:00:00.000Z");
  });
});

describe("catalogue argent : chargeurs", () => {
  it("a-recevoir : total, retard et lignes (paiements reçus déduits, payées exclues)", async () => {
    const findMany = vi.fn().mockResolvedValue([
      { id: "f1", numero: "FAC-1", date: new Date("2026-10-01T12:00:00Z"), dateEcheance: new Date("2026-10-31T12:00:00Z"), total: 1000, client: { name: "Julie" }, payments: [{ montant: 400 }] },
      { id: "f2", numero: "FAC-2", date: new Date("2026-12-10T12:00:00Z"), dateEcheance: new Date("2027-01-09T12:00:00Z"), total: 300, client: { name: "Marc" }, payments: [] },
      { id: "f3", numero: "FAC-3", date: new Date("2026-09-01T12:00:00Z"), dateEcheance: null, total: 200, client: { name: "Paul" }, payments: [{ montant: 200 }] },
    ]);
    const petit = await w("argent.a-recevoir").charger(ctx({ invoice: { findMany } }), {}, "petit");
    expect(petit.genre).toBe("chiffre");
    if (petit.genre !== "chiffre") return;
    expect(petit.valeur).toContain("900");
    expect(petit.sous).toContain("1 facture en retard");
    expect(findMany.mock.calls[0][0].where).toEqual({ statut: { in: ["ENVOYEE", "EN_RETARD"] } });

    const moyen = await w("argent.a-recevoir").charger(ctx({ invoice: { findMany } }), {}, "moyen");
    expect(moyen.genre).toBe("liste");
    if (moyen.genre !== "liste") return;
    expect(moyen.lignes.map((l) => l.titre)).toEqual(["Total à recevoir", "En retard", "FAC-1 · Julie"]);
    expect(moyen.lignes[2].sous).toBe("48 j de retard");
  });

  it("a-recevoir : rien d'impayé → vide", async () => {
    const r = await w("argent.a-recevoir").charger(ctx({ invoice: { findMany: vi.fn().mockResolvedValue([]) } }), {}, "petit");
    expect(r.genre).toBe("vide");
  });

  it("banque : « Réservé » sans peutBanque, sans aucune lecture", async () => {
    const count = vi.fn();
    const findMany = vi.fn();
    const db = { bankTransaction: { count, findMany }, bankAccount: { findMany } };
    for (const id of ["argent.transactions-a-classer", "argent.tresorerie"]) {
      expect(await w(id).charger(ctx(db, false), {}, "moyen")).toEqual({ genre: "vide", message: "Réservé" });
    }
    expect(count).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });

  it("transactions à classer : compte avec l'accès banque", async () => {
    const r = await w("argent.transactions-a-classer").charger(ctx({ bankTransaction: { count: vi.fn().mockResolvedValue(4), findMany: vi.fn() } }), {}, "petit");
    expect(r).toMatchObject({ genre: "chiffre", valeur: "4", lien: "/comptabilite/banque/classer" });
  });

  it("bons de commande engagés : montant moins le facturé, bons entièrement facturés exclus", async () => {
    const findMany = vi.fn().mockResolvedValue([
      { numero: "BC-1", fournisseur: "Patrick Morin", status: "ENVOYE", montant: 1000, projectId: "p1", project: { name: "Cuisine" }, bills: [{ statut: "A_PAYER", sousTotal: 300 }, { statut: "BROUILLON", sousTotal: 500 }] },
      { numero: "BC-2", fournisseur: "Canac", status: "RECU", montant: 200, projectId: "p2", project: { name: "Salle de bain" }, bills: [{ statut: "PAYEE", sousTotal: 200 }] },
    ]);
    const r = await w("argent.bons-commande-engages").charger(ctx({ purchaseOrder: { findMany } }), {}, "moyen");
    expect(r.genre).toBe("liste");
    if (r.genre !== "liste") return;
    expect(r.lignes).toHaveLength(1);
    expect(r.lignes[0].titre).toBe("BC-1 · Patrick Morin");
    expect(r.lignes[0].valeur).toContain("700");
  });

  it("objectif de revenu : progression sur l'encaissé du mois", async () => {
    const aggregate = vi.fn().mockResolvedValue({ _sum: { montant: 25000 } });
    const r = await w("argent.objectif-revenu").charger(ctx({ payment: { aggregate } }), { cible: 50000, mesure: "encaisse" }, "petit");
    expect(r).toMatchObject({ genre: "progression", valeur: 25000, cible: 50000 });
    expect(aggregate.mock.calls[0][0].where.date.gte.toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });
});
