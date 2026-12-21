import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/** Rabais de signature rapide sur base JETABLE : départ à l'envoi, termes figés, réglage par soumission, état. */
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { demarrerRabaisALEnvoi, etatRabaisDevis, reglerRabaisDevis } from "./devis-rabais";
import { offreRabais, totauxAvecRabais } from "./soumission-rabais";
import { creerOrganisationTest, type OrgTest } from "./projects/fabrique-int-test";

const ORG = "org_test_rabais_signature";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
const H = 3_600_000;
let t: OrgTest;
let n = 0;
const devis = async (data: Record<string, unknown> = {}) =>
  (await t.db.quote.create({ data: { organizationId: ORG, numero: `SOU-T-${++n}`, status: "BROUILLON", sousTotal: new Prisma.Decimal(7900), tps: new Prisma.Decimal(395), tvq: new Prisma.Decimal(788.03), total: new Prisma.Decimal(9083.03), ...data } as never })).id;
const u = () => ({ id: t.userId, name: "Test" });

beforeAll(async () => { t = await creerOrganisationTest(ORG, "Rabais test"); }, 120_000);
afterAll(async () => { await prisma.$disconnect(); });

describe("rabais de signature rapide d'une soumission", () => {
  it("désactivé par défaut : l'envoi ne démarre rien", async () => {
    const id = await devis();
    await demarrerRabaisALEnvoi(id);
    const q = await t.db.quote.findUniqueOrThrow({ where: { id } });
    expect(q.rabaisDebutLe).toBeNull();
    expect((await etatRabaisDevis(id))?.etat).toBe("AUCUN");
  });

  it("réglage de l'entreprise : le décompte part à l'envoi, termes figés, un renvoi ne le repart pas", async () => {
    await t.db.organizationSettings.updateMany({ data: { rabaisSignatureActif: true, rabaisSignatureHeures: 24, rabaisSignatureType: "POURCENTAGE", rabaisSignatureValeur: new Prisma.Decimal(5) } });
    const id = await devis();
    expect((await etatRabaisDevis(id))?.etat).toBe("A_L_ENVOI");
    const envoi = new Date("2030-06-03T14:00:00.000Z");
    await demarrerRabaisALEnvoi(id, envoi);
    await t.db.quote.update({ where: { id }, data: { status: "ENVOYE" } });
    // Le réglage de l'entreprise change ensuite : l'offre déjà faite ne bouge pas.
    await t.db.organizationSettings.updateMany({ data: { rabaisSignatureValeur: new Prisma.Decimal(10), rabaisSignatureHeures: 2 } });
    await demarrerRabaisALEnvoi(id, new Date("2030-06-04T09:00:00.000Z"));
    const q = await t.db.quote.findUniqueOrThrow({ where: { id } });
    expect(q).toMatchObject({ rabaisActif: true, rabaisHeures: 24, rabaisType: "POURCENTAGE" });
    expect(Number(q.rabaisValeur)).toBe(5);
    expect(q.rabaisDebutLe?.toISOString()).toBe(envoi.toISOString());
    expect(q.rabaisFinLe?.toISOString()).toBe(new Date(envoi.getTime() + 24 * H).toISOString());
    const pendant = offreRabais(q, new Date(envoi.getTime() + 23 * H));
    expect(pendant?.etat).toBe("EN_COURS");
    expect(totauxAvecRabais(Number(q.sousTotal), pendant)).toMatchObject({ rabais: 395, ht: 7505, ttc: 8628.87 });
    expect(offreRabais(q, new Date(envoi.getTime() + 25 * H))?.etat).toBe("TERMINEE");
    expect((await etatRabaisDevis(id, new Date(envoi.getTime() + 25 * H)))?.etat).toBe("TERMINE");
    await t.db.organizationSettings.updateMany({ data: { rabaisSignatureValeur: new Prisma.Decimal(5), rabaisSignatureHeures: 24 } });
  });

  it("par soumission : aucun rabais, ou un rabais propre ; après l'envoi la fin suit le délai et le décompte peut repartir", async () => {
    const sans = await devis();
    expect((await reglerRabaisDevis(u(), sans, { actif: false })).ok).toBe(true);
    await demarrerRabaisALEnvoi(sans);
    expect((await t.db.quote.findUniqueOrThrow({ where: { id: sans } })).rabaisDebutLe).toBeNull();

    const id = await devis();
    const r = await reglerRabaisDevis(u(), id, { actif: true, type: "MONTANT", valeur: 250, heures: 48 });
    expect(r.ok && r.etat?.etat).toBe("A_L_ENVOI");
    const envoi = new Date("2030-06-03T14:00:00.000Z");
    await demarrerRabaisALEnvoi(id, envoi);
    await t.db.quote.update({ where: { id }, data: { status: "ENVOYE" } });
    let q = await t.db.quote.findUniqueOrThrow({ where: { id } });
    expect(q.rabaisFinLe?.toISOString()).toBe(new Date(envoi.getTime() + 48 * H).toISOString());
    // Délai raccourci après l'envoi : la fin est recalculée depuis le début.
    await reglerRabaisDevis(u(), id, { heures: 12 }, new Date(envoi.getTime() + H));
    q = await t.db.quote.findUniqueOrThrow({ where: { id } });
    expect(q.rabaisFinLe?.toISOString()).toBe(new Date(envoi.getTime() + 12 * H).toISOString());
    // Relancer : le décompte repart de maintenant.
    const plusTard = new Date(envoi.getTime() + 30 * H);
    await reglerRabaisDevis(u(), id, { relancer: true }, plusTard);
    q = await t.db.quote.findUniqueOrThrow({ where: { id } });
    expect(q.rabaisDebutLe?.toISOString()).toBe(plusTard.toISOString());
    expect(offreRabais(q, new Date(plusTard.getTime() + H))?.etat).toBe("EN_COURS");
    // Désactivé après l'envoi : plus d'offre.
    await reglerRabaisDevis(u(), id, { actif: false }, plusTard);
    expect(offreRabais(await t.db.quote.findUniqueOrThrow({ where: { id } }), new Date(plusTard.getTime() + H))).toBeNull();
  });

  it("saisie refusée : valeur hors bornes, soumission déjà signée", async () => {
    const id = await devis();
    expect(await reglerRabaisDevis(u(), id, { actif: true, type: "POURCENTAGE", valeur: 80 })).toMatchObject({ ok: false });
    const signee = await devis({ status: "ACCEPTE", signedAt: new Date() });
    expect(await reglerRabaisDevis(u(), signee, { actif: true, valeur: 5 })).toMatchObject({ ok: false });
  });
});
