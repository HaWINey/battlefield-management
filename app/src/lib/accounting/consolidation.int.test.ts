/**
 * Étape 7 T7.12 (R10) — états consolidés sur base JETABLE (scripts/tests-integration.sh) : deux organisations neuves,
 * ventes/achats et créance/dette intercompagnies, éliminations, écart non concordant, accès par Membership.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AccountType, SoldeNormal } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { creerOrganisation } from "@/lib/organisation/creation";
import { CHART_ACCOUNTS } from "./chart";
import { postEntry } from "./posting";
import { bilan } from "./reports";
import { bilanConsolide, ConsolidationRefusee, organisationsConsolidables, organisationsPermises, resultatsConsolides } from "./consolidation";

const jour = new Date();
let B = "";
let C = "";
let userId = "";
let autreId = "";
const ids: Record<string, string> = {};

async function compte(org: string, numero: string, nom: string, type: AccountType, soldeNormal: SoldeNormal, intercompagnie = false) {
  const a = await prismaPourOrg(prisma, org).account.create({ data: { organizationId: org, numero, nom, type, soldeNormal, intercompagnie } });
  ids[`${org}:${numero}`] = a.id;
  return a.id;
}
const id = async (org: string, numero: string) =>
  ids[`${org}:${numero}`] ?? (await prismaPourOrg(prisma, org).account.findFirstOrThrow({ where: { numero } })).id;

async function ecriture(org: string, debit: string, credit: string, montant: number) {
  await postEntry(prisma, {
    organizationId: org,
    date: jour,
    description: `test consolidation ${debit}/${credit}`,
    lignes: [{ accountId: await id(org, debit), debit: montant }, { accountId: await id(org, credit), credit: montant }],
  });
}

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  if ((await prisma.accountTemplate.count()) === 0) {
    await prisma.accountTemplate.createMany({
      data: CHART_ACCOUNTS.map((a) => ({ numero: a.numero, nom: a.nom, type: a.type, sousType: a.sousType, soldeNormal: a.soldeNormal, actif: a.actif ?? true })),
      skipDuplicates: true,
    });
  }
  const t = Date.now();
  const u = await prisma.user.create({ data: { email: `conso-${t}@test.local`, name: "Comptable groupe", passwordHash: "x", role: "ADMIN" } });
  userId = u.id;
  const autre = await prisma.user.create({ data: { email: `conso-autre-${t}@test.local`, name: "Autre", passwordHash: "x", role: "ADMIN" } });
  autreId = autre.id;
  B = (await creerOrganisation({ nom: `Société mère ${t}`, proprietaireId: userId, par: { id: userId, name: "Test" } })).organizationId;
  C = (await creerOrganisation({ nom: `SENC ${t}`, proprietaireId: userId, par: { id: userId, name: "Test" } })).organizationId;
  // L'autre utilisateur : ADMIN de B, simple FIELD dans C (pas de lecture comptable).
  await prisma.membership.create({ data: { userId: autreId, organizationId: B, role: "ADMIN" } });
  await prisma.membership.create({ data: { userId: autreId, organizationId: C, role: "FIELD" } });

  // B vend 1 000 $ à C (à recevoir) ; C l'achète (à payer). Capital externe : B 500 $, C 200 $.
  await compte(B, "1350", "Avance à recevoir — SENC", "ACTIF", "DEBIT", true);
  await compte(B, "4950", "Ventes intercompagnies", "PRODUITS", "CREDIT", true);
  await compte(C, "2350", "Avance à payer — société mère", "PASSIF", "CREDIT", true);
  await compte(C, "5900", "Achats intercompagnies", "CHARGES", "DEBIT", true);
  await ecriture(B, "1350", "4950", 1000);
  await ecriture(C, "5900", "2350", 1000);
  await ecriture(B, "1000", "3000", 500);
  await ecriture(C, "1000", "3000", 200);
});

afterAll(() => prisma.$disconnect());

const ligne = (s: { lignes: { numero: string }[] }, numero: string) => s.lignes.find((l) => l.numero === numero) as { parOrg: { toString(): string }[]; elimination: { toString(): string }; consolide: { toString(): string } } | undefined;

describe("T7.12 — bilan consolidé", () => {
  it("additionne par numéro de compte et élimine les soldes intercompagnies concordants", async () => {
    const b = await bilanConsolide([{ id: B }, { id: C }]);
    expect(ligne(b.actif, "1000")?.consolide.toString()).toBe("700");
    expect(ligne(b.actif, "1350")?.parOrg.map(String)).toEqual(["1000", "0"]);
    expect(ligne(b.actif, "1350")?.elimination.toString()).toBe("-1000");
    expect(ligne(b.actif, "1350")?.consolide.toString()).toBe("0");
    expect(ligne(b.passif, "2350")?.consolide.toString()).toBe("0");
    expect(ligne(b.capitaux, "3000")?.consolide.toString()).toBe("700");
    expect(b.resultatParOrg.map(String)).toEqual(["1000", "-1000"]);
    expect(b.resultatNet.toString()).toBe("0");
    expect(b.actif.totalConsolide.toString()).toBe("700");
    expect(b.totalPassifEtCapitaux.toString()).toBe("700");
    expect(b.ecartElimination.isZero()).toBe(true);
    expect(b.equilibre).toBe(true);
  });

  it("les états de chaque organisation restent inchangés (lecture seule)", async () => {
    expect((await bilan(prisma, {}, B)).totalActif.toString()).toBe("1500");
    expect((await bilan(prisma, {}, C)).totalActif.toString()).toBe("200");
  });
});

describe("T7.12 — résultats consolidés", () => {
  it("ventes et achats intercompagnies éliminés : résultat consolidé 0", async () => {
    const r = await resultatsConsolides([{ id: B }, { id: C }]);
    expect(ligne(r.produits, "4950")?.consolide.toString()).toBe("0");
    expect(ligne(r.charges, "5900")?.consolide.toString()).toBe("0");
    expect(r.resultatNet.toString()).toBe("0");
    expect(r.ecartElimination.isZero()).toBe(true);
  });

  it("soldes non concordants : écart montré tel quel, rien n'est forcé", async () => {
    await ecriture(B, "1350", "4950", 50); // B facture 50 $ de plus, C ne l'a pas inscrit
    const b = await bilanConsolide([{ id: B }, { id: C }]);
    expect(b.ecartElimination.toString()).toBe("-50"); // à recevoir 1 050 $ ≠ à payer 1 000 $
    expect(b.resultatParOrg.map(String)).toEqual(["1050", "-1000"]);
    expect(b.resultatElimination.toString()).toBe("-50");
    expect(b.resultatNet.toString()).toBe("0");
    expect(b.equilibre).toBe(true); // les deux côtés de chaque écriture sont éliminés : l'équation tient, l'écart est signalé
    const r = await resultatsConsolides([{ id: B }, { id: C }]);
    expect(r.ecartElimination.toString()).toBe("-50"); // ventes 1 050 $ ≠ achats 1 000 $
    expect(r.resultatNet.toString()).toBe("0");
  });
});

describe("T7.12 — accès", () => {
  it("seules les organisations avec lecture comptable sont consolidables", async () => {
    expect((await organisationsConsolidables(userId)).map((o) => o.id)).toEqual([B, C]);
    expect((await organisationsConsolidables(autreId)).map((o) => o.id)).toEqual([B]);
  });

  it("refuse une organisation non permise et moins de deux organisations", async () => {
    await expect(organisationsPermises(autreId, [B, C])).rejects.toBeInstanceOf(ConsolidationRefusee);
    await expect(organisationsPermises(autreId, [])).rejects.toBeInstanceOf(ConsolidationRefusee);
    await expect(organisationsPermises(userId, ["org_principale", B])).rejects.toBeInstanceOf(ConsolidationRefusee);
    expect((await organisationsPermises(userId, [])).map((o) => o.id)).toEqual([B, C]);
  });

  it("un Membership inactif retire l'organisation", async () => {
    await prisma.membership.update({ where: { userId_organizationId: { userId, organizationId: C } }, data: { actif: false } });
    expect((await organisationsConsolidables(userId)).map((o) => o.id)).toEqual([B]);
    await prisma.membership.update({ where: { userId_organizationId: { userId, organizationId: C } }, data: { actif: true } });
  });
});
