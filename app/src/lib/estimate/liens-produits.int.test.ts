import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Module 13 R11 — liens produit du catalogue commun ↔ matériau PAR ORGANISATION (MaterialProductLink), base jetable.
 * 1) Exemple : jeu de données avec les liens d'AVANT (ProductListing.materialId + facteurConversion), copie par l'INSERT de
 *    la migration 20261117020000, puis comparaison avec le chargement d'AVANT (reproduit ici à l'identique) : mêmes prix
 *    par matériau et estimation recalculée IDENTIQUE.
 * 2) Isolation : une 2e organisation relie le MÊME produit à SON matériau (autre facteur) ; chacune voit son lien, son
 *    prix, et délier chez l'une ne touche pas l'autre.
 */
const orgActive = vi.hoisted(() => ({ id: "org_principale" }));
vi.mock("@/lib/organisation/contexte", async (orig) => ({ ...(await orig<typeof import("@/lib/organisation/contexte")>()), getOrgId: async () => orgActive.id }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: async () => undefined , texterAdminSeulement: async () => undefined, lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false,}));

import { ERREUR_CATALOGUE_COMMUN } from "@/lib/catalogue/visibilite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg, ContexteOrganisationManquant } from "@/lib/organisation/contexte";
import { chargerCatalogue, RANG_SOURCE, VENDOR_ESTIME_IA } from "./charger";
import { estimer } from "./engine";
import { OUTILS_CATALOGUE } from "@/lib/mcp/outils-catalogue";
import { POLITIQUES } from "./seed-donnees";
import type { Catalogue, EntreeEstimation, PrixMateriau } from "./types";

const A = "org_principale";
const B = "org_test_liens";
const dbA = prismaPourOrg(prisma, A);
const dbB = prismaPourOrg(prisma, B);
const outil = (nom: string) => OUTILS_CATALOGUE.find((o) => o.name === nom)!.handler;
const MAINTENANT = new Date("2026-06-01T12:00:00Z");
const p: Record<string, string> = {};
const m: Record<string, string> = {};

/** Chargement des prix des matériaux tel qu'il était AVANT (charger.ts sur main, ProductListing.materialId) — référence. */
async function materiauxAvant(org: string): Promise<Catalogue["materiaux"]> {
  const num = (d: unknown) => Number(d);
  const numN = (d: unknown) => (d === null || d === undefined ? null : Number(d));
  const jour = (d: Date) => d.toISOString().slice(0, 10);
  const mats = await prismaPourOrg(prisma, org).material.findMany({
    where: { actif: true },
    include: {
      prix: { where: { OR: [{ valideAu: null }, { valideAu: { gte: MAINTENANT } }] }, orderBy: [{ valideDu: "desc" }, { createdAt: "desc" }], include: { vendor: { select: { nom: true, actif: true } } } },
      produits: { where: { actif: true, prix: { not: null } }, include: { vendor: { select: { nom: true, actif: true } } } },
    },
  });
  const r: Catalogue["materiaux"] = {};
  for (const x of mats) {
    const prix: PrixMateriau[] = [
      ...x.prix.filter((q) => !q.vendor || q.vendor.actif).map((q) => ({
        vendorId: q.source === "ESTIME_IA" ? VENDOR_ESTIME_IA : q.vendorId ?? "GRILLE",
        vendorNom: q.source === "ESTIME_IA" ? "Prix estimé par l'IA" : q.vendor?.nom ?? "Grille de l'entreprise (à confirmer)",
        prixUnitaire: num(q.prixUnitaire), date: jour(q.valideDu), rangSource: q.rangSource, source: q.source,
      })),
      ...x.produits.filter((q) => q.vendor.actif).map((q) => ({
        vendorId: q.vendorId, vendorNom: q.vendor.nom, prixUnitaire: Math.round((num(q.prix) / (num(q.facteurConversion) || 1)) * 10000) / 10000,
        date: jour(q.recupereLe), rangSource: RANG_SOURCE[q.source] ?? 5, source: q.source,
      })),
    ];
    r[x.code] = { id: x.code, nom: x.nom, categorie: x.categorie, unite: x.unite, uniteAchat: x.uniteAchat, incrementAchat: num(x.incrementAchat), poidsKgParUnite: numN(x.poidsKgParUnite), prix };
  }
  return r;
}

