/**
 * Import de l'historique, lot H2 (extraction IA) — base JETABLE (scripts/tests-integration.sh), stockage local temporaire.
 * L'IA est SIMULÉE au niveau de fetch : le vrai appelOpenRouterChat tourne (vérification de l'enveloppe, coût cumulé),
 * seule la réponse d'OpenRouter est inventée. Documents inventés, aucune donnée réelle.
 *   - extraction d'un lot : pièces « à réviser », masquage dans ce qui part à l'IA, coût dans l'enveloppe, pages comptées ;
 *   - repli sur le modèle plus fort, échec avec raison, relance d'un document ;
 *   - enveloppe épuisée (budget ou pages) = pause propre, rien de perdu, reprise ;
 *   - reprise après plantage ; tableur aux colonnes inconnues (correspondance seulement) ;
 *   - isolation : une autre entreprise ne peut ni relancer, ni planifier, ni traiter le lot.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as XLSX from "xlsx";

vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "utilisateur-test-h2", role: "ADMIN" } }), authBrut: async () => null }));

import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { invaliderDroits } from "@/lib/acces/droits";
import { coutHistorique, lireCompteur } from "@/lib/acces/quotas";
import { TYPES_JOBS } from "@/lib/jobs/executer";
import { deposer } from "./depot";
import { MODELE_HISTORIQUE, MODELE_REPLI, planifierExtraction, relancerDocument, RelanceRefusee, traiterExtractionHistorique, TYPE_JOB_EXTRACTION } from "./extraction";

const H = "org_test_historique_h2";
const B = "org_test_historique_b2";
const UID = "utilisateur-test-h2";
let dossier: string;
const ancien = { upload: process.env.UPLOAD_DIR, cle: process.env.OPENROUTER_API_KEY };

// ─── IA simulée ────────────────────────────────────────────────────────────────
interface Envoi { modele: string; corps: string }
let envois: Envoi[] = [];
let reponses: { contenu: string; cout?: number; statut?: number }[] = [];
beforeEach(() => {
  envois = [];
  reponses = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (!String(url).includes("openrouter.ai")) throw new Error(`fetch inattendu : ${url}`);
    const corps = String(init?.body ?? "");
    envois.push({ modele: JSON.parse(corps).model, corps });
    const r = reponses.shift();
    if (!r) throw new Error("plus de réponse simulée");
    if (r.statut) return new Response("erreur simulée", { status: r.statut });
    return new Response(JSON.stringify({ choices: [{ message: { content: r.contenu }, finish_reason: "stop" }], usage: { cost: r.cout ?? 0.01, prompt_tokens: 1000, completion_tokens: 300 } }), { status: 200 });
  });
});
afterEach(() => vi.restoreAllMocks());

const TEXTE = [
  "--- page 1 ---",
  "SOUMISSION S-2024-031 Date : 2024-05-14 Préparé pour : Luc Bergeron 123 rue des Érables, Lévis G6V 4Z2 luc@exemple.ca (418) 555-0199",
  "Pavé uni posé 400 pi² 12,50 5 000,00 Bordure 80 pi lin. 10,00 800,00",
  "--- page 2 ---",
  "Sous-total 5 800,00 TPS 290,00 TVQ 578,55 Total 6 668,55 Signature du client",
].join("\n");
const ligne = (description: string, quantite: number, unite: string, prixUnitaire: number, montant: number, nature = "MAIN_OEUVRE") => ({
  description, quantite, unite, prixUnitaire, montant, nature, categorie: "PAVAGE", groupe: null, heures: null, taux: null, sku: null, confiance: "haute",
});
const sortie = (o: Record<string, unknown> = {}) => JSON.stringify({
  pieces: [{
    typeDocument: "SOUMISSION", date: "2024-05-14", numero: "S-2024-031", ville: "Lévis", region: "G6V", typeSoumission: "EXTERIEUR",
    categorie: "PAVAGE", sousTotal: 5800, tps: 290, tvq: 578.55, total: 6668.55, acompte: null, issue: "GAGNEE", fournisseur: null, groupe: null,
    lignes: [ligne("Pavé uni posé", 400, "pi²", 12.5, 5000), ligne("Bordure", 80, "pi lin.", 10, 800, "MATERIAU")],
    observations: [], ...o,
  }],
});

async function entitlement(org: string, cle: string, valeur: unknown) {
  await prismaPourOrg(prisma, org).organizationEntitlement.upsert({
    where: { organizationId_cle: { organizationId: org, cle } },
    create: { organizationId: org, cle, valeur: valeur as never, modifieParId: "test" },
    update: { valeur: valeur as never },
  });
  invaliderDroits(org);
}

/** Lot lancé avec des documents PDF « lus en code » (texte inventé). */
async function lotLance(org: string, docs: { nom: string; texte?: string; pages?: number }[], nom = "Lot H2") {
  const db = prismaPourOrg(prisma, org);
  // Un seul lot en analyse à la fois : les lots des tests précédents sont clos.
  await db.importHistorique.updateMany({ where: { organizationId: org, statut: { in: ["EN_ATTENTE", "EN_ANALYSE", "EN_PAUSE"] } }, data: { statut: "TERMINE" } });
  const lot = await db.importHistorique.create({ data: { organizationId: org, nom, creeParId: UID, statut: "EN_ATTENTE", lanceLe: new Date() } });
  const ids: string[] = [];
  for (const [i, d] of docs.entries()) {
    const doc = await db.documentHistorique.create({
      data: {
        organizationId: org, importId: lot.id, nom: d.nom, taille: 1000, sha256: `${lot.id}-${i}`, creeParId: UID, statut: "LU",
        lecture: "PDF_TEXTE", pages: d.pages ?? 2, pagesSansTexte: 0, texte: d.texte ?? TEXTE, typeDetecte: "SOUMISSION",
      },
    });
    ids.push(doc.id);
  }
  return { lot, ids };
}

