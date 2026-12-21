/**
 * Lot 6, L6-08 : opérations du grand livre (remise TPS/TVQ, transfert, paiement de carte, écriture manuelle,
 * contrepassation). Équilibre débit = crédit et refus ; enregistrement sur une base simulée (aucune vraie base).
 */
import { describe, expect, it, vi } from "vitest";
import { Prisma, type PrismaClient } from "@prisma/client";

vi.mock("@/lib/organisation/contexte", () => ({
  getOrgId: async () => "org_test",
  organisationDuClient: () => "org_test",
  prismaPourOrg: (db: unknown) => db,
}));

import {
  contrepasserOperation, dateOperation, enregistrerEcritureManuelle, enregistrerPaiementCarte, enregistrerRemiseTaxes, enregistrerTransfert,
  lignesManuelles, lignesPaiementCarte, lignesRemiseTaxes, lignesTransfert, trimestreRemise, type CompteOp,
} from "./operations";
import type { LineInput } from "./posting";

const c = (id: string, numero: string, type: CompteOp["type"], sousType: string | null, nom = numero, actif = true): CompteOp => ({ id, numero, nom, type, sousType, actif });
const BANQUE = c("b", "1000", "ACTIF", "Trésorerie", "Encaisse");
const EPARGNE = c("e", "1050", "ACTIF", "Trésorerie", "Épargne");
const CARTE = c("v", "2050", "PASSIF", "Court terme", "Carte de crédit à payer");
const TPS = c("t", "2200", "PASSIF", "Taxe de vente");
const TVQ = c("q", "2210", "PASSIF", "Taxe de vente");
const CTI = c("ci", "1300", "ACTIF", "Taxes à recevoir");
const RTI = c("ri", "1310", "ACTIF", "Taxes à recevoir");
const CHARGE = c("ch", "6310", "CHARGES", "Frais financiers");
const DIVERS = c("dv", "6900", "CHARGES", "Autres charges");
const CLIENTS = c("cl", "1100", "ACTIF", "Débiteurs");
const TOUS = [BANQUE, EPARGNE, CARTE, TPS, TVQ, CTI, RTI, CHARGE, DIVERS, CLIENTS];

const somme = (ls: LineInput[], k: "debit" | "credit") => ls.reduce((s, l) => s.plus(new Prisma.Decimal((l[k] as Prisma.Decimal.Value) ?? 0)), new Prisma.Decimal(0));
const equilibree = (ls: LineInput[]) => expect(somme(ls, "debit").equals(somme(ls, "credit"))).toBe(true);