const ENTREE: EntreeEstimation = {
  options: [{ numero: 1, titre: "Mur", inclusDansForfait: false, lignes: [{ assemblyCode: "LP_MUR", mesures: { surface: 400 } }] }],
  facteurs: {},
  maintenant: MAINTENANT.toISOString(),
} as EntreeEstimation;

let ancien: Catalogue["materiaux"];
/** Matériaux du jeu de données (LP_*) : la base est partagée avec d'autres fichiers de tests (autres matériaux, liens créés directement). */
const lp = (x: Catalogue["materiaux"]) => Object.fromEntries(Object.entries(x).filter(([code]) => code.startsWith("LP_")));

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement.");
  await prisma.organization.create({ data: { id: B, nom: "Entreprise de test des liens produits" } });
  // Exemple : fournisseurs du catalogue commun (importés par Exemple), matériaux, un prix de facture, une recette.
  const quinc = await dbA.vendor.create({ data: { organizationId: A, nom: "Quincaillerie LP" } });
  const ferme = await dbA.vendor.create({ data: { organizationId: A, nom: "Fournisseur LP fermé", actif: false } });
  for (const [code, unite] of [["LP_PEINTURE", "L"], ["LP_GYPSE", "feuille"], ["LP_VIS", "boîte"], ["LP_SCELLANT", "L"]] as const) {
    m[code] = (await dbA.material.create({ data: { organizationId: A, code, nom: `${code} de Exemple`, categorie: "AUTRE", unite, uniteAchat: unite } })).id;
  }
  await dbA.vendorPrice.create({ data: { organizationId: A, materialId: m.LP_GYPSE, vendorId: quinc.id, prixUnitaire: 15, valideDu: new Date("2026-01-01"), source: "FACTURE", rangSource: 1 } });
  const produit = (sku: string, prix: number, vendorId: string, source: string, x: Record<string, unknown> = {}) =>
    prisma.productListing.create({ data: { vendorId, sku, nomProduit: `Produit ${sku}`, prix, source, recupereLe: new Date("2026-05-01"), ...x } });
  p.peinture = (await produit("LP-1", 37.8, quinc.id, "WEB_PUBLIC")).id;
  p.gypse = (await produit("LP-2", 12, quinc.id, "IMPORT_COMPTE_PRO", { enSpecial: true, prixRegulier: 14 })).id;
  p.vis = (await produit("LP-3", 9.99, quinc.id, "WEB_PUBLIC")).id;
  p.ferme = (await produit("LP-4", 5, ferme.id, "WEB_PUBLIC")).id;
  p.inactif = (await produit("LP-5", 1, quinc.id, "WEB_PUBLIC", { actif: false })).id;
  p.libre = (await produit("LP-6", 20, quinc.id, "WEB_PUBLIC")).id;
  // Liens d'AVANT la migration (colonne du catalogue commun).
  const lier = (id: string, materialId: string, f: number | null) => prisma.productListing.update({ where: { id }, data: { materialId, facteurConversion: f } });
  await lier(p.peinture, m.LP_PEINTURE, 3.78);
  await lier(p.gypse, m.LP_GYPSE, 1);
  await lier(p.vis, m.LP_VIS, null);
  await lier(p.ferme, m.LP_SCELLANT, 2);
  await lier(p.inactif, m.LP_SCELLANT, 1);
  await dbA.assembly.create({
    data: {
      organizationId: A, code: "LP_MUR", nom: "Mur (liens produits)", typeSoumission: "RENOVATION_INTERIEURE", uniteMesure: "pi²", parametres: [{ cle: "surface", type: "nombre" }], etapesClient: [],
      lignes: { create: [
        { organizationId: A, type: "MATERIAU", ref: "LP_PEINTURE", quantiteFormule: "surface / 35", ordre: 1 },
        { organizationId: A, type: "MATERIAU", ref: "LP_GYPSE", quantiteFormule: "surface / 32", ordre: 2 },
        { organizationId: A, type: "MATERIAU", ref: "LP_VIS", quantiteFormule: "2", ordre: 3 },
        { organizationId: A, type: "MATERIAU", ref: "LP_SCELLANT", quantiteFormule: "1", ordre: 4 },
      ] },
    },
  });
  if (!(await dbA.pricingPolicy.findFirst({ where: { typeSoumission: "RENOVATION_INTERIEURE", actif: true } }))) {
    await dbA.pricingPolicy.create({ data: { ...POLITIQUES.find((x) => x.typeSoumission === "RENOVATION_INTERIEURE")!, organizationId: A, valideDu: new Date("2026-01-01") } as never });
  }
  ancien = lp(await materiauxAvant(A));
  // La migration : rejoue son INSERT … SELECT (la base jetable était vide quand elle a tourné).
  const sql = readFileSync(path.join(process.cwd(), "prisma/migrations/20261117020000_liens_produits_par_org/migration.sql"), "utf8");
  await prismaPlateforme.$executeRawUnsafe(sql.slice(sql.indexOf('INSERT INTO "MaterialProductLink"'), sql.indexOf("ON CONFLICT DO NOTHING;") + "ON CONFLICT DO NOTHING;".length));
});

