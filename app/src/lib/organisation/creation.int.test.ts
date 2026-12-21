/**
 * Étape 7 T7.9 (R6) — création d'une organisation sur base JETABLE (scripts/tests-integration.sh) :
 * modèle de plan comptable rempli par la migration depuis le plan de Exemple (sans soldes), nouvelle
 * organisation → plan copié, taxes QC, séquences à zéro, facture + écriture équilibrée numérotées à 1,
 * rien de Exemple visible ; Exemple inchangée (plan, séquences).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg } from "./contexte";
import { creerOrganisation, CreationOrganisationRefusee, SEQUENCES_DEPART } from "./creation";
import { hasFeature } from "@/lib/acces/droits";
import { CHART_ACCOUNTS, TAX_CODES, COMPTES } from "@/lib/accounting/chart";
import { nextSequence } from "@/lib/accounting/posting";
import { postInvoiceTx } from "@/lib/accounting/documents";
import { balanceVerification } from "@/lib/accounting/reports";

const A = "org_principale";
const dbA = prismaPourOrg(prisma, A);
const jour = (iso: string) => new Date(`${iso}T12:00:00Z`);
let B = "";
let dbB: ReturnType<typeof prismaPourOrg>;
let proprietaireId = "";
let empreinteOperatriceAvant = "";
let sequencesOperatriceAvant: string[] = [];

/** Empreinte du plan de Exemple (aucune modification permise). */
async function empreinteOperatrice(): Promise<string> {
  const [r] = await prismaPlateforme.$queryRaw<{ h: string }[]>`
    SELECT md5(string_agg(concat_ws('|', "id", "numero", "nom", "type", "sousType", "soldeNormal", "parentId", "actif", "description", "updatedAt"), ',' ORDER BY "numero")) AS h
    FROM "Account" WHERE "organizationId" = ${A}`;
  return r.h;
}
const sequencesOperatrice = async () => (await dbA.acctSequence.findMany({ orderBy: { key: "asc" } })).map((s) => `${s.key}=${s.value}`);

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  // Exemple a son plan et de l'historique de numérotation AVANT la migration du modèle.
  for (const a of CHART_ACCOUNTS) {
    await dbA.account.upsert({
      where: { organizationId_numero: { organizationId: A, numero: a.numero } },
      update: {},
      create: { organizationId: A, numero: a.numero, nom: a.nom, type: a.type, sousType: a.sousType, soldeNormal: a.soldeNormal, actif: a.actif ?? true },
    });
  }
  await dbA.acctSequence.upsert({ where: { organizationId_key: { organizationId: A, key: "invoice" } }, create: { organizationId: A, key: "invoice", value: 41 }, update: {} }); // (base partagée : peut déjà exister)
  // Rejoue l'INSERT … SELECT de la migration (la base jetable était vide quand elle a tourné).
  const sql = readFileSync(path.join(process.cwd(), "prisma/migrations/20261116180000_account_template/migration.sql"), "utf8");
  const insert = sql.slice(sql.indexOf('INSERT INTO "AccountTemplate"'), sql.indexOf("DO NOTHING;") + "DO NOTHING;".length);
  await prisma.accountTemplate.deleteMany();
  await prismaPlateforme.$executeRawUnsafe(insert);

  const u = await prisma.user.create({ data: { email: `proprio-${Date.now()}@test.local`, name: "Propriétaire", passwordHash: "x", role: "ADMIN" } });
  proprietaireId = u.id;
  empreinteOperatriceAvant = await empreinteOperatrice();
  sequencesOperatriceAvant = await sequencesOperatrice();
  const r = await creerOrganisation({ nom: `Org test ${Date.now()}`, proprietaireId, par: { id: u.id, name: "L'admin" } });
  B = r.organizationId;
  dbB = prismaPourOrg(prisma, B);
});

afterAll(() => prisma.$disconnect());

