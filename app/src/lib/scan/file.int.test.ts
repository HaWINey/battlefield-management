/**
 * Scanner de factures sur une base JETABLE (scripts/tests-integration.sh) : dépôt → job SCAN_RECU → lecture (IA simulée)
 * → vue avec fournisseur reconnu ; doublon certain (même numéro de pièce) ; la transaction du relevé n'est JAMAIS
 * proposée sans accès à la banque (banque privée), et l'est avec.
 */
import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";
import type { LectureRecu } from "./types";

const lecture = (o: Partial<LectureRecu> = {}): LectureRecu => ({
  fournisseur: "CARRIERE SECRETE #12", date: "2026-12-10", heure: "14:32", sousTotal: 100, tps: 5, tvq: 9.98, pourboire: 0, total: 114.98,
  categorie: "Matériaux & Fournitures", description: "Pierre 0-3/4", confiance: 95, confiances: {}, vehiculeSuggere: false,
  numeroPiece: "F-555", bonCommande: null, chantierIndique: null, adresseFournisseur: null, numeroTps: null, numeroTvq: null,
  modePaiement: "CREDIT", carteFin: "4242", aPayer: false, echeance: null, conditions: null, litres: null, lignes: [], modele: "test",
  ...o,
});
// vi.mock est hissé en tête de fichier : la doublure se crée dans vi.hoisted, sa réponse se pose après.
const { lireRecuTexte } = vi.hoisted(() => ({ lireRecuTexte: vi.fn() }));
lireRecuTexte.mockImplementation(async (_t: string) => lecture());
vi.mock("@/lib/receipt-ai", async (orig) => ({ ...(await orig<typeof import("@/lib/receipt-ai")>()), lireRecuTexte }));
vi.mock("@/lib/ia-quota", () => ({ reserverAppelIa: vi.fn(async () => ({ ok: true })) }));

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { creerOrganisationTest, type OrgTest } from "@/lib/projects/fabrique-int-test";
import { deposerRecu, lireRecuScan, vueRecuScan } from "./file";
import { chercherDoublons } from "./doublons";
import { suggestionsPour } from "./suggestions";

const ORG = `org_test_scan_${Date.now().toString(36)}`;
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;
let banqueGl: string;
let charge: string;

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Scan test");
  charge = (await t.db.account.create({ data: { organizationId: ORG, numero: "5000", nom: "Matériaux", type: "CHARGES", soldeNormal: "DEBIT" } })).id;
  banqueGl = (await t.db.account.create({ data: { organizationId: ORG, numero: "2050", nom: "Carte de crédit", type: "PASSIF", soldeNormal: "CREDIT" } })).id;
}, 120_000);

afterAll(() => prisma.$disconnect());

describe("Scanner de factures — file des reçus (base réelle)", () => {
  it("dépôt → job SCAN_RECU → lecture → vue avec fournisseur reconnu et contrôles", async () => {
    const { id } = await deposerRecu(t.db, ORG, {
      documentId: null, texte: "Carrière Secrète, facture F-555, total 114,98 $", nomFichier: null, typeFichier: "text/plain", origine: "BUREAU", soumisParId: t.userId,
    });
    const job = await t.db.scheduledJob.findFirst({ where: { type: "SCAN_RECU", payload: { path: ["recuScanId"], equals: id } } });
    expect(job?.status).toBe("PENDING");

    await lireRecuScan(ORG, id);
    expect(lireRecuTexte).toHaveBeenCalledTimes(1);
    const vue = await vueRecuScan(t.db, id, { accesBanque: false });
    expect(vue?.statut).toBe("LU");
    expect(vue?.lecture?.heure).toBe("14:32");
    expect(Array.isArray(vue?.controles)).toBe(true);
    expect(vue?.suggestions?.fournisseur).toMatchObject({ vendorId: t.vendorId, correspondance: "EXACT" });
    expect(vue?.suggestions?.transactions).toEqual([]);

    // Relancée (job en retard), la lecture ne refait rien : déjà lu.
    await lireRecuScan(ORG, id);
    expect(lireRecuTexte).toHaveBeenCalledTimes(1);
  });

  it("même numéro de pièce chez le même fournisseur = doublon certain", async () => {
    const dep = await t.db.expense.create({
      data: {
        organizationId: ORG, numero: "DEP-T-0001", date: new Date("2026-09-01T12:00:00Z"), vendorId: t.vendorId, compteId: charge, compteBanqueId: banqueGl,
        montant: new Prisma.Decimal(50), total: new Prisma.Decimal(57.49), numeroPiece: "F-555",
      },
    });
    const d = await chercherDoublons(t.db, { fournisseur: "Carrière Secrète", vendorId: t.vendorId, date: "2026-12-10", total: 114.98, numeroPiece: "f-555" });
    expect(d.find((x) => x.type === "EXPENSE" && x.id === dep.id)).toMatchObject({ certain: true });
  });

  it("transaction du relevé : rien sans accès à la banque, proposée (unique) avec", async () => {
    const ba = await t.db.bankAccount.create({ data: { organizationId: ORG, nom: "Carte", accountId: banqueGl } });
    const tx = await t.db.bankTransaction.create({
      data: { organizationId: ORG, bankAccountId: ba.id, date: new Date("2026-12-11T12:00:00Z"), description: "CARRIERE SECRETE", montant: new Prisma.Decimal(-114.98) },
    });
    const sans = await suggestionsPour(t.db, lecture(), { accesBanque: false });
    expect(sans.transactions).toEqual([]);
    const avec = await suggestionsPour(t.db, lecture(), { accesBanque: true });
    expect(avec.transactions).toEqual([expect.objectContaining({ transactionId: tx.id, compteBanqueId: banqueGl, unique: true })]);
    expect(avec.compteBanqueId).toBe(banqueGl);
  });
});
