/**
 * Lot 6, L6-10 (contrôles seulement) : bornes du mois, mois proposé en heure de Québec, écritures déséquilibrées,
 * statut de chaque ligne (ok / bloquant / attention / réservé) et lecture sur une base simulée (banque réservée).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/organisation/contexte", () => ({
  getOrgId: async () => "org_test",
  organisationDuClient: () => "org_test",
  prismaPourOrg: (db: unknown) => db,
}));
const { exigerAccesBanque } = vi.hoisted(() => ({ exigerAccesBanque: vi.fn() }));
vi.mock("@/lib/finances-privees/verrou", () => ({ exigerAccesBanque }));

import { bornesMois, construireControles, controlesClotureMois, ecrituresDesequilibrees, moisAFermer, type ComptesCloture } from "./cloture-mois";

const ZEROS: ComptesCloture = {
  facturesBrouillon: 0, facturesFournisseurBrouillon: 0, ecrituresBrouillon: 0, banqueAClasser: 0, banqueNonRapprochees: 0,
  recusAValider: 0, heuresNonApprouvees: 0, ecrituresDesequilibrees: 0, ecrituresPeriodeFermee: 0,
};

describe("bornes et mois proposé", () => {
  it("novembre 2026 : du 1er au 30, fin à 23:59:59.999 UTC (pièces à midi ou minuit UTC)", () => {
    const b = bornesMois("2026-11");
    expect(b.de.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(b.fin.toISOString()).toBe("2026-11-30T23:59:59.999Z");
    expect(b.label).toBe("novembre 2026");
    expect(b.dernierJour).toBe("2026-11-30");
  });
  it("format invalide refusé", () => {
    expect(() => bornesMois("2026-13")).toThrow();
    expect(() => bornesMois("nov")).toThrow();
  });
  it("le 1er décembre à 20 h à Québec (déjà le 2 en UTC) propose novembre ; le 31 mars au soir propose février", () => {
    expect(moisAFermer(new Date("2026-12-02T01:00:00Z"))).toBe("2026-11");
    expect(moisAFermer(new Date("2026-04-01T01:00:00Z"))).toBe("2026-02");
    expect(moisAFermer(new Date("2026-01-15T12:00:00Z"))).toBe("2025-12");
  });
});

describe("contrôles", () => {
  it("écritures déséquilibrées au cent près", () => {
    expect(ecrituresDesequilibrees([
      { journalEntryId: "a", _sum: { debit: "100.00", credit: "100" } },
      { journalEntryId: "b", _sum: { debit: "100.01", credit: "100" } },
      { journalEntryId: "c", _sum: { debit: null, credit: null } },
    ])).toEqual(["b"]);
  });

  it("tout à zéro : chaque ligne est ok, chacune mène à un écran", () => {
    const cs = construireControles(ZEROS, bornesMois("2026-11"));
    expect(cs.every((c) => c.statut === "ok")).toBe(true);
    expect(cs.every((c) => c.href.startsWith("/"))).toBe(true);
    expect(cs.find((c) => c.cle === "factures_brouillon")!.href).toContain("au=2026-11-30");
  });

  it("brouillons et déséquilibre = bloquant ; reçus et heures = attention ; banque non lue = réservé", () => {
    const cs = construireControles({ ...ZEROS, facturesBrouillon: 2, ecrituresDesequilibrees: 1, recusAValider: 3, heuresNonApprouvees: 4, banqueAClasser: null, banqueNonRapprochees: null }, bornesMois("2026-11"));
    const s = Object.fromEntries(cs.map((c) => [c.cle, c.statut]));
    expect(s).toMatchObject({
      factures_brouillon: "bloquant", ecritures_desequilibrees: "bloquant", recus_a_valider: "attention", heures_non_approuvees: "attention",
      banque_a_classer: "reserve", banque_non_rapprochees: "reserve", ecritures_brouillon: "ok",
    });
    expect(cs.find((c) => c.cle === "banque_a_classer")!.aide).toMatch(/Réservé/);
  });
});

function baseSimulee(o: { cloture?: { dateCloture: Date; createdAt: Date } | null } = {}) {
  const count = (n: number) => vi.fn(async () => n);
  return {
    invoice: { count: count(1) },
    bill: { count: count(0) },
    journalEntry: { count: count(0) },
    recuScan: { count: count(2) },
    timeClockEntry: { count: count(0) },
    journalLine: { groupBy: vi.fn(async () => [{ journalEntryId: "x", _sum: { debit: 10, credit: 9 } }]) },
    periodClosing: { findFirst: vi.fn(async () => o.cloture ?? null) },
    bankTransaction: { count: count(5) },
  };
}

describe("lecture (base simulée)", () => {
  it("sans accès à la banque : la banque n'est pas lue, lignes « réservé »", async () => {
    const db = baseSimulee();
    exigerAccesBanque.mockClear();
    const r = await controlesClotureMois(db as never, "2026-11", { banque: false }, "org_test");
    expect(db.bankTransaction.count).not.toHaveBeenCalled();
    expect(exigerAccesBanque).not.toHaveBeenCalled();
    const s = Object.fromEntries(r.controles.map((c) => [c.cle, c]));
    expect(s.banque_a_classer.statut).toBe("reserve");
    expect(s.factures_brouillon.nombre).toBe(1);
    expect(s.recus_a_valider.nombre).toBe(2);
    expect(s.ecritures_desequilibrees.nombre).toBe(1);
    expect(r.pret).toBe(false);
    expect(r.dejaFerme).toBe(false);
  });

  it("avec accès : verrou appelé et transactions comptées ; mois déjà couvert par la clôture", async () => {
    const db = baseSimulee({ cloture: { dateCloture: new Date("2026-11-30T23:59:59.999Z"), createdAt: new Date("2026-12-05T15:00:00Z") } });
    exigerAccesBanque.mockClear();
    const r = await controlesClotureMois(db as never, "2026-11", { banque: true }, "org_test");
    expect(exigerAccesBanque).toHaveBeenCalledTimes(1);
    expect(r.controles.find((c) => c.cle === "banque_a_classer")!.nombre).toBe(5);
    expect(r.dejaFerme).toBe(true);
    expect(r.derniereCloture).toBe("2026-11-30");
  });
});
