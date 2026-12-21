/**
 * L7-01 / L7-08 — lecture de l'onglet Sources sur une base JETABLE (scripts/tests-integration.sh) : les requêtes tournent
 * (période vide comprise), une dépense saisie à la main change le coût par lead de sa source, la corbeille l'enlève,
 * un lead archivé ou bidon n'est pas compté (sauf
 * l'archivage automatique des leads FINI / PERDU : un lead FINI archivé et signé reste compté), et une autre entreprise ne voit rien (isolation R2).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { periodeDeJours, periodeGlissante } from "./periode";
import { lireSources } from "./lecture";

const ORG = "org_principale";
const AUTRE = "org_test_rendement_l708";
const db = prismaPourOrg(prisma, ORG);
const SOURCE = "Référence";

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  await prismaPlateforme.organization.upsert({ where: { id: ORG }, update: {}, create: { id: ORG, nom: "Exemple (test)", estOperateur: true } });
  await prismaPlateforme.organization.upsert({ where: { id: AUTRE }, update: {}, create: { id: AUTRE, nom: "Autre (test rendement)" } });
}, 120_000);

afterAll(() => prisma.$disconnect());

describe("L7-01 / L7-08 — lecture de l'onglet Sources (base réelle)", () => {
  it("période sans aucune donnée : la lecture tourne et rend des zéros", async () => {
    const r = await lireSources(ORG, periodeDeJours("2001-01-31", 30));
    expect(r.lignes).toEqual([]);
    expect(r.total.leads).toBe(0);
    expect(r.total.depense).toBeNull();
    expect(r.totalPrecedent.leads).toBe(0);
    expect(r.constats).toEqual([]);
    expect(r.depensesManuelles).toEqual([]);
  });

  it("lead FINI archivé automatiquement et signé : compté, contrat compris", async () => {
    const p = periodeGlissante(7);
    const total = async () => (await lireSources(ORG, p)).total;
    const avant = await total();
    const lead = await db.lead.create({ data: { organizationId: ORG, title: "Luc Gagnon rendement", source: "REFERENCE", stage: "FINI", archivedAt: new Date() } });
    await db.quote.create({
      data: { organizationId: ORG, leadId: lead.id, numero: `SOU-TEST-L708-${Date.now()}`, titre: "Test rendement", status: "ACCEPTE", sousTotal: new Prisma.Decimal(1000), premierEnvoiLe: new Date(), signedAt: new Date() },
    });
    const apres = await total();
    expect(apres.leads).toBe(avant.leads + 1);
    expect(apres.contrats).toBe(avant.contrats + 1);
    expect(apres.valeurSignee).toBeCloseTo(avant.valeurSignee + 1000, 2);
  });

  it("dépense manuelle → coût par lead de sa source ; corbeille → retirée ; archivé et bidon exclus ; isolation", async () => {
    const p = periodeGlissante(7);
    const ligne = async () => (await lireSources(ORG, p)).lignes.find((l) => l.source === SOURCE);
    const avant = await ligne();
    const leadsAvant = avant?.leads ?? 0;
    const depenseAvant = avant?.depense ?? 0;

    await db.lead.create({ data: { organizationId: ORG, title: "Jean Tremblay rendement", source: "REFERENCE" } });
    await db.lead.create({ data: { organizationId: ORG, title: "Marie Côté rendement", source: "REFERENCE", archivedAt: new Date() } });
    await db.lead.create({ data: { organizationId: ORG, title: "test", source: "REFERENCE" } });
    expect((await ligne())?.leads).toBe(leadsAvant + 1);

    const dep = await db.depenseMarketing.create({
      data: { organizationId: ORG, source: SOURCE, montant: new Prisma.Decimal(100), date: new Date(`${p.jourFin}T00:00:00Z`), note: "Pancartes (test)" },
    });
    const apres = await ligne();
    expect(apres?.depense).toBeCloseTo(depenseAvant + 100, 2);
    expect(apres?.coutParLead).toBeCloseTo((depenseAvant + 100) / (leadsAvant + 1), 2);
    expect((await lireSources(ORG, p)).depensesManuelles.map((d) => d.id)).toContain(dep.id);

    // Isolation R2 : l'autre entreprise ne voit ni le lead ni la dépense.
    const autre = await lireSources(AUTRE, p);
    expect(autre.depensesManuelles.map((d) => d.id)).not.toContain(dep.id);
    expect(autre.lignes.find((l) => l.source === SOURCE)?.depense ?? null).toBeNull();

    await db.depenseMarketing.update({ where: { id: dep.id }, data: { supprimeLe: new Date() } });
    expect((await ligne())?.depense ?? 0).toBeCloseTo(depenseAvant, 2);
  });
});