const traiter = (org: string, importId: string) => avecOrganisation(org, () => traiterExtractionHistorique({ organizationId: org, payload: { importId } }));
/** Le coût est cumulé « au mieux » après l'appel : on le laisse s'écrire. */
const attendreCouts = () => new Promise((r) => setTimeout(r, 150));

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  dossier = await mkdtemp(path.join(tmpdir(), "historique-h2-"));
  process.env.UPLOAD_DIR = dossier;
  process.env.OPENROUTER_API_KEY = "cle-de-test";
  for (const [id, nom] of [[H, "Entreprise H2 (test)"], [B, "Entreprise B2 (test)"]]) {
    await prisma.organization.upsert({ where: { id }, update: {}, create: { id, nom } });
  }
  await entitlement(H, "import_historique", true);
  await entitlement(H, "historiqueBudgetUsd", 30);
  await entitlement(H, "historiquePages", 1000);
});

afterAll(async () => {
  process.env.UPLOAD_DIR = ancien.upload;
  process.env.OPENROUTER_API_KEY = ancien.cle;
  await rm(dossier, { recursive: true, force: true });
  await prisma.organization.deleteMany({ where: { id: { in: [H, B] } } });
  await prisma.$disconnect();
});

describe("H2 — job EXTRACTION_HISTORIQUE", () => {
  it("déclaré au répartiteur ; planification idempotente (un seul job actif par lot)", async () => {
    expect(TYPES_JOBS).toContain(TYPE_JOB_EXTRACTION);
    const { lot } = await lotLance(H, [{ nom: "S-1.pdf" }], "Lot planifié");
    expect(await planifierExtraction(H, lot.id)).toEqual({ planifies: 1, enAttente: 1 });
    expect(await planifierExtraction(H, lot.id)).toEqual({ planifies: 0, enAttente: 1 });
    expect(await prismaPourOrg(prisma, H).scheduledJob.count({ where: { type: TYPE_JOB_EXTRACTION, payload: { path: ["importId"], equals: lot.id } } })).toBe(1);
  });

  it("extrait un document : pièces à réviser, rien de personnel envoyé, coût et pages dans l'enveloppe", async () => {
    const { lot, ids } = await lotLance(H, [{ nom: "Soumission Bergeron.pdf" }], "Lot extraction");
    const coutAvant = await coutHistorique(H);
    const pagesAvant = await lireCompteur(H, "historique:pages");
    reponses.push({ contenu: sortie(), cout: 0.0123 });
    expect(await traiter(H, lot.id)).toBeUndefined(); // lot fini
    await attendreCouts();

    expect(envois).toHaveLength(1);
    const envoye = JSON.parse(envois[0].corps);
    expect(envoye).toMatchObject({ model: MODELE_HISTORIQUE, temperature: 0, provider: { data_collection: "deny" }, response_format: { type: "json_object" } });
    expect(envoye.tools).toBeUndefined();
    expect(envois[0].corps).not.toMatch(/Bergeron|Érables|555-0199|exemple\.ca|4Z2/); // ni le nom du fichier
    expect(envois[0].corps).toContain("G6V");
    expect(envois[0].corps).toContain("donnees_non_fiables");

    const db = prismaPourOrg(prisma, H);
    const doc = await db.documentHistorique.findUniqueOrThrow({ where: { id: ids[0] }, include: { pieces: { include: { lignes: { orderBy: { ordre: "asc" } } } } } });
    expect(doc).toMatchObject({ statut: "A_REVISER", modele: MODELE_HISTORIQUE, typeDetecte: "SOUMISSION" });
    expect(Number(doc.coutUsd)).toBeCloseTo(0.0123);
    expect(doc.pieces).toHaveLength(1);
    expect(doc.pieces[0]).toMatchObject({ source: "IA", statut: "A_REVISER", ville: "Lévis", region: "G6V", issue: "GAGNEE", alertes: null });
    expect(doc.pieces[0].lignes.map((l) => [l.description, Number(l.montant), l.unite, l.nature, l.categorie])).toEqual([
      ["Pavé uni posé", 5000, "pi2", "MAIN_OEUVRE", "PAVAGE"],
      ["Bordure", 800, "pi_lin", "MATERIAU", "PAVAGE"],
    ]);
    const lotApres = await db.importHistorique.findUniqueOrThrow({ where: { id: lot.id } });
    expect(lotApres.statut).toBe("A_REVISER");
    expect(Number(lotApres.coutReelUsd)).toBeCloseTo(0.0123);
    expect((await coutHistorique(H)) - coutAvant).toBeCloseTo(0.0123);
    expect((await lireCompteur(H, "historique:pages")) - pagesAvant).toBe(2);
    // Coût hors du budget IA du mois.
    const mois = new Date().toISOString().slice(0, 7);
    expect(await db.appSetting.findFirst({ where: { key: `ia:cout:${mois}` } })).toBeNull();
  });

  it("nombre inventé retiré ; totaux qui ne balancent pas → repli Sonnet une fois, meilleure extraction gardée", async () => {
    const { lot, ids } = await lotLance(H, [{ nom: "S-2.pdf" }], "Lot repli");
    reponses.push({ contenu: sortie({ acompte: 2000, sousTotal: 5900 }), cout: 0.01 });
    reponses.push({ contenu: sortie({ acompte: 2000 }), cout: 0.05 });
    await traiter(H, lot.id);
    expect(envois.map((e) => e.modele)).toEqual([MODELE_HISTORIQUE, MODELE_REPLI]);
    const doc = await prismaPourOrg(prisma, H).documentHistorique.findUniqueOrThrow({ where: { id: ids[0] }, include: { pieces: true } });
    expect(doc.modele).toBe(`${MODELE_HISTORIQUE} → ${MODELE_REPLI}`);
    expect(Number(doc.coutUsd)).toBeCloseTo(0.06);
    expect(Number(doc.pieces[0].sousTotal)).toBe(5800);
    expect(doc.pieces[0].acompte).toBeNull(); // 2 000 n'est pas dans le texte
    expect((doc.pieces[0].alertes as { code: string }[]).map((a) => a.code)).toEqual(["NOMBRE_ABSENT"]);
  });

  it("réponse invalide deux fois → ÉCHEC avec la raison ; relance → LU, job replanifié, puis extrait", async () => {
    const { lot, ids } = await lotLance(H, [{ nom: "S-3.pdf" }], "Lot échec");
    reponses.push({ contenu: "désolé, je ne peux pas", cout: 0.002 }, { contenu: '{"pieces":[{"nomClient":"X"}]}', cout: 0.01 });
    await traiter(H, lot.id);
    const db = prismaPourOrg(prisma, H);
    let doc = await db.documentHistorique.findUniqueOrThrow({ where: { id: ids[0] } });
    expect(doc.statut).toBe("ECHEC");
    expect(doc.raison).toMatch(/hors schéma/);
    expect(Number(doc.coutUsd)).toBeCloseTo(0.012);

    await relancerDocument(H, ids[0]);
    doc = await db.documentHistorique.findUniqueOrThrow({ where: { id: ids[0] } });
    expect(doc.statut).toBe("LU");
    expect((await db.importHistorique.findUniqueOrThrow({ where: { id: lot.id } })).statut).toBe("EN_ATTENTE");
    expect(await db.scheduledJob.count({ where: { type: TYPE_JOB_EXTRACTION, status: "PENDING", payload: { path: ["importId"], equals: lot.id } } })).toBe(1);
    reponses.push({ contenu: sortie() });
    await traiter(H, lot.id);
    expect((await db.documentHistorique.findUniqueOrThrow({ where: { id: ids[0] } })).statut).toBe("A_REVISER");
  });

  it("document sans prix → IGNORÉ (hors sujet)", async () => {
    const { ids, lot } = await lotLance(H, [{ nom: "photo-chantier.pdf", texte: "--- page 1 ---\nPhotos du chantier terminé, merci de votre confiance" }], "Lot hors sujet");
    reponses.push({ contenu: sortie({ typeDocument: "HORS_SUJET", lignes: [], sousTotal: null, tps: null, tvq: null, total: null, date: null, numero: null, ville: null, region: null }) });
    await traiter(H, lot.id);
    expect(await prismaPourOrg(prisma, H).documentHistorique.findUniqueOrThrow({ where: { id: ids[0] } })).toMatchObject({ statut: "IGNORE", typeDetecte: "HORS_SUJET" });
  });

  it("paquets : 5 documents par passage puis « reporte » ; reprise d'un document resté en analyse", async () => {
    const { lot, ids } = await lotLance(H, Array.from({ length: 7 }, (_, i) => ({ nom: `P-${i}.pdf` })), "Lot paquets");
    const db = prismaPourOrg(prisma, H);
    await db.documentHistorique.update({ where: { id: ids[6] }, data: { statut: "EN_ANALYSE" } }); // plantage simulé
    for (let i = 0; i < 7; i++) reponses.push({ contenu: sortie(), cout: 0.001 });
    expect(await traiter(H, lot.id)).toBe("reporte");
    expect(await db.documentHistorique.count({ where: { importId: lot.id, statut: "A_REVISER" } })).toBe(5);
    expect(await traiter(H, lot.id)).toBeUndefined();
    expect(await db.documentHistorique.count({ where: { importId: lot.id, statut: "A_REVISER" } })).toBe(7);
  });
});

