/**
 * Scanner de factures — plafond d'appels IA (lib/ia-quota.ts) à la lecture d'un reçu de la file, sur une base JETABLE
 * (scripts/tests-integration.sh). Le quota et le modèle sont des doublures :
 *  - quota atteint → le reçu passe en ERREUR avec le message du quota, le modèle n'est PAS appelé, « Relire » le remet à A_LIRE ;
 *  - lecture réussie → UNE réservation, au nom de la personne qui a déposé le reçu.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it as itVitest, vi } from "vitest";
import type { LectureRecu } from "./types";

const lecture = (): LectureRecu => ({
  fournisseur: "Quincaillerie Test", date: "2026-12-10", heure: null, sousTotal: 100, tps: 5, tvq: 9.98, pourboire: 0, total: 114.98,
  categorie: "Matériaux & Fournitures", description: null, confiance: 95, confiances: {}, vehiculeSuggere: false,
  numeroPiece: "Q-1", bonCommande: null, chantierIndique: null, adresseFournisseur: null, numeroTps: null, numeroTvq: null,
  modePaiement: "DEBIT", carteFin: null, aPayer: false, echeance: null, conditions: null, litres: null, lignes: [], modele: "test",
});
const MESSAGE_QUOTA = "Limite quotidienne atteinte : 150 analyses IA par utilisateur et par jour.";
const h = vi.hoisted(() => ({
  lireRecuTexte: vi.fn(),
  reserverAppelIa: vi.fn(),
}));
vi.mock("@/lib/receipt-ai", async (orig) => ({ ...(await orig<typeof import("@/lib/receipt-ai")>()), lireRecuTexte: h.lireRecuTexte }));
vi.mock("@/lib/ia-quota", () => ({ reserverAppelIa: h.reserverAppelIa }));

import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { creerOrganisationTest, type OrgTest } from "@/lib/projects/fabrique-int-test";
import { deposerRecu, lireRecuScan, relireRecu, vueRecuScan } from "./file";

const ORG = `org_test_scan_quota_${Date.now().toString(36)}`;
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Scan quota test");
}, 120_000);

beforeEach(() => {
  h.lireRecuTexte.mockReset().mockResolvedValue(lecture());
  h.reserverAppelIa.mockReset().mockResolvedValue({ ok: true });
});

afterAll(() => prisma.$disconnect());

const deposer = (soumisParId: string | null) =>
  deposerRecu(t.db, ORG, {
    documentId: null, texte: "Quincaillerie Test, facture Q-1, total 114,98 $", nomFichier: null, typeFichier: "text/plain", origine: "BUREAU", soumisParId,
  });
const jobs = (id: string) => t.db.scheduledJob.count({ where: { type: "SCAN_RECU", status: "PENDING", payload: { path: ["recuScanId"], equals: id } } });

describe("Scanner de factures — plafond d'appels IA (base réelle)", () => {
  it("quota atteint : ERREUR avec le message du quota, modèle jamais appelé ; « Relire » remet à A_LIRE", async () => {
    h.reserverAppelIa.mockResolvedValue({ ok: false, message: MESSAGE_QUOTA });
    const { id } = await deposer(t.userId);

    await lireRecuScan(ORG, id); // erreur définitive : ne lève pas (rien à réessayer avant « Relire »)
    expect(h.reserverAppelIa).toHaveBeenCalledTimes(1);
    expect(h.lireRecuTexte).not.toHaveBeenCalled();
    const vue = await vueRecuScan(t.db, id, { accesBanque: false });
    expect(vue).toMatchObject({ statut: "ERREUR", erreur: MESSAGE_QUOTA, lecture: null });

    expect(await jobs(id)).toBe(1); // le job du dépôt (le répartiteur l'aurait sauté : statut ≠ A_LIRE)
    await relireRecu(t.db, id);
    const apres = await t.db.recuScan.findFirstOrThrow({ where: { id }, select: { statut: true, erreur: true, essais: true, luLe: true } });
    expect(apres).toEqual({ statut: "A_LIRE", erreur: null, essais: 0, luLe: null });
    expect(await jobs(id)).toBe(2); // nouvelle lecture planifiée

    // Quota revenu : la relecture lit enfin le reçu.
    h.reserverAppelIa.mockResolvedValue({ ok: true });
    await lireRecuScan(ORG, id);
    expect(h.lireRecuTexte).toHaveBeenCalledTimes(1);
    expect((await vueRecuScan(t.db, id, { accesBanque: false }))?.statut).toBe("LU");
  });

  it("lecture réussie : une seule réservation, au nom de la personne qui a déposé le reçu", async () => {
    const { id } = await deposer(t.userId);
    await lireRecuScan(ORG, id);
    expect(h.lireRecuTexte).toHaveBeenCalledTimes(1);
    expect(h.reserverAppelIa).toHaveBeenCalledTimes(1);
    expect(h.reserverAppelIa).toHaveBeenCalledWith(expect.objectContaining({ id: t.userId }), "scan_depense");

    // Relancée (déjà lu) : ni lecture ni réservation de plus.
    await lireRecuScan(ORG, id);
    expect(h.reserverAppelIa).toHaveBeenCalledTimes(1);
  });

  it("reçu sans personne qui l'a déposé : lu sans réservation (comportement actuel de file.ts)", async () => {
    const { id } = await deposer(null);
    await lireRecuScan(ORG, id);
    expect(h.reserverAppelIa).not.toHaveBeenCalled();
    expect(h.lireRecuTexte).toHaveBeenCalledTimes(1);
  });
});
