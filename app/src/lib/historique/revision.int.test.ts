/**
 * Import de l'historique, lot H3 (révision humaine) — base JETABLE (scripts/tests-integration.sh, aussi en crm_app avec
 * RLS_APP=1), stockage local temporaire. Documents inventés (tableurs lus en code), aucune donnée réelle, aucun appel IA.
 *   - correction en ligne : contrôles refaits en code, trace des corrections, conflit de version ;
 *   - décisions : VALIDE avec qui et quand (= données de H4), rejet, « à revoir » ; validation en lot des documents sans alerte ;
 *   - versions d'une même soumission : l'ancienne ne compte pas ;
 *   - lecture seule (fonction retirée) : plus de correction ni de décision, mais lecture, export et suppression ;
 *   - suppression d'un document et de TOUT l'historique, fichiers stockés compris ;
 *   - isolation : une autre entreprise ne voit, ne décide, n'exporte et ne supprime rien de H, même avec ses identifiants.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const UID = "utilisateur-test-h3";
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "utilisateur-test-h3", role: "ADMIN", name: "Réviseur test" } }), authBrut: async () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { invaliderDroits } from "@/lib/acces/droits";
import { stockage } from "@/lib/storage";
import { deposer } from "./depot";
import { jourDe, type Correction } from "./revision";
import {
  aDesDonneesHistorique, compteursRevision, corrigerDocument, deciderDocument, documentsSansAlerte, donneesValidees, marquerVersion, RevisionRefusee,
  supprimerDocument, supprimerToutHistorique, validerSansAlerte,
} from "./revision-donnees";
import { corrigerDocumentAction, deciderDocumentAction } from "@/app/(app)/estimations/historique/actions";
import { supprimerDocumentAction } from "@/app/(app)/estimations/historique/actions-donnees";
import { GET as exportRoute } from "@/app/api/historique/export/route";
import { GET as originalRoute } from "@/app/api/historique/documents/[id]/original/route";

const H = "org_test_historique_h3";
const B = "org_test_historique_b3";
let dossier: string;
const ancien = process.env.UPLOAD_DIR;

const csv = (lignes: string[]) => Buffer.from(["Description,Qté,Unité,Prix unitaire,Montant", ...lignes].join("\n"));
const BON = (n: number) => csv([`Pavé uni posé ${n},400,pi²,12.5,5000`, "Bordure,80,pi lin.,10,800", "Sous-total,,,,5800"]);
// Somme des lignes ≠ sous-total → alerte SOMME_LIGNES.
const FAUX = csv(["Dalle de béton,200,pi²,9,1700", "Sous-total,,,,1800"]);

async function entitlement(org: string, cle: string, valeur: unknown) {
  await prismaPourOrg(prisma, org).organizationEntitlement.upsert({
    where: { organizationId_cle: { organizationId: org, cle } },
    create: { organizationId: org, cle, valeur: valeur as never, modifieParId: "test" },
    update: { valeur: valeur as never },
  });
  invaliderDroits(org);
}

async function lotAvec(org: string, fichiers: [string, Buffer][]) {
  const lot = await prismaPourOrg(prisma, org).importHistorique.create({ data: { organizationId: org, nom: "Lot H3", creeParId: UID } });
  const ids: string[] = [];
  for (const [nom, donnees] of fichiers) {
    const [r] = await deposer({ orgId: org, importId: lot.id, userId: UID, nom, source: { donnees } });
    expect(r.statut).toBe("A_REVISER");
    ids.push(r.id!);
  }
  await prismaPourOrg(prisma, org).importHistorique.update({ where: { id: lot.id }, data: { statut: "A_REVISER" } });
  return { lot, ids };
}

async function document(org: string, id: string) {
  return prismaPourOrg(prisma, org).documentHistorique.findUniqueOrThrow({
    where: { id, organizationId: org },
    include: { pieces: { include: { lignes: { orderBy: { ordre: "asc" } } } } },
  });
}

/** Correction « telle quelle » d'un document (à modifier ensuite). */
async function correctionDe(org: string, id: string): Promise<Correction> {
  const d = await document(org, id);
  const n = (x: unknown) => (x === null ? null : Number(x));
  return {
    documentId: id, version: d.updatedAt.toISOString(), observations: [],
    pieces: d.pieces.map((p) => ({
      id: p.id, typeDocument: p.typeDocument, date: jourDe(p.date), numero: p.numero, ville: p.ville, region: p.region, typeSoumission: p.typeSoumission,
      categorie: p.categorie, sousTotal: n(p.sousTotal), tps: n(p.tps), tvq: n(p.tvq), total: n(p.total), acompte: n(p.acompte), issue: p.issue, fournisseur: p.fournisseur,
      lignes: p.lignes.map((l) => ({
        id: l.id, description: l.description, quantite: n(l.quantite), unite: l.uniteBrute, prixUnitaire: n(l.prixUnitaire), montant: n(l.montant),
        nature: l.nature, categorie: l.categorie, groupe: l.groupe, heures: n(l.heures), taux: n(l.taux),
      })),
    })),
  };
}

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  dossier = await mkdtemp(path.join(tmpdir(), "historique-h3-"));
  process.env.UPLOAD_DIR = dossier;
  for (const [id, nom] of [[H, "Entreprise H3 (test)"], [B, "Entreprise B3 (test)"]]) {
    await prisma.organization.upsert({ where: { id }, update: {}, create: { id, nom } });
  }
  // Réviseur inventé (le journal d'audit des actions exige un utilisateur existant).
  await prisma.user.upsert({ where: { id: UID }, update: {}, create: { id: UID, name: "Réviseur test", email: "reviseur-h3@exemple.test", passwordHash: "x" } });
  await entitlement(H, "import_historique", true);
  await entitlement(B, "import_historique", true);
});

