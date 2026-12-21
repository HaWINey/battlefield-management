/**
 * Import de l'historique (lots H0-H1) — base JETABLE (scripts/tests-integration.sh), stockage local temporaire.
 * Organisations : H (fonction activée par surcharge), B (autre entreprise), Exemple (opératrice : désactivée jusqu'au pilote).
 *   - dépôt : tableur lu en code (aucun appel IA), doublon exact, fichier refusé, ZIP décompressé, rangement « <H>/historique/… » ;
 *   - isolation : B ne voit rien de H, ni par la base ni par les routes, même avec l'identifiant du lot de H ;
 *   - enveloppe IA séparée : le budget du mois ne bloque pas l'import, l'enveloppe de l'import le bloque.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as XLSX from "xlsx";

vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "utilisateur-test-historique", role: "ADMIN" } }), authBrut: async () => null }));

import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { hasFeature, invaliderDroits } from "@/lib/acces/droits";
import { coutHistorique, verifierAppelIa } from "@/lib/acces/quotas";
import { enregistrerCoutIa } from "@/lib/llm";
import { stockage } from "@/lib/storage";
import { EcrivainZip } from "@/lib/export/zip";
import { deposer, DepotRefuse, recalculerLot, supprimerLot } from "./depot";
import { POST as deposerRoute } from "@/app/api/historique/[id]/fichiers/route";

const H = "org_test_historique_h";
const B = "org_test_historique_b";
const OPERATRICE = "org_principale";
const UID = "utilisateur-test-historique";
let dossier: string;
const ancien = process.env.UPLOAD_DIR;

const csv = (lignes: string[]) => Buffer.from(["Description,Qté,Unité,Prix unitaire,Montant", ...lignes].join("\n"));
const SOUMISSION = csv(["Pavé uni posé,400,pi²,12.5,5000", "Bordure,80,pi lin.,10,800", "Sous-total,,,,5800"]);

async function entitlement(org: string, cle: string, valeur: unknown) {
  await prismaPourOrg(prisma, org).organizationEntitlement.upsert({
    where: { organizationId_cle: { organizationId: org, cle } },
    create: { organizationId: org, cle, valeur: valeur as never, modifieParId: "test" },
    update: { valeur: valeur as never },
  });
  invaliderDroits(org);
}

async function nouveauLot(org: string, nom = "Lot de test") {
  return prismaPourOrg(prisma, org).importHistorique.create({ data: { organizationId: org, nom, creeParId: UID } });
}

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  dossier = await mkdtemp(path.join(tmpdir(), "historique-"));
  process.env.UPLOAD_DIR = dossier;
  for (const [id, nom] of [[H, "Entreprise H (test)"], [B, "Entreprise B (test)"]]) {
    await prisma.organization.upsert({ where: { id }, update: {}, create: { id, nom } });
  }
  await entitlement(H, "import_historique", true);
});

afterAll(async () => {
  process.env.UPLOAD_DIR = ancien;
  await rm(dossier, { recursive: true, force: true });
  await prisma.organization.deleteMany({ where: { id: { in: [H, B] } } });
  await prisma.$disconnect();
});

describe("H0 — activation par organisation", () => {
  it("Exemple : désactivée par la migration (pilote à activer), rien ne change pour elle", async () => {
    invaliderDroits(OPERATRICE);
    expect(await hasFeature(OPERATRICE, "import_historique")).toBe(false);
    expect(await hasFeature(OPERATRICE, "estimateur_v2")).toBe(true);
  });
  it("B (BETA) : non incluse ; H : activée par surcharge", async () => {
    expect(await hasFeature(B, "import_historique")).toBe(false);
    expect(await hasFeature(H, "import_historique")).toBe(true);
  });
});

describe("H1 — dépôt et lecture sans IA", () => {
  it("tableur aux colonnes reconnues : lignes extraites en code, doublon exact, fichier refusé", async () => {
    const lot = await nouveauLot(H);
    const [r1] = await deposer({ orgId: H, importId: lot.id, userId: UID, nom: "S-2024-001.csv", chemin: "Soumissions/S-2024-001.csv", source: { donnees: SOUMISSION } });
    expect(r1.statut).toBe("A_REVISER");
    const doc = await prismaPourOrg(prisma, H).documentHistorique.findUniqueOrThrow({ where: { id: r1.id! }, include: { pieces: { include: { lignes: true } } } });
    expect(doc).toMatchObject({ lecture: "TABLEUR", typeDetecte: "SOUMISSION", chemin: "Soumissions/S-2024-001.csv" });
    expect(doc.cleStockage).toMatch(new RegExp(`^${H}/historique/${lot.id}/[0-9a-f-]+\\.csv$`));
    expect(await stockage(H).exists(doc.cleStockage!)).toBe(true);
    expect(doc.pieces).toHaveLength(1);
    expect(doc.pieces[0]).toMatchObject({ source: "CODE", statut: "A_REVISER" });
    expect(Number(doc.pieces[0].sousTotal)).toBe(5800);
    expect(doc.pieces[0].lignes.map((l) => [l.description, Number(l.montant)])).toEqual([["Pavé uni posé", 5000], ["Bordure", 800]]);

    // Même contenu sous un autre nom, dans un autre lot : doublon exact, rien n'est rangé.
    const lot2 = await nouveauLot(H, "Lot 2");
    const [r2] = await deposer({ orgId: H, importId: lot2.id, userId: UID, nom: "copie.csv", source: { donnees: SOUMISSION } });
    expect(r2).toMatchObject({ statut: "DOUBLON" });
    const dbl = await prismaPourOrg(prisma, H).documentHistorique.findUniqueOrThrow({ where: { id: r2.id! } });
    expect(dbl).toMatchObject({ doublonDeId: r1.id, cleStockage: null });

    const [r3] = await deposer({ orgId: H, importId: lot.id, userId: UID, nom: "outil.exe", source: { donnees: Buffer.from("MZ") } });
    expect(r3).toMatchObject({ statut: "REFUSE", raison: expect.stringContaining(".exe") });

    const devis = await recalculerLot(H, lot.id);
    expect(devis).toMatchObject({ fichiers: 2, refuses: 1, enCode: 1, aAnalyser: 0, pagesIa: 0, coutEstimeUsd: 0 });
    expect(await recalculerLot(H, lot2.id)).toMatchObject({ fichiers: 1, doublons: 1 });
  });

  it("ZIP : entrées déposées une à une, ZIP dans un ZIP refusé, tableur inconnu laissé à l'IA (LU)", async () => {
    const lot = await nouveauLot(H, "Lot ZIP");
    const d = await mkdtemp(path.join(tmpdir(), "historique-zip-"));
    try {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Client", "Ville"], ["X", "Québec"]]), "Notes");
      const z = await EcrivainZip.ouvrir(path.join(d, "lot.zip"));
      await z.ajouterTampon("2023/S-9.csv", csv(["Dalle de béton,200,pi²,9,1800"]));
      await z.ajouterTampon("2023/notes.xlsx", Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" })));
      await z.ajouterTampon("2023/archive.zip", Buffer.from("PK"));
      await z.fermer();
      const r = await deposer({ orgId: H, importId: lot.id, userId: UID, nom: "lot.zip", source: { cheminLocal: path.join(d, "lot.zip") } });
      expect(r.map((x) => [x.chemin, x.statut])).toEqual([
        ["lot/2023/S-9.csv", "A_REVISER"],
        ["lot/2023/notes.xlsx", "LU"],
        ["lot/2023/archive.zip", "REFUSE"],
      ]);
      expect(await recalculerLot(H, lot.id)).toMatchObject({ fichiers: 3, enCode: 1, aAnalyser: 1, refuses: 1, pagesIa: 1 });
    } finally {
      await rm(d, { recursive: true, force: true });
    }
  });

  it("lot lancé : plus aucun dépôt ; suppression : originaux et lignes effacés", async () => {
    const lot = await nouveauLot(H, "Lot à supprimer");
    const [r] = await deposer({ orgId: H, importId: lot.id, userId: UID, nom: "S-77.csv", source: { donnees: csv(["Gazon en plaques,500,pi²,1.2,600"]) } });
    const cle = (await prismaPourOrg(prisma, H).documentHistorique.findUniqueOrThrow({ where: { id: r.id! } })).cleStockage!;
    await prismaPourOrg(prisma, H).importHistorique.update({ where: { id: lot.id }, data: { statut: "EN_ATTENTE" } });
    await expect(deposer({ orgId: H, importId: lot.id, userId: UID, nom: "x.csv", source: { donnees: csv(["A,1,u,1,1"]) } })).rejects.toThrow(/déjà lancé/);
    await supprimerLot(H, lot.id);
    expect(await stockage(H).exists(cle)).toBe(false);
    expect(await prismaPourOrg(prisma, H).documentHistorique.count({ where: { importId: lot.id } })).toBe(0);
  });
});

describe("Isolation entre entreprises", () => {
  it("B ne voit ni lot ni document ni ligne de H, et ne peut pas déposer dans le lot de H", async () => {
    const lot = await nouveauLot(H, "Lot privé de H");
    await deposer({ orgId: H, importId: lot.id, userId: UID, nom: "S-55.csv", source: { donnees: csv(["Muret,30,pi lin.,45,1350"]) } });
    const vueB = prismaPourOrg(prisma, B);
    expect(await vueB.importHistorique.findUnique({ where: { id: lot.id } })).toBeNull();
    expect(await vueB.documentHistorique.count({ where: { importId: lot.id } })).toBe(0);
    expect(await vueB.ligneHistorique.count({ where: { description: "Muret" } })).toBe(0);
    await expect(deposer({ orgId: B, importId: lot.id, userId: UID, nom: "x.csv", source: { donnees: csv(["A,1,u,1,1"]) } })).rejects.toBeInstanceOf(DepotRefuse);

    // Route : B sans la fonction → 403 ; B avec la fonction → lot introuvable (404), rien n'est écrit chez H.
    const requete = () => {
      const fd = new FormData();
      fd.append("file", new Blob([csv(["Intrus,1,u,1,1"])]), "intrus.csv");
      return new Request(`http://local/api/historique/${lot.id}/fichiers`, { method: "POST", body: fd });
    };
    expect((await avecOrganisation(B, () => deposerRoute(requete(), { params: { id: lot.id } }))).status).toBe(403);
    await entitlement(B, "import_historique", true);
    try {
      expect((await avecOrganisation(B, () => deposerRoute(requete(), { params: { id: lot.id } }))).status).toBe(404);
    } finally {
      await entitlement(B, "import_historique", false);
    }
    expect(await prismaPourOrg(prisma, H).documentHistorique.count({ where: { nom: "intrus.csv" } })).toBe(0);
    // Route dans la bonne organisation : dépôt accepté.
    const ok = await avecOrganisation(H, () => deposerRoute(requete(), { params: { id: lot.id } }));
    expect(ok.status).toBe(200);
  });
});

describe("H0 — enveloppe IA séparée du budget du mois", () => {
  it("le budget du mois atteint ne bloque pas l'import ; l'enveloppe de l'import le bloque ; coût hors du total du mois", async () => {
    await entitlement(H, "iaBudgetMensuelUsd", 0);
    await entitlement(H, "historiqueBudgetUsd", 1);
    await avecOrganisation(H, async () => {
      await expect(verifierAppelIa("estimateur_v2")).rejects.toMatchObject({ code: "QUOTA_DEPASSE", limite: "iaBudgetMensuelUsd" });
      await expect(verifierAppelIa("import_historique")).resolves.toBeUndefined();
      await enregistrerCoutIa("historique-extraction", 1.25);
      await expect(verifierAppelIa("import_historique")).rejects.toMatchObject({ code: "QUOTA_DEPASSE", limite: "historiqueBudgetUsd" });
    });
    expect(await coutHistorique(H)).toBeCloseTo(1.25);
    const mois = new Date().toISOString().slice(0, 7);
    const cles = (await prismaPourOrg(prisma, H).appSetting.findMany({ where: { key: { startsWith: "ia:cout:" } }, select: { key: true } })).map((c) => c.key);
    expect(cles).toEqual([`ia:cout:${mois}:historique-extraction`]);
  });
});
