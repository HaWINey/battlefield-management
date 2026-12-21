/**
 * Scanner de factures — prix des matériaux depuis les lignes d'une facture (lib/scan/prix-materiaux.ts) sur une VRAIE
 * base (jetable : scripts/tests-integration.sh). Propositions (code produit, ligne déjà vue, nom), prix actuel et écart,
 * écriture VendorPrice FACTURE rang 1, ligne reconnue la fois suivante, aucune réécriture d'un prix identique.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { enregistrerPrix, proposerPrix } from "./prix-materiaux";
import type { LigneRecu } from "./types";

const ORG = "org_principale";
const db = prismaPourOrg(prisma, ORG);
const SUF = Math.random().toString(36).slice(2, 8).toUpperCase();
const m: Record<string, string> = {};
let vendorId = "";
let autreVendorId = "";
const produits: string[] = [];

const ligne = (description: string, prixUnitaire: number, quantite = 1): LigneRecu => ({ description, quantite, prixUnitaire, montant: quantite * prixUnitaire, categorie: "Matériaux & Fournitures" });

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement.");
  vendorId = (await db.vendor.create({ data: { organizationId: ORG, nom: `Quincaillerie PM ${SUF}` } })).id;
  autreVendorId = (await db.vendor.create({ data: { organizationId: ORG, nom: `Autre PM ${SUF}` } })).id;
  for (const [cle, nom, unite] of [["PEINTURE", `Peinture PM ${SUF}`, "L"], ["GYPSE", `Gypse PM ${SUF}`, "feuille"], ["PIERRE", `Pierre PM ${SUF}`, "tonne"]] as const) {
    m[cle] = (await db.material.create({ data: { organizationId: ORG, code: `PM_${cle}_${SUF}`, nom, categorie: "AUTRE", unite, uniteAchat: unite } })).id;
  }
  // Peinture : produit du fournisseur relié (gallon de 3,78 L), prix actuel 10 $/L chez lui (liste) et 8 $/L ailleurs.
  const p = await prisma.productListing.create({ data: { vendorId, sku: `PM${SUF}77`, nomProduit: `Latex PM ${SUF} 3,78 L`, prix: 45, source: "WEB_PUBLIC" } });
  produits.push(p.id);
  await db.materialProductLink.create({ data: { organizationId: ORG, materialId: m.PEINTURE, productListingId: p.id, facteurConversion: 3.78 } });
  await db.vendorPrice.create({ data: { organizationId: ORG, materialId: m.PEINTURE, vendorId, prixUnitaire: 10, valideDu: new Date("2026-06-01"), source: "LISTE_FOURNISSEUR", rangSource: 2 } });
  await db.vendorPrice.create({ data: { organizationId: ORG, materialId: m.PEINTURE, vendorId: autreVendorId, prixUnitaire: 8, valideDu: new Date("2026-06-01"), source: "FACTURE", rangSource: 1 } });
  // Gypse : prix actuel 10 $ chez le fournisseur (facture plus ancienne).
  await db.vendorPrice.create({ data: { organizationId: ORG, materialId: m.GYPSE, vendorId, prixUnitaire: 10, valideDu: new Date("2026-05-01"), source: "FACTURE", rangSource: 1 } });
});

afterAll(async () => {
  await db.vendorPrice.deleteMany({ where: { materialId: { in: Object.values(m) } } });
  await db.materialProductLink.deleteMany({ where: { materialId: { in: Object.values(m) } } });
  await prisma.productListing.deleteMany({ where: { id: { in: produits } } });
  await db.material.deleteMany({ where: { id: { in: Object.values(m) } } });
  await db.vendor.deleteMany({ where: { id: { in: [vendorId, autreVendorId] } } });
});

describe("proposerPrix", () => {
  it("code produit = sûre, prix par unité du matériau, prix actuel chez ce fournisseur et écart", async () => {
    const r = await proposerPrix(db, { vendorId, date: "2026-12-10", lignes: [ligne(`PM${SUF}77 LATEX BLANC`, 41.58, 2)] });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ materialId: m.PEINTURE, confiance: "sure", prixUnitaire: 11, prixActuel: 10, ecartPct: 10, dejaEnregistre: false });
  });
  it("nom identique au matériau = probable ; lignes sans quantité ou sans prix ignorées ; rien de deviné", async () => {
    const r = await proposerPrix(db, {
      vendorId,
      date: "2026-12-10",
      lignes: [
        ligne(`pierre pm ${SUF}`, 30),
        { description: `Gypse PM ${SUF}`, quantite: null, prixUnitaire: null, montant: 20, categorie: null },
        ligne("Article inconnu", 5),
      ],
    });
    expect(r.map((x) => [x.materialId, x.confiance, x.prixActuel])).toEqual([[m.PIERRE, "probable", null]]);
  });
  it("autre fournisseur sans lien : la ligne au code produit n'est pas reconnue", async () => {
    expect(await proposerPrix(db, { vendorId: autreVendorId, date: "2026-12-10", lignes: [ligne(`PM${SUF}77 LATEX`, 40)] })).toEqual([]);
  });
});

describe("enregistrerPrix", () => {
  it("écrit un VendorPrice FACTURE rang 1 daté de la facture, sans réécrire un prix identique", async () => {
    const l = ligne(`Panneau gypse PM ${SUF} 1/2`, 14);
    const choix = [{ materialId: m.GYPSE, prixUnitaire: 14, ligne: l }];
    const r1 = await db.$transaction((tx) => enregistrerPrix(tx, { organizationId: ORG, vendorId, date: "2026-12-10", choix, refPiece: "F-987" }));
    expect(r1).toEqual({ ecrits: 1, sautes: 0 });
    const r2 = await db.$transaction((tx) => enregistrerPrix(tx, { organizationId: ORG, vendorId, date: "2026-12-10", choix, refPiece: "F-987" }));
    expect(r2).toEqual({ ecrits: 0, sautes: 1 });

    const prix = await db.vendorPrice.findMany({ where: { materialId: m.GYPSE, vendorId }, orderBy: { valideDu: "asc" } });
    expect(prix).toHaveLength(2);
    const n = prix[1];
    expect(n).toMatchObject({ source: "FACTURE", rangSource: 1, valideAu: null });
    expect(Number(n.prixUnitaire)).toBe(14);
    expect(n.valideDu.toISOString().slice(0, 10)).toBe("2026-12-10");
    expect(n.note).toContain("F-987");
    // L'ancien prix reste dans l'historique (règle des autres chemins d'écriture).
    expect(prix[0].valideAu).toBeNull();

    // La même ligne, sur une prochaine facture : reconnue (sûre) ; le prix du jour est marqué déjà enregistré.
    const r = await proposerPrix(db, { vendorId, date: "2026-12-10", lignes: [ligne(`gypse panneau 1/2 PM ${SUF}`, 14)] });
    expect(r[0]).toMatchObject({ materialId: m.GYPSE, confiance: "sure", prixActuel: 14, ecartPct: 0, dejaEnregistre: true });
  });
  it("refuse un prix nul et un matériau d'ailleurs", async () => {
    await expect(db.$transaction((tx) => enregistrerPrix(tx, { organizationId: ORG, vendorId, date: "2026-12-10", choix: [{ materialId: m.GYPSE, prixUnitaire: 0 }], refPiece: null }))).rejects.toThrow(/Prix/);
    await expect(db.$transaction((tx) => enregistrerPrix(tx, { organizationId: ORG, vendorId, date: "2026-12-10", choix: [{ materialId: "inexistant", prixUnitaire: 3 }], refPiece: null }))).rejects.toThrow(/Matériau/);
  });
});