describe("constructeurs de lignes", () => {
  it("transfert : Dt destination / Ct source, équilibré", () => {
    const ls = lignesTransfert({ source: BANQUE, destination: EPARGNE, montant: 1500.456 });
    equilibree(ls);
    expect(ls[0]).toMatchObject({ accountId: "e" });
    expect(String(ls[0].debit)).toBe("1500.46");
    expect(ls[1]).toMatchObject({ accountId: "b" });
  });

  it("transfert : refuse montant nul/négatif, même compte, compte hors trésorerie, compte inactif", () => {
    expect(() => lignesTransfert({ source: BANQUE, destination: EPARGNE, montant: 0 })).toThrow(/supérieur à 0/);
    expect(() => lignesTransfert({ source: BANQUE, destination: EPARGNE, montant: -5 })).toThrow(/supérieur à 0/);
    expect(() => lignesTransfert({ source: BANQUE, destination: EPARGNE, montant: "abc" })).toThrow(/invalide/);
    expect(() => lignesTransfert({ source: BANQUE, destination: BANQUE, montant: 10 })).toThrow(/différents/);
    expect(() => lignesTransfert({ source: BANQUE, destination: CHARGE, montant: 10 })).toThrow(/trésorerie/);
    expect(() => lignesTransfert({ source: { ...BANQUE, actif: false }, destination: EPARGNE, montant: 10 })).toThrow(/inactif/);
    expect(() => lignesTransfert({ source: undefined, destination: EPARGNE, montant: 10 })).toThrow(/introuvable/);
  });

  it("paiement de carte : Dt carte / Ct banque ; refuse une carte qui n'est pas un passif", () => {
    const ls = lignesPaiementCarte({ carte: CARTE, banque: BANQUE, montant: 250 });
    equilibree(ls);
    expect(ls[0]).toMatchObject({ accountId: "v" });
    expect(ls[1]).toMatchObject({ accountId: "b" });
    expect(() => lignesPaiementCarte({ carte: CHARGE, banque: BANQUE, montant: 250 })).toThrow(/carte de crédit/);
    expect(() => lignesPaiementCarte({ carte: CARTE, banque: CHARGE, montant: 250 })).toThrow(/trésorerie/);
    expect(lignesPaiementCarte({ carte: c("x", "2055", "PASSIF", null, "Visa Affaires"), banque: BANQUE, montant: 1 })).toHaveLength(2);
  });

  it("remise : solde 2200/2210 contre 1300/1310 et la banque (net payé), équilibrée", () => {
    const { lignes, net } = lignesRemiseTaxes({ comptes: { tps: TPS, tvq: TVQ, cti: CTI, rti: RTI }, banque: BANQUE, periode: "2026-T3", montants: { tpsPercue: 500, cti: 100, tvqPercue: 997.5, rti: 199.5 } });
    equilibree(lignes);
    expect(Number(net)).toBe(1198);
    expect(lignes.find((l) => l.accountId === "b")).toMatchObject({ credit: expect.anything() });
    expect(String(lignes.find((l) => l.accountId === "b")!.credit)).toBe("1198");
  });

  it("remise : remboursement (CTI > perçue) = débit de la banque", () => {
    const { lignes, net } = lignesRemiseTaxes({ comptes: { tps: TPS, tvq: TVQ, cti: CTI, rti: RTI }, banque: BANQUE, periode: "2026-T1", montants: { tpsPercue: 10, cti: 60, tvqPercue: 0, rti: 0 } });
    equilibree(lignes);
    expect(Number(net)).toBe(-50);
    expect(String(lignes.find((l) => l.accountId === "b")!.debit)).toBe("50");
  });

  it("remise : refuse tout à 0, un montant négatif, une banque hors trésorerie", () => {
    const base = { comptes: { tps: TPS, tvq: TVQ, cti: CTI, rti: RTI }, banque: BANQUE, periode: "2026-T3" };
    expect(() => lignesRemiseTaxes({ ...base, montants: { tpsPercue: 0, cti: 0, tvqPercue: 0, rti: 0 } })).toThrow(/rien à enregistrer/);
    expect(() => lignesRemiseTaxes({ ...base, montants: { tpsPercue: -1, cti: 0, tvqPercue: 0, rti: 0 } })).toThrow(/invalide/);
    expect(() => lignesRemiseTaxes({ ...base, banque: CHARGE, montants: { tpsPercue: 5, cti: 0, tvqPercue: 0, rti: 0 } })).toThrow(/trésorerie/);
  });

  it("écriture manuelle : équilibrée acceptée ; déséquilibre, compte de contrôle, ligne débit ET crédit refusés", () => {
    const comptes = new Map(TOUS.map((x) => [x.id, x]));
    equilibree(lignesManuelles([{ accountId: "ch", debit: 12.5 }, { accountId: "dv", credit: 12.5 }], comptes));
    expect(() => lignesManuelles([{ accountId: "ch", debit: 12.5 }, { accountId: "dv", credit: 12.49 }], comptes)).toThrow(/déséquilibrée/);
    expect(() => lignesManuelles([{ accountId: "cl", debit: 10 }, { accountId: "dv", credit: 10 }], comptes)).toThrow(/1100/);
    expect(() => lignesManuelles([{ accountId: "ch", debit: 10, credit: 10 }, { accountId: "dv", credit: 10 }], comptes)).toThrow(/OU/);
    expect(() => lignesManuelles([{ accountId: "ch", debit: 10 }], comptes)).toThrow(/2 lignes/);
    expect(() => lignesManuelles([{ accountId: "zz", debit: 10 }, { accountId: "dv", credit: 10 }], comptes)).toThrow(/introuvable/);
  });
});

