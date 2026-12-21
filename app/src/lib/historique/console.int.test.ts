/**
 * Lot H7 — console : recharge de l'enveloppe d'import (base JETABLE, aussi en crm_app avec RLS_APP=1).
 *   - la recharge relève les limites (surcharges journalisées avec le motif) et relance le lot en pause ;
 *   - l'état de la console ne compte que l'entreprise visée ; une entreprise sans limite ne se recharge pas.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { droitsDe, invaliderDroits } from "@/lib/acces/droits";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { etatHistoriqueConsole, rechargerEnveloppe } from "./console";
import { TYPE_JOB_EXTRACTION } from "./extraction";

const H = "org_test_historique_h7";
const B = "org_test_historique_b7";
const UID = "utilisateur-test-h7";
const PAR = { id: UID, name: "Plateforme (test)", email: "plateforme-h7@exemple.test" };

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  for (const [id, nom] of [[H, "Entreprise H7 (test)"], [B, "Entreprise B7 (test)"]]) await prisma.organization.upsert({ where: { id }, update: {}, create: { id, nom } });
  await prisma.user.upsert({ where: { id: UID }, update: {}, create: { id: UID, name: PAR.name, email: PAR.email, passwordHash: "x" } });
  const d = prismaPourOrg(prisma, H);
  await d.organizationEntitlement.create({ data: { organizationId: H, cle: "import_historique", valeur: true, modifieParId: UID } });
  invaliderDroits(H);
  const lot = await d.importHistorique.create({ data: { organizationId: H, nom: "Lot en pause", statut: "EN_PAUSE", raisonPause: "Enveloppe d'import atteinte : 1000 pages analysées.", creeParId: UID } });
  await d.documentHistorique.create({ data: { organizationId: H, importId: lot.id, nom: "S-1.pdf", taille: 10, sha256: "h7-1", statut: "LU", typeDetecte: "SOUMISSION", creeParId: UID } });
});

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { id: { in: [H, B] } } });
  await prisma.user.deleteMany({ where: { id: UID } });
  await prisma.$disconnect();
});

describe("H7 — console et recharge de l'enveloppe", () => {
  it("état : fonction active par surcharge, enveloppe, lot en pause avec sa raison ; B ne voit rien de H", async () => {
    const e = await etatHistoriqueConsole(H);
    expect(e).toMatchObject({ etat: "permis", activeParSurcharge: true, lots: 1, documents: 1 });
    expect(e.enPause).toEqual([expect.objectContaining({ nom: "Lot en pause", raison: expect.stringMatching(/Enveloppe/) })]);
    expect(e.enveloppe.pagesLimite).toBe(1000);
    const b = await etatHistoriqueConsole(B);
    expect(b).toMatchObject({ etat: "lecture", lots: 0, documents: 0, enPause: [] });
  });

  it("recharge : +1000 pages et +20 $, journalisée avec le motif ; le lot en pause reprend (job créé)", async () => {
    const r = await rechargerEnveloppe(H, { pages: 1000, usd: 20, motif: "recharge payée (test)" }, PAR);
    expect(r).toMatchObject({ pages: 2000, usd: 50 });
    expect(r.lotRepris).not.toBeNull();
    const lim = (await droitsDe(H)).limites;
    expect(lim).toMatchObject({ historiquePages: 2000, historiqueBudgetUsd: 50 });
    const d = prismaPourOrg(prisma, H);
    expect((await d.importHistorique.findFirstOrThrow({ where: { organizationId: H } })).statut).toBe("EN_ATTENTE");
    expect(await d.scheduledJob.count({ where: { organizationId: H, type: TYPE_JOB_EXTRACTION, status: "PENDING" } })).toBe(1);
    const journal = await d.auditLog.findMany({ where: { organizationId: H, summary: { contains: "Recharge de l'enveloppe" } } });
    expect(journal).toHaveLength(2);
    expect(journal[0].summary).toMatch(/recharge payée \(test\)/);
    // Rien chez B.
    expect((await droitsDe(B)).limites.historiquePages).toBe(1000);
    expect(await prismaPourOrg(prisma, B).auditLog.count({ where: { organizationId: B } })).toBe(0);
  });

  it("une deuxième recharge s'additionne ; aucun lot en pause = rien à reprendre", async () => {
    const r = await rechargerEnveloppe(H, { pages: 500, usd: 0 }, PAR);
    expect(r).toMatchObject({ pages: 2500, usd: 50, lotRepris: null });
  });

  it("Exemple (aucune limite) : rien à recharger", async () => {
    await expect(rechargerEnveloppe(ORG_OPERATEUR_ID, { pages: 100, usd: 0 }, PAR)).rejects.toThrow(/aucune limite/);
  });
});
