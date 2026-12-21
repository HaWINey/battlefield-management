/**
 * Module 13 R13 — catalogue d'estimation de DÉPART d'une nouvelle organisation (base jetable).
 * Décision de l'admin (2026-11-17) : AUCUNE donnée de Exemple chez une nouvelle entreprise. Exemple a un catalogue (matériaux,
 * dont un « Pavé Sélect », tâches, équipements, recettes, facteurs, constantes, fournisseur, prix) ; creerOrganisation
 * → la nouvelle organisation n'en reçoit RIEN, seulement une politique de prix générique par type de soumission,
 * aucune ligne de Exemple n'est modifiée (empreinte avant/après) et chargerCatalogue fonctionne quand même.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg } from "./contexte";
import { creerOrganisation } from "./creation";
import { POLITIQUE_GENERIQUE, copierCatalogueDepart } from "./catalogue-depart";
import { chargerCatalogue } from "@/lib/estimate/charger";
import { MARKUP, REPAS_JOUR, TAUX_HORAIRE } from "@/lib/soumission-pricing";

const A = "org_principale";
const dbA = prismaPourOrg(prisma, A);
let B = "";
let dbB: ReturnType<typeof prismaPourOrg>;
let empreinteAvant: Record<string, string> = {};
const marque = `DEP${Date.now()}`;
const crees = { materiaux: [] as string[], taches: [] as string[], equipements: [] as string[], assemblages: [] as string[], fournisseurs: [] as string[], facteurs: [] as string[], constantes: [] as string[], politiques: [] as string[] };

const TABLES = ["Material", "VendorPrice", "Vendor", "VendorDeliveryRule", "EquipmentType", "WorkTask", "WorkTaskEquipment", "TaskProductivityObservation", "Assembly", "AssemblyLine", "EstimateFactor", "EstimateConstant", "PricingPolicy", "MaterialProductLink", "SousTraitant", "PrixSousTraitant", "Referrer", "EntentePartenaire"] as const;

async function empreinte(org: string): Promise<Record<string, string>> {
  const r: Record<string, string> = {};
  for (const t of TABLES) {
    const [x] = await prismaPlateforme.$queryRawUnsafe<{ h: string | null; n: bigint }[]>(
      `SELECT md5(string_agg(t::text, '|' ORDER BY t.id)) AS h, count(*) AS n FROM "${t}" t WHERE t."organizationId" = $1`, org);
    r[t] = `${x.n}:${x.h}`;
  }
  return r;
}

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement.");
  const jour = new Date("2026-01-01");
  const f = await dbA.vendor.create({ data: { organizationId: A, nom: "Carrière de Exemple (départ)" } });
  crees.fournisseurs.push(f.id);
  const m = await dbA.material.create({
    data: { organizationId: A, code: `${marque}_PAVE`, nom: "Proma — Gris ciel (Pavé Sélect)", categorie: "PAVE", unite: "pi²", uniteAchat: "pi²",
      prix: { create: [{ organizationId: A, vendorId: f.id, prixUnitaire: 4.2, valideDu: jour, source: "FACTURE", rangSource: 1 }] } },
  });
  crees.materiaux.push(m.id);
  const e = await dbA.equipmentType.create({ data: { organizationId: A, code: `${marque}_SKID`, nom: "Mini-chargeuse de Exemple", locationJour: 300 } });
  crees.equipements.push(e.id);
  const t = await dbA.workTask.create({ data: { organizationId: A, code: `${marque}_POSE`, nom: "Pose de pavé (Exemple)", categorie: "PAVAGE", unite: "pi²", tauxProduction: 40, tauxSource: "CALIBRE", tauxEchantillons: 12, ordre: 1 } });
  crees.taches.push(t.id);
  const a = await dbA.assembly.create({
    data: { organizationId: A, code: `${marque}_ALLEE`, nom: "Allée de Exemple", typeSoumission: "EXTERIEUR", uniteMesure: "pi²", parametres: [], etapesClient: [],
      lignes: { create: [{ organizationId: A, type: "MATERIAU", ref: `${marque}_PAVE`, quantiteFormule: "surface", ordre: 1 }] } },
  });
  crees.assemblages.push(a.id);
  crees.facteurs.push((await dbA.estimateFactor.create({ data: { organizationId: A, code: `${marque}_ACCES`, nom: "Accès (Exemple)", choix: [], categoriesTaches: [] } })).id);
  crees.constantes.push((await dbA.estimateConstant.create({ data: { organizationId: A, cle: `${marque}_densite`, valeur: 1.6, unite: "t/m³" } })).id);
  if (!(await dbA.pricingPolicy.findFirst({ where: { typeSoumission: "EXTERIEUR", actif: true } }))) {
    crees.politiques.push((await dbA.pricingPolicy.create({ data: { organizationId: A, typeSoumission: "EXTERIEUR", ...POLITIQUE_GENERIQUE, fraisFixesParJour: [], tauxHoraireCout: 77, heuresParJour: 8, tailleEquipeMax: 3, fraisFixesAvecMarkup: true, valideDu: jour, actif: true } })).id);
  }
  if ((await prisma.accountTemplate.count()) === 0) {
    await prisma.accountTemplate.create({ data: { id: "acct_tpl_1000", numero: "1000", nom: "Encaisse", type: "ACTIF", soldeNormal: "DEBIT" } as never });
  }

  empreinteAvant = await empreinte(A);
  const u = await prisma.user.create({ data: { email: `proprio-cat-${Date.now()}@test.local`, name: "Propriétaire", passwordHash: "x", role: "ADMIN" } });
  B = (await creerOrganisation({ nom: `Catalogue test ${Date.now()}`, proprietaireId: u.id, par: { id: u.id } })).organizationId;
  dbB = prismaPourOrg(prisma, B);
}, 120_000);

afterAll(async () => {
  const ids = (l: string[]) => ({ id: { in: l } });
  await dbA.assembly.deleteMany({ where: ids(crees.assemblages) });
  await dbA.material.deleteMany({ where: ids(crees.materiaux) });
  await dbA.workTask.deleteMany({ where: ids(crees.taches) });
  await dbA.equipmentType.deleteMany({ where: ids(crees.equipements) });
  await dbA.vendor.deleteMany({ where: ids(crees.fournisseurs) });
  await dbA.estimateFactor.deleteMany({ where: ids(crees.facteurs) });
  await dbA.estimateConstant.deleteMany({ where: ids(crees.constantes) });
  await dbA.pricingPolicy.deleteMany({ where: ids(crees.politiques) });
  await prisma.$disconnect();
});

describe("R13 — catalogue de départ VIDE (aucune donnée de Exemple)", () => {
  it("rien du catalogue, des fournisseurs, sous-traitants ou partenaires de Exemple", async () => {
    const e = await empreinte(B);
    for (const t of TABLES) if (t !== "PricingPolicy") expect([t, e[t]]).toEqual([t, "0:null"]);
    expect(JSON.stringify(await dbB.pricingPolicy.findMany())).not.toContain("Exemple");
  });

  it("politique de prix générique (lib/soumission-pricing) pour chaque type de soumission", async () => {
    const pol = await dbB.pricingPolicy.findMany({ orderBy: { typeSoumission: "asc" } });
    expect(pol.map((x) => x.typeSoumission)).toEqual(["EXTERIEUR", "RENOVATION_INTERIEURE"]);
    for (const x of pol) {
      expect([Number(x.tauxHoraireCout), x.tauxHoraireVendu, Number(x.repasParPersonneJour), Number(x.markupMateriaux), Number(x.markupMainOeuvre), Number(x.markupEquipement), Number(x.markupSousTraitance)])
        .toEqual([TAUX_HORAIRE, null, REPAS_JOUR, MARKUP, MARKUP, MARKUP, MARKUP]);
      expect(x.fraisFixesParJour).toEqual([]);
      expect([x.mobilisationForfait, x.prixMinimumProjet, x.coutKmCamion, x.margeBruteMinPct, x.contingenceDefautPct, x.acomptePct].map(Number)).toEqual([0, 0, 0, 0, 0, 0]);
      expect(x.actif).toBe(true);
    }
  });

  it("aucune ligne de Exemple modifiée (empreinte avant/après)", async () => {
    expect(await empreinte(A)).toEqual(empreinteAvant);
    expect(empreinteAvant.Material.startsWith("0:")).toBe(false);
  });

  it("le catalogue (vide) se charge dans la nouvelle organisation", async () => {
    const cat = await chargerCatalogue("EXTERIEUR", new Date("2026-06-01"), B);
    expect(Object.keys(cat.materiaux)).toEqual([]);
    expect(JSON.stringify(cat)).not.toContain("Exemple");
  });

  it("refuse l'organisation opératrice", async () => {
    await expect(copierCatalogueDepart(prisma, A)).rejects.toThrow(/opératrice/);
  });
});