afterAll(() => prisma.$disconnect());

describe("Migration : liens copiés, Exemple identique", () => {
  it("chaque lien d'avant est copié dans l'organisation du matériau, même facteur ; la colonne d'avant est intacte", async () => {
    const liens = await dbA.materialProductLink.findMany({ where: { materialId: { in: Object.values(m) } }, orderBy: { productListingId: "asc" } });
    const avant = await prisma.productListing.findMany({ where: { materialId: { in: Object.values(m) } }, orderBy: { id: "asc" } });
    expect(avant).toHaveLength(5);
    expect(liens.map((l) => [l.id, l.organizationId, l.productListingId, l.materialId, l.facteurConversion?.toString() ?? null])).toEqual(
      avant.map((x) => [`mpl_${x.id}`, A, x.id, x.materialId, x.facteurConversion?.toString() ?? null]),
    );
  });

  it("chargerCatalogue : prix des matériaux de Exemple IDENTIQUES au chargement d'avant ; estimation recalculée identique", async () => {
    const nouveau = await chargerCatalogue("RENOVATION_INTERIEURE", MAINTENANT, A);
    expect(lp(nouveau.materiaux)).toEqual(ancien);
    expect(Object.keys(ancien).sort()).toEqual(["LP_GYPSE", "LP_PEINTURE", "LP_SCELLANT", "LP_VIS"]);
    // Valeurs attendues du jeu de données (produit ÷ facteur ; fournisseur fermé et produit inactif exclus).
    expect(nouveau.materiaux.LP_PEINTURE.prix.map((x) => [x.vendorNom, x.prixUnitaire, x.rangSource])).toEqual([["Quincaillerie LP", 10, 4]]);
    expect(nouveau.materiaux.LP_GYPSE.prix.map((x) => [x.prixUnitaire, x.source])).toEqual([[15, "FACTURE"], [12, "IMPORT_COMPTE_PRO"]]);
    expect(nouveau.materiaux.LP_VIS.prix.map((x) => x.prixUnitaire)).toEqual([9.99]);
    expect(nouveau.materiaux.LP_SCELLANT.prix).toEqual([]);
    const r1 = estimer({ ...nouveau, materiaux: { ...nouveau.materiaux, ...ancien } }, ENTREE);
    const r2 = estimer(nouveau, ENTREE);
    expect(r2).toEqual(r1);
    expect(r2.options[0].materiaux.find((x) => x.materialId === "LP_PEINTURE")!.prixUnitaire).toBe(10);
    expect(r2.options[0].prix.avantTaxes).toBeGreaterThan(0);
  });

  it("MCP (Exemple) : materiaux_estimateur et chercher_produits montrent les produits reliés comme avant", async () => {
    const mats = (await outil("materiaux_estimateur")({ recherche: "LP_PEINTURE" })) as { code: string; prix: { origine: string; prixUnitaire: number }[]; nbProduitsRelies: number }[];
    expect(mats).toEqual([expect.objectContaining({ code: "LP_PEINTURE", nbProduitsRelies: 1, prix: [expect.objectContaining({ origine: "Quincaillerie LP — Produit LP-1 (SKU LP-1)", prixUnitaire: 10 })] })]);
    const r = (await outil("chercher_produits")({ recherche: "Produit", fournisseur: "quincaillerie lp" })) as { produits: { id: string; fournisseur: string; materiauRelie: { code: string; facteurConversion: number | null } | null }[] };
    const peinture = r.produits.find((x) => x.id === p.peinture)!;
    expect(peinture).toEqual(expect.objectContaining({ fournisseur: "Quincaillerie LP", materiauRelie: expect.objectContaining({ code: "LP_PEINTURE", facteurConversion: 3.78 }) }));
    expect(r.produits.find((x) => x.id === p.libre)!.materiauRelie).toBeNull();
    expect(r.produits.some((x) => x.id === p.ferme)).toBe(false); // filtre fournisseur
  });
});

