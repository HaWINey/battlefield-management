/**
 * Lot 6, L6-09 : déclaration TPS/TVQ prête à recopier — ordre des cases, arrondi au cent, sens (remettre / remboursement)
 * et cohérence avec la remise enregistrée (même net, écriture équilibrée). Aucune base.
 */
import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

vi.mock("@/lib/organisation/contexte", () => ({
  getOrgId: async () => "org_test",
  organisationDuClient: () => "org_test",
  prismaPourOrg: (db: unknown) => db,
}));
vi.mock("@/lib/finances-privees/verrou", () => ({ exigerAccesBanque: vi.fn() }));

import { casesDeclaration } from "./declaration-taxes";
import { lignesRemiseTaxes, type CompteOp } from "./operations";

const c = (id: string, numero: string, type: CompteOp["type"], sousType: string | null): CompteOp => ({ id, numero, nom: numero, type, sousType, actif: true });

describe("cases de la déclaration TPS/TVQ", () => {
  it("ordre du formulaire : ventes, TPS perçue, CTI, TPS nette, TVQ perçue, RTI, TVQ nette, net", () => {
    const { cases } = casesDeclaration({ ventes: 10000, tpsPercue: 500, cti: 100, tvqPercue: 997.5, rti: 199.5 });
    expect(cases.map((x) => x.cle)).toEqual(["ventes", "tpsPercue", "cti", "tpsNette", "tvqPercue", "rti", "tvqNette", "net"]);
    expect(cases.filter((x) => x.calculee).map((x) => x.cle)).toEqual(["tpsNette", "tvqNette", "net"]);
  });

  it("trimestre type : nettes et net à remettre", () => {
    const r = casesDeclaration({ ventes: 10000, tpsPercue: 500, cti: 100, tvqPercue: 997.5, rti: 199.5 });
    const v = Object.fromEntries(r.cases.map((x) => [x.cle, x.montant]));
    expect(v).toMatchObject({ ventes: 10000, tpsNette: 400, tvqNette: 798, net: 1198 });
    expect(r.net).toBe(1198);
    expect(r.sens).toBe("remettre");
    expect(r.cases[r.cases.length - 1].libelle).toMatch(/à remettre/);
  });

  it("arrondi au cent AVANT les différences : les nettes égalent ce qu'on recopie", () => {
    const r = casesDeclaration({ ventes: "1234.565", tpsPercue: "61.725", cti: "10.004", tvqPercue: "123.145", rti: "0.005" });
    const v = Object.fromEntries(r.cases.map((x) => [x.cle, x.montant]));
    expect(v.tpsPercue).toBe(61.73);
    expect(v.cti).toBe(10);
    expect(v.tpsNette).toBe(51.73);
    expect(v.rti).toBe(0.01);
    expect(v.tvqNette).toBe(123.14);
    expect(r.net).toBe(Math.round((v.tpsNette + v.tvqNette) * 100) / 100);
  });

  it("CTI plus grands que la taxe perçue : remboursement (net négatif)", () => {
    const r = casesDeclaration({ ventes: 0, tpsPercue: 10, cti: 60, tvqPercue: 0, rti: 0 });
    expect(r.net).toBe(-50);
    expect(r.sens).toBe("remboursement");
    expect(r.cases[r.cases.length - 1].libelle).toMatch(/Remboursement/);
  });

  it("trimestre vide : net nul", () => {
    expect(casesDeclaration({ ventes: 0, tpsPercue: 0, cti: 0, tvqPercue: 0, rti: 0 }).sens).toBe("nul");
  });

  it("la remise enregistrée avec ces montants est équilibrée et paie exactement le net de la déclaration", () => {
    const m = { ventes: 8000, tpsPercue: 400, cti: 75.25, tvqPercue: 798, rti: 150.12 };
    const decl = casesDeclaration(m);
    const { lignes, net } = lignesRemiseTaxes({
      comptes: { tps: c("t", "2200", "PASSIF", null), tvq: c("q", "2210", "PASSIF", null), cti: c("ci", "1300", "ACTIF", null), rti: c("ri", "1310", "ACTIF", null) },
      banque: c("b", "1000", "ACTIF", "Trésorerie"),
      periode: "2026-T3",
      montants: m,
    });
    const somme = (k: "debit" | "credit") => lignes.reduce((s, l) => s.plus(new Prisma.Decimal((l[k] as Prisma.Decimal.Value) ?? 0)), new Prisma.Decimal(0));
    expect(somme("debit").equals(somme("credit"))).toBe(true);
    expect(Number(net)).toBe(decl.net);
  });
});
