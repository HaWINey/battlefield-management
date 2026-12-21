import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Étape 7, lot 2 — isolation du catalogue d'estimation, des fournisseurs et des prix entre deux organisations
 * (base jetable). Exemple (org_principale) et une organisation de test ont chacune un catalogue avec les MÊMES codes
 * (permis : uniques composites avec l'organisation) et des valeurs différentes : le chargement du moteur,
 * les outils MCP du catalogue et la page publique de demande de prix appelés pour B ne voient rien de A.
 */
const orgActive = vi.hoisted(() => ({ id: "org_principale" }));
vi.mock("@/lib/organisation/contexte", async (orig) => ({ ...(await orig<typeof import("@/lib/organisation/contexte")>()), getOrgId: async () => orgActive.id }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: async () => undefined , texterAdminSeulement: async () => undefined, lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false,}));

import { prisma } from "@/lib/prisma";
import { prismaPourOrg, ContexteOrganisationManquant } from "@/lib/organisation/contexte";
import { chargerCatalogue } from "./charger";
import { estimer } from "./engine";
import { OUTILS_CATALOGUE } from "@/lib/mcp/outils-catalogue";
import { enregistrerReponse, orgDeDemande, prismaDeDemande } from "@/lib/fournisseurs/demande-prix-serveur";
import { POLITIQUES } from "./seed-donnees";

const A = "org_principale";
const B = "org_test_estim";
const outil = (nom: string) => OUTILS_CATALOGUE.find((o) => o.name === nom)!.handler;
const ids: Record<string, { vendor: string; material: string; demande: string; politique: string }> = {};

async function catalogue(org: string, prix: number, nomFournisseur: string) {
  const db = prismaPourOrg(prisma, org);
  const vendor = await db.vendor.create({ data: { organizationId: org, nom: nomFournisseur, courriel: `${org}@test.local` } });
  await db.vendorDeliveryRule.create({ data: { organizationId: org, vendorId: vendor.id, fraisFixe: prix } });
  const material = await db.material.create({
    data: { organizationId: org, code: "GRAVIER", nom: `Gravier ${org}`, categorie: "AGREGATS", unite: "t", uniteAchat: "t", prix: { create: { organizationId: org, vendorId: vendor.id, prixUnitaire: prix, valideDu: new Date("2026-01-01"), source: "FACTURE", rangSource: 1 } } },
  });
  const pelle = await db.equipmentType.create({ data: { organizationId: org, code: "PELLE", nom: `Pelle ${org}`, locationJour: prix } });
  const tache = await db.workTask.create({ data: { organizationId: org, code: "EXCAV", nom: `Excavation ${org}`, categorie: "EXCAVATION", unite: "m³", tauxProduction: prix / 10, ordre: 1 } });
  await db.workTaskEquipment.create({ data: { organizationId: org, workTaskId: tache.id, equipmentTypeId: pelle.id } });
  await db.assembly.create({
    data: {
      organizationId: org, code: "ENTREE", nom: `Entrée ${org}`, typeSoumission: "EXTERIEUR", uniteMesure: "m²", parametres: [{ cle: "surface", type: "nombre", defaut: 10 }], etapesClient: [],
      lignes: { create: [
        { organizationId: org, type: "TACHE", ref: "EXCAV", quantiteFormule: "surface * 0.3", ordre: 1 },
        { organizationId: org, type: "MATERIAU", ref: "GRAVIER", quantiteFormule: "surface * 0.5", ordre: 2 },
      ] },
    },
  });
  await db.estimateFactor.create({ data: { organizationId: org, code: "ACCES", nom: `Accès ${org}`, choix: [{ valeur: "normal", multiplicateur: 1 }], categoriesTaches: ["EXCAVATION"] } });
  await db.estimateConstant.create({ data: { organizationId: org, cle: "DENSITE", valeur: prix } });
  const politique = await db.pricingPolicy.create({ data: { ...POLITIQUES.find((p) => p.typeSoumission === "EXTERIEUR")!, organizationId: org, valideDu: new Date("2026-01-01") } as never });
  await db.vehicle.create({ data: { organizationId: org, nom: `Camion ${org}` } });
  const demande = await db.supplierPriceRequest.create({
    data: { organizationId: org, vendorId: vendor.id, courriel: `${org}@test.local`, articles: [{ materialId: material.id, code: "GRAVIER", nom: material.nom, unite: "t", quantite: null }] },
  });
  ids[org] = { vendor: vendor.id, material: material.id, demande: demande.id, politique: politique.id };
}