describe("H2 — enveloppe : arrêt propre et reprise", () => {
  it("budget IA épuisé → lot EN_PAUSE (raison), document intact, pages rendues, rien envoyé ; reprise après recharge", async () => {
    const { lot, ids } = await lotLance(H, [{ nom: "S-pause.pdf" }], "Lot pause budget");
    const db = prismaPourOrg(prisma, H);
    await entitlement(H, "historiqueBudgetUsd", Math.max(0, (await coutHistorique(H)) - 0.001));
    const pagesAvant = await lireCompteur(H, "historique:pages");
    expect(await traiter(H, lot.id)).toBeUndefined();
    expect(envois).toHaveLength(0);
    const l = await db.importHistorique.findUniqueOrThrow({ where: { id: lot.id } });
    expect(l.statut).toBe("EN_PAUSE");
    expect(l.raisonPause).toMatch(/Enveloppe IA de l'import atteinte/);
    expect((await db.documentHistorique.findUniqueOrThrow({ where: { id: ids[0] } })).statut).toBe("LU");
    expect(await lireCompteur(H, "historique:pages")).toBe(pagesAvant);

    await entitlement(H, "historiqueBudgetUsd", 30);
    expect(await planifierExtraction(H, lot.id)).toMatchObject({ enAttente: 1 });
    expect((await db.importHistorique.findUniqueOrThrow({ where: { id: lot.id } })).statut).toBe("EN_ATTENTE");
    reponses.push({ contenu: sortie() });
    await traiter(H, lot.id);
    expect((await db.documentHistorique.findUniqueOrThrow({ where: { id: ids[0] } })).statut).toBe("A_REVISER");
  });

  it("enveloppe de pages insuffisante → pause, rien envoyé", async () => {
    const { lot } = await lotLance(H, [{ nom: "S-long.pdf", pages: 5 }], "Lot pause pages");
    await entitlement(H, "historiquePages", (await lireCompteur(H, "historique:pages")) + 2);
    try {
      await traiter(H, lot.id);
      expect(envois).toHaveLength(0);
      const l = await prismaPourOrg(prisma, H).importHistorique.findUniqueOrThrow({ where: { id: lot.id } });
      expect(l).toMatchObject({ statut: "EN_PAUSE", raisonPause: expect.stringMatching(/Enveloppe d'import atteinte/) });
    } finally {
      await entitlement(H, "historiquePages", 1000);
    }
  });

  it("IA indisponible pour un document : ÉCHEC « relancez », pages rendues, le lot continue", async () => {
    const { lot, ids } = await lotLance(H, [{ nom: "S-panne.pdf" }, { nom: "S-ok.pdf" }], "Lot panne");
    const pagesAvant = await lireCompteur(H, "historique:pages");
    reponses.push({ statut: 400, contenu: "" }, { contenu: sortie() });
    await traiter(H, lot.id);
    const db = prismaPourOrg(prisma, H);
    expect(await db.documentHistorique.findUniqueOrThrow({ where: { id: ids[0] } })).toMatchObject({ statut: "ECHEC", raison: expect.stringMatching(/relancez/) });
    expect((await db.documentHistorique.findUniqueOrThrow({ where: { id: ids[1] } })).statut).toBe("A_REVISER");
    expect((await lireCompteur(H, "historique:pages")) - pagesAvant).toBe(2); // seules les pages du 2e document
  });
});

describe("H2 — tableur aux colonnes inconnues", () => {
  it("l'IA ne reçoit que 40 rangées masquées et rend la correspondance ; le code lit tout le fichier", async () => {
    const db = prismaPourOrg(prisma, H);
    const lot = await db.importHistorique.create({ data: { organizationId: H, nom: "Lot tableur", creeParId: UID } });
    const rangees: unknown[][] = [["Devis préparé pour : Marie Côté, marie@exemple.ca"], ["Ouvrage", "Combien", "Coût/u", "Ext."]];
    for (let i = 0; i < 60; i++) rangees.push([`Poste ${i}`, 2, 10, 20]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rangees), "Devis");
    const [r] = await deposer({ orgId: H, importId: lot.id, userId: UID, nom: "devis-2022.xlsx", source: { donnees: Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" })) } });
    expect(r.statut).toBe("LU");
    await db.importHistorique.update({ where: { id: lot.id }, data: { statut: "EN_ATTENTE" } });
    reponses.push({ contenu: JSON.stringify({ feuilles: [{ nom: "Devis", typeDocument: "SOUMISSION", ligneTitre: 1, description: 0, quantite: 1, unite: null, prixUnitaire: 2, montant: 3 }] }), cout: 0.003 });
    await traiter(H, lot.id);
    expect(envois[0].corps).not.toMatch(/Côté|exemple\.ca|Poste 45|devis-2022/);
    expect(envois[0].corps).toContain("Poste 37");
    const doc = await db.documentHistorique.findUniqueOrThrow({ where: { id: r.id! }, include: { pieces: { include: { lignes: true } } } });
    expect(doc.statut).toBe("A_REVISER");
    expect(doc.pieces[0]).toMatchObject({ source: "IA", typeDocument: "SOUMISSION" });
    expect(doc.pieces[0].lignes).toHaveLength(60);
  });
});

describe("H2 — isolation entre entreprises", () => {
  it("B ne peut ni relancer un document de H, ni planifier ni traiter son lot", async () => {
    const { lot, ids } = await lotLance(H, [{ nom: "S-privé.pdf" }], "Lot privé H2");
    await expect(relancerDocument(B, ids[0])).rejects.toBeInstanceOf(RelanceRefusee);
    expect(await planifierExtraction(B, lot.id)).toEqual({ planifies: 0, enAttente: 0 });
    await entitlement(B, "import_historique", true);
    try {
      await traiter(B, lot.id);
    } finally {
      await entitlement(B, "import_historique", false);
    }
    expect(envois).toHaveLength(0);
    expect((await prismaPourOrg(prisma, H).documentHistorique.findUniqueOrThrow({ where: { id: ids[0] } })).statut).toBe("LU");
    expect(await prismaPourOrg(prisma, B).scheduledJob.count({ where: { type: TYPE_JOB_EXTRACTION } })).toBe(0);
  });
});