describe("dates et trimestres (heure de Québec)", () => {
  it("le soir du 30 à Québec reste le 30 ; le futur est refusé", () => {
    const maintenant = new Date("2026-12-01T02:30:00Z"); // 30 nov., 21 h 30 à Québec
    expect(dateOperation(undefined, maintenant).toISOString()).toBe("2026-11-30T12:00:00.000Z");
    expect(() => dateOperation("2026-12-01", maintenant)).toThrow(/futur/);
    expect(() => dateOperation("2026-02-30", maintenant)).toThrow(/invalide/);
  });

  it("trimestre : format AAAA-Tn, bornes civiles", () => {
    const t = trimestreRemise("2026-t3");
    expect(t.periode).toBe("2026-T3");
    expect(t.de.toISOString()).toBe("2026-07-01T00:00:00.000Z");
    expect(t.a.toISOString()).toBe("2026-09-30T23:59:59.999Z");
    expect(() => trimestreRemise("2026-T5")).toThrow(/invalide/);
  });
});

// ── Base simulée : juste ce que postEntryTx / reverseEntryTx / operations lisent et écrivent ──
function fausseBase(o: { bancaires?: string[]; cloture?: Date | null; existantes?: Record<string, unknown>[] } = {}) {
  const ecritures: Record<string, unknown>[] = [...(o.existantes ?? [])];
  let seq = 0;
  const choisir = (where: { id?: { in: string[] }; numero?: { in: string[] } } = {}) =>
    TOUS.filter((a) => (!where.id || where.id.in.includes(a.id)) && (!where.numero || where.numero.in.includes(a.numero)));
  const tx = {
    $executeRaw: async () => 0,
    account: { findMany: async ({ where }: { where: { id?: { in: string[] }; numero?: { in: string[] } } }) => choisir(where) },
    bankAccount: { count: async ({ where }: { where: { accountId: { in: string[] } } }) => where.accountId.in.filter((id) => (o.bancaires ?? []).includes(id)).length },
    periodClosing: { findFirst: async () => (o.cloture ? { dateCloture: o.cloture } : null) },
    acctSequence: { upsert: async () => ({ value: ++seq }) },
    journalEntry: {
      findFirst: async ({ where }: { where: { sourceType?: string; sourceId?: string } }) =>
        ecritures.find((e) => e.sourceType === where.sourceType && e.sourceId === where.sourceId && !e.reversedBy) ?? null,
      findUnique: async ({ where }: { where: { id: string } }) => ecritures.find((e) => e.id === where.id) ?? null,
      create: async ({ data }: { data: Record<string, unknown> & { lignes: { create: unknown[] } } }) => {
        const e = { ...data, id: `je${ecritures.length + 1}`, lignes: data.lignes.create };
        ecritures.push(e);
        return e;
      },
    },
  };
  const db = { ...tx, $transaction: async (f: (t: typeof tx) => unknown) => f(tx) };
  return { db: db as unknown as PrismaClient, ecritures };
}

const CTX = { createdById: "u1", accesBanque: true, organizationId: "org_test", maintenant: new Date("2026-12-18T15:00:00Z") };