beforeAll(async () => {
  await prisma.organization.create({ data: { id: B, nom: "Entreprise de test de l'estimateur" } });
  await catalogue(A, 10, "Fournisseur de Exemple");
  await catalogue(B, 99, "Fournisseur de B");
});

afterAll(() => prisma.$disconnect());

describe("R2 — isolation du catalogue d'estimation et des fournisseurs (lot 2)", () => {
  it("R2 — la garde refuse une requête du lot 2 sans organisation (vraie base)", async () => {
    await expect(prisma.material.findMany()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(prisma.vendor.count()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(prisma.pricingPolicy.findFirst()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    expect(await prismaPourOrg(prisma, B).vendor.count()).toBe(1);
    expect(await prismaPourOrg(prisma, B).vehicle.count()).toBe(1);
  });

  it("R1 — même code permis dans deux organisations, toujours unique dans une même organisation", async () => {
    const mats = await prismaPourOrg(prisma, A).material.findMany({ where: { code: "GRAVIER" } });
    expect(mats).toHaveLength(1);
    await expect(prismaPourOrg(prisma, B).material.create({ data: { organizationId: B, code: "GRAVIER", nom: "doublon", categorie: "AGREGATS", unite: "t", uniteAchat: "t" } })).rejects.toThrow(/Unique constraint/);
    await expect(prismaPourOrg(prisma, B).assembly.create({ data: { organizationId: B, code: "ENTREE", nom: "doublon", typeSoumission: "EXTERIEUR", uniteMesure: "m²", parametres: [], etapesClient: [] } })).rejects.toThrow(/Unique constraint/);
  });

  it("R2 — chargerCatalogue pour B : seulement le catalogue, les prix, la livraison et la politique de B", async () => {
    const cat = await chargerCatalogue("EXTERIEUR", new Date("2026-06-01"), B);
    expect(cat.politique.id).toBe(ids[B].politique);
    expect(cat.materiaux.GRAVIER.nom).toBe(`Gravier ${B}`);
    expect(cat.materiaux.GRAVIER.prix.map((p) => [p.vendorNom, p.prixUnitaire])).toEqual([["Fournisseur de B", 99]]);
    expect(Object.keys(cat.livraisons)).toEqual([ids[B].vendor]);
    expect(cat.taches.EXCAV.tauxProduction).toBeCloseTo(9.9);
    expect(cat.taches.EXCAV.equipements).toHaveLength(1);
    expect(cat.equipements.PELLE.locationJour).toBe(99);
    expect(cat.assemblages.ENTREE.nom).toBe(`Entrée ${B}`);
    expect(cat.facteurs.ACCES.nom).toBe(`Accès ${B}`);
    expect(cat.constantes).toEqual({ DENSITE: 99 });
    // Le moteur calcule avec le prix de B, jamais celui de A.
    const r = estimer(cat, { options: [{ numero: 1, titre: "B", inclusDansForfait: false, lignes: [{ assemblyCode: "ENTREE", mesures: { surface: 10 } }] }], facteurs: {}, maintenant: "2026-06-01T12:00:00Z" });
    expect(JSON.stringify(r)).not.toContain("Fournisseur de Exemple");
    // Et A garde le sien.
    const catA = await chargerCatalogue("EXTERIEUR", new Date("2026-06-01"), A);
    expect(catA.materiaux.GRAVIER.prix.map((p) => p.prixUnitaire)).toEqual([10]);
    expect(catA.politique.id).toBe(ids[A].politique);
  });

  it("R2 — outils MCP du catalogue (organisation active = B) : recherche, création, prix, tarif", async () => {
    orgActive.id = B;
    try {
      const mats = (await outil("materiaux_estimateur")({ recherche: "gravier" })) as { code: string; nom: string; prix: { origine: string }[] }[];
      expect(mats.map((m) => m.nom)).toEqual([`Gravier ${B}`]);
      expect(mats[0].prix.map((p) => p.origine)).toEqual(["Fournisseur de B"]);
      // Créer un matériau dont le code n'existe que chez A : permis chez B.
      await prismaPourOrg(prisma, A).material.create({ data: { organizationId: A, code: "SABLE", nom: "Sable de Exemple", categorie: "AGREGATS", unite: "t", uniteAchat: "t" } });
      expect(await outil("creer_materiau")({ code: "SABLE", nom: "Sable de B", categorie: "AGREGATS", unite: "t" })).toMatchObject({ ok: true, code: "SABLE" });
      expect(await outil("creer_materiau")({ code: "SABLE", nom: "encore", categorie: "AGREGATS", unite: "t" })).toMatchObject({ error: expect.stringContaining("existe déjà") });
      // Le fournisseur de A n'est jamais relié à un prix de B.
      const p = (await outil("enregistrer_prix_materiau")({ materiau_code: "SABLE", prix_unitaire: 5, source: "MANUEL", provenance: "test d'isolation", fournisseur: "Fournisseur de Exemple" })) as { relieAuFournisseur: boolean };
      expect(p.relieAuFournisseur).toBe(false);
      expect(await outil("enregistrer_tarif_equipement")({ code: "PELLE", location_jour: 120, provenance: "test" })).toMatchObject({ ok: true, cree: false });
    } finally {
      orgActive.id = A;
    }
    expect((await prismaPourOrg(prisma, A).equipmentType.findFirstOrThrow({ where: { code: "PELLE" } })).locationJour?.toNumber()).toBe(10);
    expect((await prismaPourOrg(prisma, B).equipmentType.findFirstOrThrow({ where: { code: "PELLE" } })).locationJour?.toNumber()).toBe(120);
    expect(await prismaPourOrg(prisma, A).vendorPrice.count({ where: { material: { code: "SABLE" } } })).toBe(0);
    expect((await prismaPourOrg(prisma, A).material.findMany({ where: { code: "SABLE" } })).map((m) => m.nom)).toEqual(["Sable de Exemple"]);
  });

  it("R2 — page publique de demande de prix : l'organisation vient de la demande (lien signé), pas de la session", async () => {
    expect(await orgDeDemande(ids[B].demande)).toBe(B);
    expect(await orgDeDemande("inconnue")).toBeNull();
    expect(await prismaDeDemande("inconnue")).toBeNull();
    // Session « Exemple » (orgActive = A) : la réponse à la demande de B s'écrit quand même chez B.
    const r = await enregistrerReponse(ids[B].demande, { prix: { [ids[B].material]: { prix: 77 } }, livraison: { fraisFixe: 15, fraisParTonne: null, capaciteTonnes: null, gratuitAuDela: null, delaiJours: null }, note: null, contact: null }, null);
    expect(r).toEqual({ ok: true, prix: 1 });
    const prixB = await prismaPourOrg(prisma, B).vendorPrice.findMany({ where: { materialId: ids[B].material, source: "LISTE_FOURNISSEUR" } });
    expect(prixB.map((p) => [p.organizationId, p.prixUnitaire.toNumber()])).toEqual([[B, 77]]);
    expect((await prismaPourOrg(prisma, B).vendorDeliveryRule.findFirstOrThrow({ where: { vendorId: ids[B].vendor } })).fraisFixe.toNumber()).toBe(15);
    expect((await prismaPourOrg(prisma, A).vendorDeliveryRule.findFirstOrThrow({ where: { vendorId: ids[A].vendor } })).fraisFixe.toNumber()).toBe(10);
    expect(await prismaPourOrg(prisma, A).vendorPrice.count({ where: { source: "LISTE_FOURNISSEUR" } })).toBe(0);
    // Une ligne de B n'est jamais lue par le client de A.
    expect(await prismaPourOrg(prisma, A).supplierPriceRequest.findUnique({ where: { id: ids[B].demande } })).toBeNull();
  });
});
