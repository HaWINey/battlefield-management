/**
 * Charge le catalogue de l'estimateur V2 depuis la base (le moteur, lui, reste pur — engine.ts).
 * Clés du catalogue = CODES stables (tâches, matériaux, équipements, assemblages), pas les id.
 * Prix des matériaux (R49/R50) : VendorPrice datés + produits du catalogue commun reliés PAR ORGANISATION
 * (MaterialProductLink, prix normalisé = prix ÷ facteurConversion du lien) ; prix de sous-traitance = PrixSousTraitant VALIDÉ (préféré d'abord).
 */
import { TPS_RATE, TVQ_RATE } from "@/lib/taxes";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { libelleGrilleInterne } from "@/lib/organisation/voix";
import { fournisseursDuCatalogue } from "@/lib/catalogue/fournisseurs";
import type { Catalogue, PrixMateriau, TypeSoumission } from "./types";

const num = (d: unknown): number => Number(d);
const numN = (d: unknown): number | null => (d === null || d === undefined ? null : Number(d));
const jour = (d: Date) => d.toISOString().slice(0, 10);
export const RANG_SOURCE: Record<string, number> = { FACTURE: 1, LISTE_FOURNISSEUR: 2, SOUMISSION_FOURNISSEUR: 2, IMPORT_COMPTE_PRO: 3, WEB_PUBLIC: 4, MANUEL: 5, ESTIME_IA: 6 };
/** Prix ESTIMÉ par l'IA (recherche web, aucun produit trouvé) : son propre « fournisseur », jamais retenu s'il existe un vrai prix. */
export const VENDOR_ESTIME_IA = "ESTIME_IA";

