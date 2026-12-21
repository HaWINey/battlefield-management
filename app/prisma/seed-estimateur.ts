/**
 * Installe le catalogue de départ de l'estimateur V2 (T12.1) — lib/estimate/seed-donnees.ts.
 *   scripts/crm-script.sh app/prisma/seed-estimateur.ts          → ESSAI (compte ce qui serait créé)
 *   … --go                                                     → écrit
 * CRÉE seulement ce qui manque (par code) : une valeur modifiée à la main (taux calibré, prix, formule) n'est
 * jamais écrasée. Prix de grille = VendorPrice sans fournisseur, source MANUEL (rang 5), « à confirmer ».
 * Pavé Sélect : chaque dalle/pavé de sa liste 2026 (vendu au pi²) devient un matériau PAVE relié à son produit.
 */
import { prisma } from "../src/lib/prisma";
import { prismaOrg } from "../src/lib/organisation/db";
import { ASSEMBLAGES, CONSTANTES, EQUIPEMENTS, FACTEURS, MATERIAUX, POLITIQUES, TACHES } from "../src/lib/estimate/seed-donnees";

const GO = process.argv.includes("--go");
const aujourdhui = new Date(new Date().toISOString().slice(0, 10));
const bilan: Record<string, number> = {};
const compte = (k: string) => { bilan[k] = (bilan[k] ?? 0) + 1; };

async function main() {
  // Catalogue de l'organisation active (Exemple) ; codes uniques PAR organisation (étape 7, lot 2).
  const { db, orgId } = await prismaOrg();
  for (const c of CONSTANTES) if (!(await db.estimateConstant.findUnique({ where: { organizationId_cle: { organizationId: orgId, cle: c.cle } } }))) { compte("constantes"); if (GO) await db.estimateConstant.create({ data: { ...c, organizationId: orgId } }); }
  for (const f of FACTEURS) if (!(await db.estimateFactor.findUnique({ where: { organizationId_code: { organizationId: orgId, code: f.code } } }))) { compte("facteurs"); if (GO) await db.estimateFactor.create({ data: { ...f, organizationId: orgId } }); }
  for (const p of POLITIQUES) {
    if (await db.pricingPolicy.findFirst({ where: { typeSoumission: p.typeSoumission } })) continue;
    compte("politiques");
    if (GO) await db.pricingPolicy.create({ data: { ...p, valideDu: aujourdhui, organizationId: orgId } });
  }
  for (const e of EQUIPEMENTS) {
    if (await db.equipmentType.findUnique({ where: { organizationId_code: { organizationId: orgId, code: e.code } } })) continue;
    compte("equipements");
    if (GO) await db.equipmentType.create({ data: { organizationId: orgId, code: e.code, nom: e.nom, locationJour: e.jour, locationSemaine: e.semaine, locationMois: e.mois, petitOutil: !!e.petitOutil } });
  }
  for (const t of TACHES) {
    if (await db.workTask.findUnique({ where: { organizationId_code: { organizationId: orgId, code: t.code } } })) continue;
    compte("taches");
    if (!GO) continue;
    const w = await db.workTask.create({
      data: { organizationId: orgId, code: t.code, nom: t.nom, categorie: t.categorie, unite: t.unite, tauxProduction: t.taux, equipeOptimale: t.equipeOpt ?? 2, heuresMinimum: t.min ?? 0, prerequisCodes: t.prerequis ?? [], ordre: t.ordre, tempsSechageH: t.sechage ?? null, meteoSensible: !!t.meteo, ...(t.source ? { tauxSource: t.source } : {}) },
    });
    for (const [code, pct] of t.equip ?? []) {
      const e = await db.equipmentType.findUnique({ where: { organizationId_code: { organizationId: orgId, code } } });
      if (e) await db.workTaskEquipment.create({ data: { organizationId: orgId, workTaskId: w.id, equipmentTypeId: e.id, pourcentageDuree: pct } });
    }
  }
  for (const m of MATERIAUX) {
    const existe = await db.material.findUnique({ where: { organizationId_code: { organizationId: orgId, code: m.code } }, include: { prix: { take: 1 } } });
    if (existe) continue;
    compte("materiaux");
    if (GO) {
      await db.material.create({
        data: {
          organizationId: orgId, code: m.code, nom: m.nom, categorie: m.categorie, unite: m.unite, uniteAchat: m.uniteAchat ?? m.unite, incrementAchat: m.increment ?? 1, poidsKgParUnite: m.poids ?? null,
          ...(m.prix !== undefined ? { prix: { create: { organizationId: orgId, prixUnitaire: m.prix, valideDu: aujourdhui, source: "MANUEL", rangSource: 5, note: "Grille Exemple (médianes des classeurs / brouillons) — à confirmer" } } } : {}),
        },
      });
    }
  }
  for (const a of ASSEMBLAGES) {
    if (await db.assembly.findFirst({ where: { code: a.code } })) continue;
    compte("assemblages");
    if (GO) {
      await db.assembly.create({
        data: {
          organizationId: orgId, code: a.code, nom: a.nom, typeSoumission: a.typeSoumission, uniteMesure: a.uniteMesure, parametres: a.parametres as never, description: a.description, etapesClient: a.etapesClient,
          lignes: { create: a.lignes.map((l) => ({ organizationId: orgId, type: l.type, ref: l.ref, quantiteFormule: l.quantiteFormule, perteFormule: l.perteFormule ?? null, condition: l.condition ?? null, libelle: l.libelle ?? null, montantUnitaire: l.montantUnitaire ?? null, ordre: l.ordre })) },
        },
      });
    }
  }
  // Pavé Sélect : dalles et pavés vendus au pi² → matériaux PAVE reliés à leur produit (prix de la liste 2026, rang 2).
  const ps = await db.vendor.findFirst({ where: { nom: { startsWith: "Pavé Sélect inc" } } });
  if (ps) {
    const dejaRelies = (await db.materialProductLink.findMany({ select: { productListingId: true } })).map((l) => l.productListingId);
    const produits = await prisma.productListing.findMany({ where: { vendorId: ps.id, uniteVente: "pi²", id: { notIn: dejaRelies }, actif: true } });
    for (const p of produits) {
      compte("materiaux Pavé Sélect");
      if (!GO) continue;
      const code = `PS-${p.sku}`;
      const m = (await db.material.findUnique({ where: { organizationId_code: { organizationId: orgId, code } } })) ?? (await db.material.create({ data: { organizationId: orgId, code, nom: `${p.nomProduit} (Pavé Sélect)`, categorie: "PAVE", unite: "pi²", uniteAchat: "pi²", incrementAchat: 1, poidsKgParUnite: 12 } }));
      await db.materialProductLink.create({ data: { organizationId: orgId, materialId: m.id, productListingId: p.id, facteurConversion: 1 } });
    }
  }
  console.log(`${GO ? "Créé" : "ESSAI — serait créé"} :`, JSON.stringify(bilan));
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