describe("enregistrement (une écriture EJ- en partie double)", () => {
  it("transfert : une écriture MANUEL équilibrée, numéro EJ-, date à midi UTC", async () => {
    const { db, ecritures } = fausseBase();
    const r = await enregistrerTransfert(db, { date: "2026-12-10", sourceId: "b", destinationId: "e", montant: 300 }, CTX);
    expect(r.numero).toBe("EJ-000001");
    const e = ecritures[0] as { sourceType: string; date: Date; lignes: LineInput[]; statut: string };
    expect(e.sourceType).toBe("MANUEL");
    expect(e.statut).toBe("COMPTABILISE");
    expect(e.date.toISOString()).toBe("2026-12-10T12:00:00.000Z");
    equilibree(e.lignes);
  });

  it("banque privée : refus sans accès à la banque si une ligne touche un compte bancaire, rien n'est écrit", async () => {
    const { db, ecritures } = fausseBase({ bancaires: ["b"] });
    await expect(enregistrerPaiementCarte(db, { carteId: "v", banqueId: "b", montant: 50 }, { ...CTX, accesBanque: false })).rejects.toThrow(/Réservé/);
    expect(ecritures).toHaveLength(0);
    // Même opération avec l'accès : passe.
    await expect(enregistrerPaiementCarte(db, { carteId: "v", banqueId: "b", montant: 50 }, CTX)).resolves.toMatchObject({ numero: "EJ-000001" });
  });

  it("période fermée : refus", async () => {
    const { db } = fausseBase({ cloture: new Date("2026-11-30T23:59:59.999Z") });
    await expect(enregistrerEcritureManuelle(db, { date: "2026-11-15", description: "x", lignes: [{ accountId: "ch", debit: 5 }, { accountId: "dv", credit: 5 }] }, CTX)).rejects.toThrow(/Période fermée/);
  });

  it("écriture manuelle sans description : refus", async () => {
    const { db } = fausseBase();
    await expect(enregistrerEcritureManuelle(db, { description: "  ", lignes: [{ accountId: "ch", debit: 5 }, { accountId: "dv", credit: 5 }] }, CTX)).rejects.toThrow(/Description/);
  });

  it("remise : REMISE_TAXES rattachée au trimestre ; trimestre non terminé et 2e remise refusés", async () => {
    const { db, ecritures } = fausseBase();
    const montants = { tpsPercue: 500, cti: 100, tvqPercue: 997.5, rti: 199.5 };
    await expect(enregistrerRemiseTaxes(db, { periode: "2026-T4", date: "2026-12-18", banqueId: "b", montants }, CTX)).rejects.toThrow(/pas terminé/);
    const r = await enregistrerRemiseTaxes(db, { periode: "2026-T3", date: "2026-10-28", banqueId: "b", montants }, CTX);
    expect(r.net).toBe(1198);
    const e = ecritures[0] as { sourceType: string; sourceId: string; lignes: LineInput[] };
    expect(e).toMatchObject({ sourceType: "REMISE_TAXES", sourceId: "2026-T3" });
    equilibree(e.lignes);
    await expect(enregistrerRemiseTaxes(db, { periode: "2026-T3", banqueId: "b", montants }, CTX)).rejects.toThrow(/déjà enregistrée/);
  });

  it("contrepassation : seulement les opérations (pas les pièces), écriture inverse", async () => {
    const lignes = [{ accountId: "ch", debit: new Prisma.Decimal(5), credit: new Prisma.Decimal(0), description: null, projectId: null, taxCodeId: null }, { accountId: "dv", debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(5), description: null, projectId: null, taxCodeId: null }];
    const { db, ecritures } = fausseBase({
      existantes: [
        { id: "m1", numero: "EJ-000010", description: "Reclassement", sourceType: "MANUEL", sourceId: null, statut: "COMPTABILISE", reversalOfId: null, reversedBy: null, lignes },
        { id: "f1", numero: "EJ-000011", description: "Facture", sourceType: "FACTURE_CLIENT", sourceId: "inv", statut: "COMPTABILISE", reversalOfId: null, reversedBy: null, lignes },
      ],
    });
    await expect(contrepasserOperation(db, { entryId: "f1" }, CTX)).rejects.toThrow(/pièce/);
    const r = await contrepasserOperation(db, { entryId: "m1", motif: "erreur de compte" }, CTX);
    const inv = ecritures.find((e) => e.id === r.id) as { sourceType: string; reversalOfId: string; lignes: { accountId: string; debit: Prisma.Decimal; credit: Prisma.Decimal }[]; description: string };
    expect(inv.sourceType).toBe("CONTREPASSATION");
    expect(inv.reversalOfId).toBe("m1");
    expect(inv.description).toMatch(/erreur de compte/);
    expect(Number(inv.lignes[0].credit)).toBe(5);
  });
});