describe("T7.9 — modèle de plan comptable (migration)", () => {
  it("la migration copie la STRUCTURE du plan de Exemple (numéro, nom, type, sous-type, solde normal, actif)", async () => {
    const modele = await prisma.accountTemplate.findMany({ orderBy: { numero: "asc" } });
    expect(modele.map((m) => m.numero)).toEqual([...CHART_ACCOUNTS.map((a) => a.numero)].sort());
    const c = CHART_ACCOUNTS.find((a) => a.numero === "2500")!;
    expect(modele.find((m) => m.numero === "2500")).toEqual(expect.objectContaining({ nom: c.nom, type: c.type, sousType: c.sousType, soldeNormal: c.soldeNormal, actif: false }));
  });
});

describe("T7.9 — R6 : nouvelle organisation", () => {
  it("organisation non opératrice, paramètres, propriétaire ADMIN, journal", async () => {
    expect(await prisma.organization.findUniqueOrThrow({ where: { id: B } })).toEqual(expect.objectContaining({ estOperateur: false }));
    const s = await dbB.organizationSettings.findUniqueOrThrow({ where: { organizationId: B } });
    expect(s.nomCommercial).toMatch(/^Org test/);
    expect(s.raisonSociale).toBe(s.nomCommercial);
    expect(s.neq).toBeNull();
    expect(await prisma.membership.findMany({ where: { organizationId: B }, select: { userId: true, role: true, actif: true } })).toEqual([{ userId: proprietaireId, role: "ADMIN", actif: true }]);
    expect(await prismaPourOrg(prisma, B).auditLog.count({ where: { entityType: "ORGANISATION", entityId: B, action: "CREATE" } })).toBe(1);
  });

  it("plan comptable copié du modèle (comptes distincts de Exemple), taxes QC, séquences à zéro, modules désactivés", async () => {
    const comptesB = await dbB.account.findMany();
    expect(comptesB.length).toBe(await prisma.accountTemplate.count());
    const idsOperatrice = new Set((await dbA.account.findMany({ select: { id: true } })).map((a) => a.id));
    expect(comptesB.some((a) => idsOperatrice.has(a.id))).toBe(false);
    expect(comptesB.every((a) => a.organizationId === B)).toBe(true);
    const taxes = await dbB.taxCode.findMany({ include: { compteTpsAPercevoir: true } });
    expect(taxes.map((t) => t.code).sort()).toEqual(TAX_CODES.map((t) => t.code).sort());
    const tq = taxes.find((t) => t.code === "TPS_TVQ")!;
    expect([tq.tauxTps.toString(), tq.tauxTvq.toString()]).toEqual(["0.05", "0.09975"]);
    expect(tq.compteTpsAPercevoir?.organizationId).toBe(B);
    expect(tq.compteTpsAPercevoir?.numero).toBe("2200");
    const seq = await dbB.acctSequence.findMany({ orderBy: { key: "asc" } });
    expect(seq.map((x) => `${x.key}=${x.value}`)).toEqual([...SEQUENCES_DEPART].sort().map((k) => `${k}=0`));
    // Module 13 R8 / R13 : plan BETA (connecteur MCP inclus : décision de l'admin ; api_publique exclue), aucun FeatureFlag
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: B }, select: { plan: { select: { code: true } } } })).plan?.code).toBe("BETA");
    expect(await hasFeature(B, "mcp")).toBe(true);
    expect(await hasFeature(B, "api_publique")).toBe(false);
    expect(await hasFeature(B, "crm")).toBe(true);
    expect(await dbB.featureFlag.count()).toBe(0);
  });

  it("peut créer une facture : FAC-000001, écriture EJ-000001 équilibrée par postEntry, comptes de B seulement", async () => {
    const client = await dbB.client.create({ data: { organizationId: B, name: "Client de Org test" } });
    const produit = (await dbB.account.findFirstOrThrow({ where: { type: "PRODUITS", actif: true }, orderBy: { numero: "asc" } })).id;
    const { inv, ef } = await dbB.$transaction(async (tx) => {
      const taxe = await tx.taxCode.findUniqueOrThrow({ where: { organizationId_code: { organizationId: B, code: "TPS_TVQ" } } });
      const montant = new Prisma.Decimal(500);
      const tps = montant.times(taxe.tauxTps).toDecimalPlaces(2);
      const tvq = montant.times(taxe.tauxTvq).toDecimalPlaces(2);
      const n = await nextSequence(tx, "invoice");
      const inv = await tx.invoice.create({
        data: {
          organizationId: B, numero: `FAC-${String(n).padStart(6, "0")}`, clientId: client.id, statut: "ENVOYEE", date: jour("2026-11-16"),
          sousTotal: montant, tps, tvq, total: montant.plus(tps).plus(tvq),
          lignes: { create: [{ organizationId: B, description: "Travaux", quantite: 1, prixUnitaire: montant, montant, compteProduitId: produit, taxCodeId: taxe.id }] },
        },
      });
      return { inv, ef: await postInvoiceTx(tx, inv.id) };
    });
    expect(inv.numero).toBe("FAC-000001");
    expect(ef.numero).toBe("EJ-000001");
    const lignes = await dbB.journalLine.findMany({ where: { journalEntryId: ef.id } });
    const d = lignes.reduce((s, l) => s.plus(l.debit), new Prisma.Decimal(0));
    const c = lignes.reduce((s, l) => s.plus(l.credit), new Prisma.Decimal(0));
    expect(d.equals(c)).toBe(true);
    expect(d.toFixed(2)).toBe("574.88");
    const idsB = new Set((await dbB.account.findMany({ select: { id: true } })).map((a) => a.id));
    expect(lignes.every((l) => l.organizationId === B && idsB.has(l.accountId))).toBe(true);
    expect((await balanceVerification(dbB)).equilibre).toBe(true);
    const clientsB = await dbB.account.findUniqueOrThrow({ where: { organizationId_numero: { organizationId: B, numero: COMPTES.CLIENTS } } });
    expect(lignes.some((l) => l.accountId === clientsB.id)).toBe(true);
  });

  it("rien de Exemple n'est visible depuis B ; Exemple inchangée (plan et séquences)", async () => {
    expect(await dbB.invoice.count()).toBe(1);
    expect(await dbB.journalEntry.count()).toBe(1);
    expect((await dbB.account.findMany()).every((a) => a.organizationId === B)).toBe(true);
    expect(await empreinteOperatrice()).toBe(empreinteOperatriceAvant);
    expect(await sequencesOperatrice()).toEqual(sequencesOperatriceAvant);
    expect(sequencesOperatriceAvant.length).toBeGreaterThan(0);
    expect(await prisma.organization.findUniqueOrThrow({ where: { id: A } })).toEqual(expect.objectContaining({ estOperateur: true }));
  });

  it("refus : nom déjà pris, propriétaire inconnu, modèle vide — et rien n'est créé (transaction)", async () => {
    const nom = (await prisma.organization.findUniqueOrThrow({ where: { id: B } })).nom;
    const avant = await prisma.organization.count();
    await expect(creerOrganisation({ nom: nom.toUpperCase(), proprietaireId, par: { id: proprietaireId } })).rejects.toBeInstanceOf(CreationOrganisationRefusee);
    await expect(creerOrganisation({ nom: "Autre", proprietaireId: "inconnu", par: { id: proprietaireId } })).rejects.toBeInstanceOf(CreationOrganisationRefusee);
    const modele = await prisma.accountTemplate.findMany();
    await prisma.accountTemplate.deleteMany();
    try {
      await expect(creerOrganisation({ nom: "Sans modèle", proprietaireId, par: { id: proprietaireId } })).rejects.toThrow(/Modèle de plan comptable vide/);
    } finally {
      await prisma.accountTemplate.createMany({ data: modele });
    }
    expect(await prisma.organization.count()).toBe(avant);
  });
});
