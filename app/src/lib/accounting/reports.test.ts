/**
 * L2B-20 : le sommaire TPS/TVQ ne compte pas les écritures de remise (ni leurs contrepassations) dans la taxe perçue
 * ni dans les CTI/RTI ; les remises de la période sont une somme à part.
 */
import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

type Ecriture = { statut: string; sourceType: string; reversalOf: Ecriture | null };
type Filtre = Record<string, unknown> & { OR?: Filtre[]; NOT?: Filtre; reversalOf?: { is: Filtre } };

const facture: Ecriture = { statut: "COMPTABILISE", sourceType: "FACTURE_CLIENT", reversalOf: null };
const depense: Ecriture = { statut: "COMPTABILISE", sourceType: "DEPENSE", reversalOf: null };
const remise: Ecriture = { statut: "COMPTABILISE", sourceType: "REMISE_TAXES", reversalOf: null };
const remiseErronee: Ecriture = { statut: "COMPTABILISE", sourceType: "REMISE_TAXES", reversalOf: null };
const contrepassation: Ecriture = { statut: "COMPTABILISE", sourceType: "CONTREPASSATION", reversalOf: remiseErronee };

const LIGNES: { e: Ecriture; compte: string; debit: number; credit: number }[] = [
  { e: facture, compte: "2200", debit: 0, credit: 50 },
  { e: facture, compte: "2210", debit: 0, credit: 99.75 },
  { e: depense, compte: "1300", debit: 10, credit: 0 },
  { e: depense, compte: "1310", debit: 19.95, credit: 0 },
  // Remise du trimestre : solde perçue et CTI/RTI (net payé 119,80 $).
  { e: remise, compte: "2200", debit: 50, credit: 0 },
  { e: remise, compte: "2210", debit: 99.75, credit: 0 },
  { e: remise, compte: "1300", debit: 0, credit: 10 },
  { e: remise, compte: "1310", debit: 0, credit: 19.95 },
  // Remise saisie par erreur puis contrepassée : aucun effet.
  { e: remiseErronee, compte: "2200", debit: 30, credit: 0 },
  { e: contrepassation, compte: "2200", debit: 0, credit: 30 },
];

function matche(e: Ecriture, w: Filtre): boolean {
  if (w.statut && e.statut !== w.statut) return false;
  if (w.sourceType && e.sourceType !== w.sourceType) return false;
  if (w.reversalOf && !(e.reversalOf && matche(e.reversalOf, w.reversalOf.is))) return false;
  if (w.OR && !w.OR.some((c) => matche(e, c))) return false;
  if (w.NOT && matche(e, w.NOT)) return false;
  return true;
}

const db = {
  journalLine: {
    groupBy: async ({ where }: { where: { journalEntry: Filtre } }) => {
      const parCompte = new Map<string, { debit: number; credit: number }>();
      for (const l of LIGNES.filter((x) => matche(x.e, where.journalEntry))) {
        const s = parCompte.get(l.compte) ?? { debit: 0, credit: 0 };
        parCompte.set(l.compte, { debit: s.debit + l.debit, credit: s.credit + l.credit });
      }
      return [...parCompte].map(([accountId, s]) => ({ accountId, _sum: { debit: new Prisma.Decimal(s.debit), credit: new Prisma.Decimal(s.credit) } }));
    },
  },
  account: { findMany: async () => ["2200", "2210", "1300", "1310"].map((numero) => ({ id: numero, numero })) },
};

vi.mock("./posting", () => ({ clientComptable: async () => ({ db, organizationId: "org_test" }) }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org_test" }));

import { sommaireTaxes } from "./reports";

describe("sommaireTaxes (L2B-20)", () => {
  it("taxe perçue et CTI/RTI sans les remises ; remises à part", async () => {
    const t = await sommaireTaxes(db as never);
    expect(Number(t.tpsPercue)).toBe(50);
    expect(Number(t.tvqPercue)).toBe(99.75);
    expect(Number(t.cti)).toBe(10);
    expect(Number(t.rti)).toBe(19.95);
    expect(Number(t.aRemettre)).toBe(119.8);
    expect(Number(t.remises)).toBe(119.8);
  });
});
