/**
 * Scanner de factures — avis au bureau sur une base JETABLE (scripts/tests-integration.sh) : la pastille compte les reçus
 * à valider (LU et ERREUR) de SON organisation, pour les rôles des finances seulement ; la cloche avise une fois pour un
 * reçu du terrain lu, jamais pour un reçu du bureau, et pas deux fois dans l'heure.
 */
import { afterAll, beforeAll, describe, expect, it as itVitest } from "vitest";
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { instantQuebec } from "@/lib/fuseau-quebec";
import { compterPastilles } from "@/lib/pastilles";
import { creerOrganisationTest, type OrgTest } from "@/lib/projects/fabrique-int-test";
import { aviserRecuLu, compterAValider } from "./avis";

const suffixe = Date.now().toString(36);
const ORG = `org_test_scan_avis_${suffixe}`;
const AUTRE = `org_test_scan_avis_b_${suffixe}`;
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;
let autre: OrgTest;

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Scan avis test");
  autre = await creerOrganisationTest(AUTRE, "Scan avis autre");
  await prisma.membership.create({ data: { userId: t.userId, organizationId: ORG, role: "COMPTABLE" } });
}, 120_000);

afterAll(() => prisma.$disconnect());

const recu = (db: OrgTest["db"], organizationId: string, statut: string, origine = "BUREAU") =>
  db.recuScan.create({ data: { organizationId, statut, origine, texte: "Reçu de test" }, select: { id: true } });

describe("Scanner — pastille et cloche des reçus à valider (base réelle)", () => {
  it("la pastille compte LU et ERREUR de l'organisation seulement", async () => {
    expect(await compterAValider(ORG)).toBe(0);
    for (const s of ["A_LIRE", "LU", "ERREUR", "ENREGISTRE", "REJETE"]) await recu(t.db, ORG, s);
    await recu(autre.db, AUTRE, "LU");
    expect(await compterAValider(ORG)).toBe(2);
    expect(await compterAValider(AUTRE)).toBe(1);
  });

  it("rôles des finances seulement : COMPTABLE la voit, FIELD jamais", async () => {
    const compta = await compterPastilles(t.userId, "COMPTABLE", ORG);
    expect(compta.scanner).toBe(2);
    const terrain = await compterPastilles(t.userId, "FIELD", ORG);
    expect(terrain.scanner).toBeUndefined();
  });

  it("cloche : reçu du bureau = rien ; reçu du terrain = un avis regroupé ; pas deux dans l'heure", async () => {
    const midi = instantQuebec(2026, 12, 17, 12, 0);
    const bureau = await recu(t.db, ORG, "LU", "BUREAU");
    expect(await aviserRecuLu(ORG, bureau.id, midi)).toBe(false);

    const terrain = await recu(t.db, ORG, "LU", "TERRAIN");
    expect(await aviserRecuLu(ORG, terrain.id, midi)).toBe(true);
    const n = await t.db.notification.findMany({ where: { userId: t.userId, type: "scan" } });
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ titre: "4 reçus à valider, dont 1 du terrain", href: "/scanner" });

    const encore = await recu(t.db, ORG, "LU", "TERRAIN");
    expect(await aviserRecuLu(ORG, encore.id, new Date(midi.getTime() + 30 * 60_000))).toBe(false);
    expect(await aviserRecuLu(ORG, encore.id, new Date(midi.getTime() + 61 * 60_000))).toBe(true);
    expect(await t.db.notification.count({ where: { userId: t.userId, type: "scan" } })).toBe(2);
  });

  it("jamais la nuit (heure de Québec)", async () => {
    const nuit = instantQuebec(2026, 12, 18, 22, 0);
    const r = await recu(t.db, ORG, "LU", "TERRAIN");
    expect(await aviserRecuLu(ORG, r.id, nuit)).toBe(false);
  });
});