afterAll(async () => {
  process.env.UPLOAD_DIR = ancien;
  await rm(dossier, { recursive: true, force: true });
  await prisma.organization.deleteMany({ where: { id: { in: [H, B] } } });
  await prisma.user.deleteMany({ where: { id: UID } });
  await prisma.$disconnect();
});

describe("H3 — correction en ligne", () => {
  it("corriger un montant : l'alerte disparaît (contrôle refait en code), la valeur extraite reste dans la trace", async () => {
    const { ids: [id] } = await lotAvec(H, [["S-faux.csv", FAUX]]);
    expect((await document(H, id)).nbAlertes).toBe(2); // somme des lignes + quantité × prix
    const c = await correctionDe(H, id);
    c.pieces[0].lignes[0].montant = 1800;
    c.pieces[0].lignes[0].prixUnitaire = 9;
    c.pieces[0].ville = "Lévis";
    c.pieces[0].region = "G6V";
    c.pieces[0].issue = "GAGNEE";
    c.pieces[0].lignes[0].nature = "MAIN_OEUVRE";
    c.pieces[0].lignes.push({ description: "Mobilisation", quantite: 1, unite: "forfait", prixUnitaire: 0, montant: 0, nature: "FRAIS", categorie: null, groupe: null, heures: null, taux: null });
    expect(await corrigerDocument(H, UID, c)).toEqual({ nbAlertes: 0 });
    const d = await document(H, id);
    expect(d.nbAlertes).toBe(0);
    const p = d.pieces[0];
    expect(p).toMatchObject({ source: "MANUEL", ville: "Lévis", region: "G6V", issue: "GAGNEE", corrigeParId: UID, alertes: null });
    expect(p.origine).toMatchObject({ ville: null, issue: "INCONNUE", sousTotal: 1800 });
    expect(p.lignes.map((l) => [l.description, Number(l.montant), l.nature, l.unite])).toEqual([["Dalle de béton", 1800, "MAIN_OEUVRE", "pi2"], ["Mobilisation", 0, "FRAIS", "forfait"]]);
    expect(p.lignes[0].origine).toMatchObject({ montant: 1700 });
    // Ancienne version du formulaire (document changé entre-temps) : refusée.
    await expect(corrigerDocument(H, UID, c)).rejects.toThrow(/modifié entre-temps/);
  });

  it("document décidé : plus de correction tant qu'il n'est pas rouvert (« à revoir »)", async () => {
    const { ids: [id] } = await lotAvec(H, [["S-a-rouvrir.csv", BON(1)]]);
    await deciderDocument(H, UID, id, "VALIDE");
    await expect(corrigerDocument(H, UID, await correctionDe(H, id))).rejects.toThrow(/à revoir/);
    await deciderDocument(H, UID, id, "A_REVOIR", "Vérifier la bordure");
    const d = await document(H, id);
    expect(d).toMatchObject({ statut: "A_REVISER", aRevoir: true, noteRevision: "Vérifier la bordure" });
    expect(d.pieces[0]).toMatchObject({ statut: "A_REVISER", valideParId: null, valideLe: null });
    await expect(corrigerDocument(H, UID, await correctionDe(H, id))).resolves.toEqual({ nbAlertes: 0 });
  });
});