describe("Liens par organisation : isolation", () => {
  it("la garde refuse une requête sur les liens sans organisation ; unique (organisation, produit)", async () => {
    await expect(prisma.materialProductLink.findMany()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(dbA.materialProductLink.create({ data: { organizationId: A, materialId: m.LP_VIS, productListingId: p.peinture } })).rejects.toThrow(/Unique constraint/);
  });

  it("B (autre entreprise) : catalogue commun refusé (bâti par Exemple) ; aucun lien créé ; Exemple intacte", async () => {
    await dbB.material.create({ data: { organizationId: B, code: "LP_PEINTURE", nom: "Peinture de B", categorie: "AUTRE", unite: "L", uniteAchat: "L" } });
    await dbB.pricingPolicy.create({ data: { ...POLITIQUES.find((x) => x.typeSoumission === "RENOVATION_INTERIEURE")!, organizationId: B, valideDu: new Date("2026-01-01") } as never });
    orgActive.id = B;
    try {
      expect(await outil("chercher_produits")({ recherche: "Produit LP-1" })).toEqual({ error: ERREUR_CATALOGUE_COMMUN });
      expect(await outil("lier_produit_materiau")({ produit_id: p.peinture, materiau_code: "LP_PEINTURE", facteur: 2 })).toEqual({ error: ERREUR_CATALOGUE_COMMUN });
      expect(await outil("lier_produit_materiau")({ produit_id: p.peinture, materiau_code: "" })).toEqual({ error: ERREUR_CATALOGUE_COMMUN });
    } finally {
      orgActive.id = A;
    }
    expect(await dbB.materialProductLink.count()).toBe(0);
    const catB = await chargerCatalogue("RENOVATION_INTERIEURE", MAINTENANT, B);
    expect(catB.materiaux.LP_PEINTURE.prix).toEqual([]);
    expect(JSON.stringify(catB)).not.toContain("Quincaillerie LP");
    expect(lp((await chargerCatalogue("RENOVATION_INTERIEURE", MAINTENANT, A)).materiaux)).toEqual(ancien);
    expect((await dbA.materialProductLink.findMany({ where: { productListingId: p.peinture } })).map((l) => [l.materialId, Number(l.facteurConversion)])).toEqual([[m.LP_PEINTURE, 3.78]]);
  });

  it("Exemple délie puis relie (MCP) : seul son lien change", async () => {
    expect(await outil("lier_produit_materiau")({ produit_id: p.libre, materiau_code: "LP_SCELLANT", facteur: 4 })).toMatchObject({ ok: true, prixParUniteMateriau: 5 });
    expect((await chargerCatalogue("RENOVATION_INTERIEURE", MAINTENANT, A)).materiaux.LP_SCELLANT.prix.map((x) => x.prixUnitaire)).toEqual([5]);
    expect(await outil("lier_produit_materiau")({ produit_id: p.libre, materiau_code: "" })).toMatchObject({ ok: true });
    expect(lp((await chargerCatalogue("RENOVATION_INTERIEURE", MAINTENANT, A)).materiaux)).toEqual(ancien);
  });
});