/** orgId : organisation du catalogue (défaut : organisation active). */
export async function chargerCatalogue(typeSoumission: TypeSoumission, maintenant: Date = new Date(), orgId?: string): Promise<Catalogue> {
  const org = orgId ?? (await getOrgId());
  const db = prismaPourOrg(prisma, org);
  const grille = libelleGrilleInterne(org === ORG_OPERATEUR_ID);
  const [taches, equipements, materiaux, regles, prixSt, assemblages, facteurs, constantes, politique] = await Promise.all([
    db.workTask.findMany({ where: { actif: true }, include: { equipements: { include: { equipmentType: { select: { code: true } } } } } }),
    db.equipmentType.findMany({ where: { actif: true } }),
    db.material.findMany({
      where: { actif: true },
      include: {
        // Plus récent d'abord : à rang et date égaux, prixRetenu (tri stable) garde la dernière saisie (correction du jour).
        prix: { where: { OR: [{ valideAu: null }, { valideAu: { gte: maintenant } }] }, orderBy: [{ valideDu: "desc" }, { createdAt: "desc" }], include: { vendor: { select: { nom: true, actif: true } } } },
        liensProduits: {
          where: { productListing: { actif: true, prix: { not: null } } },
          include: { productListing: { select: { vendorId: true, prix: true, source: true, recupereLe: true } } },
        },
      },
    }),
    db.vendorDeliveryRule.findMany(),
    db.prixSousTraitant.findMany({ where: { statut: "VALIDE", cle: { not: null } }, include: { sousTraitant: { select: { nom: true, statut: true } } } }),
    db.assembly.findMany({ where: { actif: true }, include: { lignes: true }, orderBy: { version: "desc" } }),
    db.estimateFactor.findMany(),
    db.estimateConstant.findMany(),
    db.pricingPolicy.findFirst({ where: { typeSoumission, actif: true }, orderBy: { valideDu: "desc" } }),
  ]);
  // Fournisseurs des produits du catalogue commun (nom, actif) : lus par la plateforme (lib/catalogue/fournisseurs.ts).
  const fournisseurs = materiaux.some((m) => m.liensProduits.length) ? await fournisseursDuCatalogue() : new Map<string, { nom: string; actif: boolean }>();
  if (!politique) throw new Error(`Aucune politique de prix active pour ${typeSoumission} (lancer prisma/seed-estimateur.ts).`);

  const cat: Catalogue = {
    taches: {}, equipements: {}, materiaux: {}, livraisons: {}, sousTraitance: {}, assemblages: {}, facteurs: {}, constantes: {},
    politique: {
      id: politique.id, typeSoumission, tauxHoraireCout: num(politique.tauxHoraireCout), tauxHoraireVendu: numN(politique.tauxHoraireVendu),
      repasParPersonneJour: num(politique.repasParPersonneJour), fraisFixesParJour: politique.fraisFixesParJour as { nom: string; parJour: number }[],
      heuresParJour: num(politique.heuresParJour), tailleEquipeMax: politique.tailleEquipeMax, markupMateriaux: num(politique.markupMateriaux),
      markupEquipement: num(politique.markupEquipement), markupSousTraitance: num(politique.markupSousTraitance), markupMainOeuvre: num(politique.markupMainOeuvre),
      fraisFixesAvecMarkup: politique.fraisFixesAvecMarkup, margeBruteMinPct: num(politique.margeBruteMinPct), contingenceDefautPct: num(politique.contingenceDefautPct),
      mobilisationForfait: num(politique.mobilisationForfait), prixMinimumProjet: num(politique.prixMinimumProjet), arrondi: num(politique.arrondi) || 1,
      acomptePct: num(politique.acomptePct), rayonInclusKm: num(politique.rayonInclusKm), coutKmCamion: num(politique.coutKmCamion),
      // R19 — taux de taxes (TaxCode quand l'étape 1 les centralisera ; valeurs légales actuelles).
      tps: TPS_RATE, tvq: TVQ_RATE,
    },
  };
  for (const t of taches) {
    cat.taches[t.code] = {
      code: t.code, nom: t.nom, categorie: t.categorie, unite: t.unite, tauxProduction: num(t.tauxProduction), tauxSource: t.tauxSource as "DEPART_A_CALIBRER",
      equipeMin: t.equipeMin, equipeOptimale: t.equipeOptimale, heuresMinimum: num(t.heuresMinimum), prerequisCodes: t.prerequisCodes, ordre: t.ordre,
      tempsSechageH: numN(t.tempsSechageH), equipements: t.equipements.map((e) => ({ equipmentTypeId: e.equipmentType.code, quantite: e.quantite, pourcentageDuree: num(e.pourcentageDuree) })),
    };
  }
  for (const e of equipements) {
    cat.equipements[e.code] = {
      id: e.code, nom: e.nom, possede: e.possede, tauxInterneJour: numN(e.tauxInterneJour), locationJour: numN(e.locationJour), locationSemaine: numN(e.locationSemaine),
      locationMois: numN(e.locationMois), fraisLivraisonLocation: numN(e.fraisLivraisonLocation), transportableParOperatrice: e.transportableParOperatrice, petitOutil: e.petitOutil,
    };
  }
  for (const m of materiaux) {
    const prix: PrixMateriau[] = [
      ...m.prix.filter((p) => !p.vendor || p.vendor.actif).map((p) => ({
        vendorId: p.source === "ESTIME_IA" ? VENDOR_ESTIME_IA : p.vendorId ?? "GRILLE",
        vendorNom: p.source === "ESTIME_IA" ? "Prix estimé par l'IA" : p.vendor?.nom ?? grille,
        prixUnitaire: num(p.prixUnitaire), date: jour(p.valideDu), rangSource: p.rangSource, source: p.source,
      })),
      ...m.liensProduits.filter((l) => fournisseurs.get(l.productListing.vendorId)?.actif).map(({ productListing: p, facteurConversion }) => ({
        vendorId: p.vendorId, vendorNom: fournisseurs.get(p.vendorId)!.nom, prixUnitaire: Math.round((num(p.prix) / (num(facteurConversion) || 1)) * 10000) / 10000,
        date: jour(p.recupereLe), rangSource: RANG_SOURCE[p.source] ?? 5, source: p.source,
      })),
    ];
    cat.materiaux[m.code] = { id: m.code, nom: m.nom, categorie: m.categorie, unite: m.unite, uniteAchat: m.uniteAchat, incrementAchat: num(m.incrementAchat), poidsKgParUnite: numN(m.poidsKgParUnite), prix };
  }
  for (const r of regles) cat.livraisons[r.vendorId] = { vendorId: r.vendorId, fraisFixe: num(r.fraisFixe), fraisParTonne: numN(r.fraisParTonne), capaciteTonnes: numN(r.capaciteTonnes), gratuitAuDela: numN(r.gratuitAuDela) };
  // R15 — par clé d'article : le préféré, sinon le moins cher ; fourchette → prix max, « à confirmer ».
  const parCle = new Map<string, typeof prixSt>();
  for (const p of prixSt) if (p.sousTraitant.statut !== "INACTIF") parCle.set(p.cle!, [...(parCle.get(p.cle!) ?? []), p]);
  for (const [cle, liste] of parCle) {
    const valeur = (p: (typeof liste)[number]) => numN(p.prix) ?? numN(p.prixMax) ?? Infinity;
    const p = [...liste].sort((a, b) => Number(b.prefere) - Number(a.prefere) || valeur(a) - valeur(b))[0];
    const prixRetenu = numN(p.prix) ?? numN(p.prixMax);
    if (prixRetenu === null) continue;
    cat.sousTraitance[cle] = {
      cle, sousTraitantId: p.sousTraitantId, sousTraitantNom: p.sousTraitant.nom, prix: prixRetenu, unite: p.unite, date: jour(p.valideAt ?? p.createdAt),
      avertissement: p.prix === null ? "fourchette de prix : prix maximum retenu, à confirmer" : null,
    };
  }
  for (const a of assemblages) {
    if (cat.assemblages[a.code]) continue; // version la plus récente déjà retenue (tri décroissant)
    cat.assemblages[a.code] = {
      code: a.code, version: a.version, nom: a.nom, typeSoumission: a.typeSoumission as TypeSoumission, uniteMesure: a.uniteMesure,
      parametres: a.parametres as never, etapesClient: a.etapesClient, description: a.description,
      lignes: a.lignes.map((l) => ({ type: l.type as never, ref: l.ref, quantiteFormule: l.quantiteFormule, perteFormule: l.perteFormule, condition: l.condition, libelle: l.libelle, montantUnitaire: numN(l.montantUnitaire), ordre: l.ordre })),
    };
  }
  for (const f of facteurs) cat.facteurs[f.code] = { code: f.code, nom: f.nom, choix: f.choix as { valeur: string; multiplicateur: number }[], categoriesTaches: f.categoriesTaches };
  for (const c of constantes) cat.constantes[c.cle] = num(c.valeur);
  return cat;
}