describe("H3 — décisions et données validées (entrée de H4)", () => {
  it("VALIDE avec qui et quand ; rejeté et à réviser ne comptent pas", async () => {
    const { lot, ids: [v, r, a] } = await lotAvec(H, [["S-v.csv", BON(2)], ["S-r.csv", BON(3)], ["S-a.csv", BON(4)]]);
    await deciderDocument(H, UID, v, "VALIDE");
    await deciderDocument(H, UID, r, "REJETE");
    const dv = await document(H, v);
    expect(dv).toMatchObject({ statut: "VALIDE", revuParId: UID });
    expect(dv.pieces[0]).toMatchObject({ statut: "VALIDE", valideParId: UID });
    expect(dv.pieces[0].valideLe).toBeInstanceOf(Date);
    const { pieces } = await donneesValidees(H);
    const docs = new Set(pieces.map((p) => p.documentId));
    expect(docs.has(v)).toBe(true);
    expect(docs.has(r)).toBe(false);
    expect(docs.has(a)).toBe(false);
    expect((await prismaPourOrg(prisma, H).importHistorique.findUniqueOrThrow({ where: { id: lot.id } })).statut).toBe("A_REVISER");
    await deciderDocument(H, UID, a, "VALIDE");
    // Plus rien à décider dans le lot : terminé.
    expect((await prismaPourOrg(prisma, H).importHistorique.findUniqueOrThrow({ where: { id: lot.id } })).statut).toBe("TERMINE");
  });

  it("validation en lot : seulement les documents sans alerte ni version douteuse", async () => {
    const { lot, ids: [bon, faux, v1, v2] } = await lotAvec(H, [["S-lot-bon.csv", BON(5)], ["S-lot-faux.csv", csv(["Muret,30,pi lin.,45,1300", "Sous-total,,,,1350"])], ["S-v1.csv", BON(6)], ["S-v2.csv", BON(7)]]);
    // v1 et v2 : même numéro de soumission → versions possibles, à trancher à la main.
    const d = prismaPourOrg(prisma, H);
    await d.pieceHistorique.updateMany({ where: { organizationId: H, documentId: { in: [v1, v2] } }, data: { numero: "S-2024-090", typeDocument: "SOUMISSION" } });
    expect((await documentsSansAlerte(H, { type: null, lot: lot.id })).sort()).toEqual([bon].sort());
    expect(await validerSansAlerte(H, UID, { type: null, lot: lot.id })).toBe(1);
    expect((await document(H, bon)).statut).toBe("VALIDE");
    expect((await document(H, faux)).statut).toBe("A_REVISER");
    // v1 = ancienne version de v2 : v2 redevient validable en lot ; v1 ne comptera jamais.
    await marquerVersion(H, v1, v2);
    await expect(marquerVersion(H, v2, v1)).rejects.toThrow(/déjà marqué/);
    expect(await documentsSansAlerte(H, { type: null, lot: lot.id })).toEqual([v2]);
    await deciderDocument(H, UID, v1, "VALIDE");
    await validerSansAlerte(H, UID, { type: null, lot: lot.id });
    const ids = new Set((await donneesValidees(H)).pieces.map((p) => p.documentId));
    expect(ids.has(v2)).toBe(true);
    expect(ids.has(v1)).toBe(false);
    const c = await compteursRevision(H, lot.id);
    expect(c).toMatchObject({ aReviser: 1, valides: 3, avecAlertes: 1 });
  });
});

describe("H3 — lecture seule (fonction retirée)", () => {
  it("plus de correction ni de décision ; lecture, export et suppression permis", async () => {
    const { ids: [id, autre] } = await lotAvec(H, [["S-lecture.csv", BON(8)], ["S-lecture-2.csv", BON(9)]]);
    await deciderDocument(H, UID, autre, "VALIDE");
    await entitlement(H, "import_historique", false);
    try {
      await avecOrganisation(H, async () => {
        expect(await deciderDocumentAction(id, "VALIDE")).toMatchObject({ ok: false, error: expect.stringMatching(/non incluse/i) });
        expect(await corrigerDocumentAction(await correctionDe(H, id))).toMatchObject({ ok: false });
        expect((await document(H, id)).statut).toBe("A_REVISER");
        const exp = await exportRoute(new Request("http://local/api/historique/export?quoi=lignes"));
        expect(exp.status).toBe(200);
        expect(await exp.text()).toContain("Pavé uni posé 9");
        expect((await originalRoute(new Request(`http://local/api/historique/documents/${id}/original`), { params: { id } })).status).toBe(200);
        // Suppression (Loi 25) : permise même en lecture seule.
        expect(await supprimerDocumentAction(id)).toEqual({ ok: true });
      });
      expect(await aDesDonneesHistorique(H)).toBe(true);
    } finally {
      await entitlement(H, "import_historique", true);
    }
  });
});

describe("H3 — suppression", () => {
  it("un document : original stocké et extraction effacés, références nettoyées", async () => {
    const { ids: [a, b] } = await lotAvec(H, [["S-sup-a.csv", BON(10)], ["S-sup-b.csv", BON(11)]]);
    await marquerVersion(H, b, a);
    const cle = (await document(H, a)).cleStockage!;
    expect(await stockage(H).exists(cle)).toBe(true);
    await supprimerDocument(H, a);
    expect(await stockage(H).exists(cle)).toBe(false);
    const d = prismaPourOrg(prisma, H);
    expect(await d.documentHistorique.count({ where: { id: a } })).toBe(0);
    expect(await d.pieceHistorique.count({ where: { documentId: a } })).toBe(0);
    expect(await d.ligneHistorique.count({ where: { description: "Pavé uni posé 10" } })).toBe(0);
    expect((await document(H, b)).versionDeId).toBeNull();
  });
});

describe("H3 — isolation entre entreprises", () => {
  it("B ne voit, ne décide, ne corrige, n'exporte et ne supprime rien de H, même avec ses identifiants", async () => {
    const { ids: [id] } = await lotAvec(H, [["S-prive-h.csv", csv(["Escalier privé de H,1,forfait,3200,3200", "Sous-total,,,,3200"])]]);
    await deciderDocument(H, UID, id, "VALIDE");
    const c = await correctionDe(H, id);
    await expect(deciderDocument(B, UID, id, "REJETE")).rejects.toBeInstanceOf(RevisionRefusee);
    await expect(corrigerDocument(B, UID, c)).rejects.toBeInstanceOf(RevisionRefusee);
    await expect(supprimerDocument(B, id)).rejects.toBeInstanceOf(RevisionRefusee);
    await expect(marquerVersion(B, id, null)).rejects.toBeInstanceOf(RevisionRefusee);
    expect((await donneesValidees(B)).pieces).toHaveLength(0);
    expect(await compteursRevision(B)).toMatchObject({ aReviser: 0, valides: 0 });
    await avecOrganisation(B, async () => {
      expect(await deciderDocumentAction(id, "REJETE")).toMatchObject({ ok: false, error: "Document introuvable." });
      expect(await supprimerDocumentAction(id)).toMatchObject({ ok: false, error: "Document introuvable." });
      expect((await originalRoute(new Request(`http://local/api/historique/documents/${id}/original`), { params: { id } })).status).toBe(404);
      const exp = await (await exportRoute(new Request("http://local/api/historique/export?quoi=lignes"))).text();
      expect(exp).not.toContain("Escalier privé de H");
    });
    // B supprime TOUT son historique : rien de H ne bouge.
    await lotAvec(B, [["S-b.csv", BON(12)]]);
    await supprimerToutHistorique(B);
    expect(await document(H, id)).toMatchObject({ statut: "VALIDE" });
    expect(await stockage(H).exists((await document(H, id)).cleStockage!)).toBe(true);
  });
});

describe("H3 — supprimer TOUT l'historique", () => {
  it("lots, documents, extractions et fichiers stockés effacés ; propositions acceptées gardées (provenance « historique supprimée »)", async () => {
    await lotAvec(H, [["S-tout.csv", BON(13)]]);
    const d = prismaPourOrg(prisma, H);
    const cles = (await d.documentHistorique.findMany({ where: { organizationId: H, cleStockage: { not: null } }, select: { cleStockage: true } })).map((x) => x.cleStockage!);
    expect(cles.length).toBeGreaterThan(0);
    const prop = await d.propositionEstimateur.create({ data: { organizationId: H, version: 1, mode: "CONSTRUIRE" } });
    await d.propositionHistorique.create({ data: { organizationId: H, propositionEstimateurId: prop.id, cibleType: "PricingPolicy", valeurProposee: { tauxHoraireVendu: 80 }, origine: "SOUMISSION", statut: "ACCEPTEE" } });
    await d.propositionHistorique.create({ data: { organizationId: H, propositionEstimateurId: prop.id, cibleType: "PricingPolicy", valeurProposee: { minimum: 500 }, origine: "SOUMISSION" } });
    await d.provenanceHistorique.create({ data: { organizationId: H, cibleType: "PricingPolicy", cibleId: "x", sources: [] } });
    const r = await supprimerToutHistorique(H);
    expect(r.lots).toBeGreaterThan(0);
    for (const cle of cles) expect(await stockage(H).exists(cle)).toBe(false);
    expect(await d.importHistorique.count({ where: { organizationId: H } })).toBe(0);
    expect(await d.documentHistorique.count({ where: { organizationId: H } })).toBe(0);
    expect(await d.pieceHistorique.count({ where: { organizationId: H } })).toBe(0);
    expect(await d.ligneHistorique.count({ where: { organizationId: H } })).toBe(0);
    expect(await d.propositionHistorique.count({ where: { organizationId: H } })).toBe(1);
    expect(await d.provenanceHistorique.findFirst({ where: { organizationId: H } })).toMatchObject({ sourceSupprimee: true });
    expect(await aDesDonneesHistorique(H)).toBe(false);
    expect((await stockage(H).list(`${H}/historique/`)).length).toBe(0);
  });
});
