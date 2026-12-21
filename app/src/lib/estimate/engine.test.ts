import { describe, it, expect } from "vitest";
import { estimer, planifier, meilleureLocation, arrondiAchat, prixRetenu } from "./engine";
import type { Catalogue, TacheCatalogue, EntreeEstimation } from "./types";

const MAINTENANT = "2026-11-08T15:00:00.000Z";
const tache = (o: Partial<TacheCatalogue> & { code: string }): TacheCatalogue => ({
  nom: o.code, categorie: "PAVAGE", unite: "pi²", tauxProduction: 10, tauxSource: "DEPART_A_CALIBRER", equipeMin: 1, equipeOptimale: 2,
  heuresMinimum: 0, prerequisCodes: [], ordre: 1, tempsSechageH: null, equipements: [], ...o,
});

function catalogue(): Catalogue {
  return {
    taches: {
      EXCAV: tache({ code: "EXCAV", categorie: "EXCAVATION", unite: "vg³", tauxProduction: 2, ordre: 1, equipements: [{ equipmentTypeId: "PELLE", quantite: 1, pourcentageDuree: 100 }] }),
      FOND: tache({ code: "FOND", categorie: "FONDATION", unite: "tonne", tauxProduction: 1, ordre: 2, prerequisCodes: ["EXCAV"], equipements: [{ equipmentTypeId: "PLAQUE", quantite: 1, pourcentageDuree: 100 }] }),
      POSE: tache({ code: "POSE", tauxProduction: 15, ordre: 3, prerequisCodes: ["FOND"], heuresMinimum: 4 }),
    },
    equipements: {
      PELLE: { id: "PELLE", nom: "Mini-pelle 1,7 t", possede: false, locationJour: 310, locationSemaine: 974, locationMois: 2900, transportableParOperatrice: true, petitOutil: false },
      PLAQUE: { id: "PLAQUE", nom: "Plaque vibrante", possede: true, tauxInterneJour: 25, transportableParOperatrice: true, petitOutil: false },
    },
    materiaux: {
      PIERRE: { id: "PIERRE", nom: "Pierre 0-¾", categorie: "AGREGATS", unite: "tonne", uniteAchat: "tonne", incrementAchat: 0.5, prix: [
        { vendorId: "A", vendorNom: "Carrière A", prixUnitaire: 20.7, date: "2026-10-30", rangSource: 2, source: "LISTE_FOURNISSEUR" },
        { vendorId: "B", vendorNom: "Carrière B", prixUnitaire: 19.5, date: "2026-10-30", rangSource: 2, source: "LISTE_FOURNISSEUR" },
      ] },
      PAVE: { id: "PAVE", nom: "Pavé Proma 60 mm", categorie: "PAVE", unite: "pi²", uniteAchat: "pi²", incrementAchat: 1, poidsKgParUnite: 12, prix: [
        { vendorId: "PS", vendorNom: "Pavé Sélect", prixUnitaire: 6.98, date: "2026-11-08", rangSource: 2, source: "LISTE_FOURNISSEUR" },
      ] },
      POLY: { id: "POLY", nom: "Sable polymère", categorie: "AGREGATS", unite: "sac", uniteAchat: "sac", incrementAchat: 1, prix: [
        { vendorId: "PS", vendorNom: "Pavé Sélect", prixUnitaire: 54.71, date: "2026-11-01", rangSource: 2, source: "LISTE_FOURNISSEUR" },
      ] },
    },
    livraisons: {
      A: { vendorId: "A", fraisFixe: 140, capaciteTonnes: 20 },
      B: { vendorId: "B", fraisFixe: 160, capaciteTonnes: 12 },
    },
    sousTraitance: {
      "plomberie-sdb": { cle: "plomberie-sdb", sousTraitantId: "st1", sousTraitantNom: "Plomberie X", prix: 1800, unite: "forfait", date: "2026-11-01" },
    },
    assemblages: {
      PATIO: {
        code: "PATIO", version: 3, nom: "Patio de pavé, fondation 8 po", typeSoumission: "EXTERIEUR", uniteMesure: "pi²",
        parametres: [
          { cle: "surface", type: "nombre", requis: true, unite: "pi²" },
          { cle: "epaisseurPo", type: "nombre", defaut: 8 },
          { cle: "coupes", type: "choix", options: ["peu", "moyen", "beaucoup"], defaut: "moyen" },
        ],
        lignes: [
          { type: "TACHE", ref: "EXCAV", quantiteFormule: "surface * (epaisseurPo + 2.375 + 1) / 12 / 27", ordre: 1 },
          { type: "MATERIAU", ref: "PIERRE", quantiteFormule: "surface * epaisseurPo / 12 / piCubeParM3 * densitePierreTm3 * compactionPierre", perteFormule: "0.05", ordre: 2 },
          { type: "TACHE", ref: "FOND", quantiteFormule: "surface * epaisseurPo / 12 / piCubeParM3 * densitePierreTm3 * compactionPierre", ordre: 3 },
          { type: "MATERIAU", ref: "PAVE", quantiteFormule: "surface", perteFormule: "coupes=='beaucoup' ? 0.10 : coupes=='moyen' ? 0.07 : 0.05", ordre: 4 },
          { type: "TACHE", ref: "POSE", quantiteFormule: "surface", ordre: 5 },
          { type: "MATERIAU", ref: "POLY", quantiteFormule: "ceil(surface / couverturePolymereParSac)", ordre: 6 },
        ],
        etapesClient: ["Excavation", "Fondation compactée", "Pose du pavé", "Sable polymère"],
      },
      SDB: {
        code: "SDB", version: 1, nom: "Plomberie de salle de bain", typeSoumission: "RENOVATION_INTERIEURE", uniteMesure: "un.",
        parametres: [{ cle: "nb", type: "nombre", defaut: 1 }],
        lignes: [{ type: "SOUS_TRAITANCE", ref: "plomberie-sdb", quantiteFormule: "nb", ordre: 1 }],
        etapesClient: ["Plomberie par un sous-traitant licencié"],
      },
    },
    facteurs: { ACCES: { code: "ACCES", nom: "Accès", choix: [{ valeur: "aucun", multiplicateur: 1 }, { valeur: "difficile", multiplicateur: 1.3 }], categoriesTaches: ["EXCAVATION"] } },
    constantes: { piCubeParM3: 35.3147, densitePierreTm3: 1.7, compactionPierre: 1.15, couverturePolymereParSac: 60 },
    politique: {
      id: "pol-ext", typeSoumission: "EXTERIEUR", tauxHoraireCout: 65, tauxHoraireVendu: null, repasParPersonneJour: 30,
      fraisFixesParJour: [{ nom: "Camion", parJour: 250 }, { nom: "Terrain", parJour: 162 }, { nom: "Trailer", parJour: 40 }, { nom: "Admin", parJour: 250 }],
      heuresParJour: 8, tailleEquipeMax: 3, markupMateriaux: 1.25, markupEquipement: 1.25, markupSousTraitance: 1.25, markupMainOeuvre: 1.25,
      fraisFixesAvecMarkup: true, margeBruteMinPct: 15, contingenceDefautPct: 5, mobilisationForfait: 150, prixMinimumProjet: 500, arrondi: 5,
      acomptePct: 20, rayonInclusKm: 25, coutKmCamion: 0.75, tps: 0.05, tvq: 0.09975,
    },
  };
}
const entree = (o: Partial<EntreeEstimation> = {}): EntreeEstimation => ({
  options: [{ numero: 1, titre: "Patio", inclusDansForfait: true, lignes: [{ assemblyCode: "PATIO", mesures: { surface: 400 } }] }],
  facteurs: {}, maintenant: MAINTENANT, ...o,
});

describe("Moteur V2 — quantités (R4, R6)", () => {
  it("R4/R6 — patio 400 pi², 8 po, coupes moyennes : pierre 15,5 t, pavé 428 pi², polymère 7 sacs", () => {
    const o = estimer(catalogue(), entree()).options[0];
    const m = Object.fromEntries(o.materiaux.map((x) => [x.materialId, x]));
    expect(m.PIERRE.quantiteBrute).toBeCloseTo((400 * 8) / 12 / 35.3147 * 1.7 * 1.15 * 1.05, 3);
    expect(m.PIERRE.quantiteAchat).toBe(15.5);
    expect(m.PAVE.quantiteAchat).toBe(428);
    expect(m.POLY.quantiteAchat).toBe(7);
  });
  it("R1 — paramètre de type matériau : la ligne « $materiauPave » prend le matériau choisi", () => {
    const cat = catalogue();
    cat.materiaux.PAVE2 = { ...cat.materiaux.PAVE, id: "PAVE2", nom: "Pavé Tena", prix: [{ ...cat.materiaux.PAVE.prix[0], prixUnitaire: 11 }] };
    cat.assemblages.PATIO.parametres.push({ cle: "materiauPave", type: "materiau", categorie: "PAVE", defaut: "PAVE" });
    cat.assemblages.PATIO.lignes = cat.assemblages.PATIO.lignes.map((l) => (l.ref === "PAVE" ? { ...l, ref: "$materiauPave" } : l));
    const ids = (m: Record<string, string | number>) => estimer(cat, entree({ options: [{ numero: 1, titre: "x", inclusDansForfait: false, lignes: [{ assemblyCode: "PATIO", mesures: { surface: 100, ...m } }] }] })).options[0].materiaux.map((x) => x.materialId);
    expect(ids({})).toContain("PAVE");
    expect(ids({ materiauPave: "PAVE2" })).toContain("PAVE2");
  });
  it("R6 — arrondi à l'unité d'achat (palette de 100 pi²)", () => {
    expect(arrondiAchat(428, 100)).toBe(500);
    expect(arrondiAchat(15.501, 0.5)).toBe(15.5);
    expect(arrondiAchat(15.6, 0.5)).toBe(16);
  });
});

describe("Moteur V2 — heures et planification (R7, R8)", () => {
  it("R7 — deux lignes de la même tâche : un seul minimum", () => {
    const cat = catalogue();
    cat.assemblages.PETIT = { ...cat.assemblages.PATIO, code: "PETIT", lignes: [{ type: "TACHE", ref: "POSE", quantiteFormule: "surface", ordre: 1 }] };
    const r = estimer(cat, entree({ options: [{ numero: 1, titre: "x", inclusDansForfait: false, lignes: [{ assemblyCode: "PETIT", mesures: { surface: 15 } }, { assemblyCode: "PETIT", mesures: { surface: 15 } }] }] }));
    expect(r.options[0].taches[0].heuresPersonne).toBe(4); // max(4, 30/15 = 2), pas 2 × 4
  });
  it("R7 — facteur d'accès appliqué aux seules tâches de sa catégorie", () => {
    const o = estimer(catalogue(), entree({ facteurs: { ACCES: "difficile" } })).options[0];
    const t = Object.fromEntries(o.taches.map((x) => [x.code, x]));
    expect(t.EXCAV.facteur).toBe(1.3);
    expect(t.POSE.facteur).toBe(1);
  });
  it("R8 — séchage de 24 h : jour d'attente ; équipe de 3 sur une tâche à equipeOptimale 2 → la 3e personne avance la suivante", () => {
    const joints = tache({ code: "JOINTS", ordre: 1, equipeOptimale: 2, tempsSechageH: 24 });
    const peint = tache({ code: "PEINT", ordre: 2, prerequisCodes: ["JOINTS"], equipeOptimale: 2 });
    const p = planifier([{ code: "JOINTS", heures: 8, tache: joints }, { code: "PEINT", heures: 8, tache: peint }], 8, 2);
    expect(p.joursAttente).toBe(1);
    expect(p.calendrier.map((j) => j.attente)).toEqual([false, true, false]);

    const a = tache({ code: "A", ordre: 1, equipeOptimale: 2 });
    const b = tache({ code: "B", ordre: 2, equipeOptimale: 3 });
    const q = planifier([{ code: "A", heures: 32, tache: a }, { code: "B", heures: 16, tache: b }], 8, 3, 3);
    expect(q.equipe).toBe(3);
    expect(q.calendrier[0].taches).toEqual([{ code: "A", heures: 16 }, { code: "B", heures: 8 }]);
  });
});

describe("Moteur V2 — équipement et fournisseurs (R12, R13, R14)", () => {
  it("R12 — 4 jours de location : semaine (974 $) plutôt que 4 × 310 $ = 1 240 $ ; possédé → taux interne", () => {
    expect(meilleureLocation(4, { jour: 310, semaine: 974 })).toEqual({ cout: 974, tarif: "1 semaine" });
    expect(meilleureLocation(2, { jour: 310, semaine: 974 })).toEqual({ cout: 620, tarif: "2 jours" });
    const o = estimer(catalogue(), entree()).options[0];
    expect(o.equipement.find((e) => e.equipmentTypeId === "PLAQUE")?.mode).toBe("POSSEDE");
  });
  it("R13 — 15 t de pierre : A 20,70 $ + 140 $ (1 voyage) l'emporte sur B 19,50 $ + 2 × 160 $ ; écart affiché", () => {
    const cat = catalogue();
    cat.assemblages.PIERRE15 = { ...cat.assemblages.PATIO, code: "PIERRE15", parametres: [], lignes: [{ type: "MATERIAU", ref: "PIERRE", quantiteFormule: "15", ordre: 1 }] };
    const o = estimer(cat, entree({ options: [{ numero: 1, titre: "x", inclusDansForfait: false, lignes: [{ assemblyCode: "PIERRE15", mesures: {} }] }] })).options[0];
    expect(o.materiaux[0].vendorId).toBe("A");
    expect(o.fournisseurs.total).toBe(450.5);
    expect(o.fournisseurs.ecart).toBe(162);
    expect(o.livraisons).toEqual([{ vendorId: "A", vendorNom: "Carrière A", voyages: 1, tonnes: 15, frais: 140 }]);
  });
  it("R49 — le prix de FACTURE (rang 1, 40 jours) passe avant le prix WEB_PUBLIC (rang 4, 2 jours)", () => {
    const p = prixRetenu([
      { vendorId: "V", vendorNom: "V", prixUnitaire: 10, date: "2026-11-06", rangSource: 4, source: "WEB_PUBLIC" },
      { vendorId: "V", vendorNom: "V", prixUnitaire: 9, date: "2026-09-29", rangSource: 1, source: "FACTURE" },
    ]);
    expect(p?.source).toBe("FACTURE");
  });
  it("R14 — prix de 200 jours → verrouillage refusé ; matériau sans prix → bloqué", () => {
    const cat = catalogue();
    cat.materiaux.POLY.prix[0].date = "2026-04-22";
    const r = estimer(cat, entree());
    expect(r.verrouillable).toBe(false);
    expect(r.options[0].bloquants.join()).toMatch(/200 jours/);
    cat.materiaux.POLY.prix = [];
    expect(estimer(cat, entree()).options[0].bloquants.join()).toMatch(/aucun prix/);
  });
  it("Prix estimé par l'IA : pas bloquant, marqué, et jamais retenu s'il existe un vrai prix (même plus cher)", () => {
    const cat = catalogue();
    const ia = { vendorId: "ESTIME_IA", vendorNom: "Prix estimé par l'IA", prixUnitaire: 30, date: "2026-11-08", rangSource: 6, source: "ESTIME_IA" };
    cat.materiaux.POLY.prix = [ia];
    const seul = estimer(cat, entree()).options[0];
    const poly = seul.materiaux.find((m) => m.materialId === "POLY")!;
    expect(poly.prixUnitaire).toBe(30);
    expect(poly.avertissements.join()).toMatch(/estimé par l'IA/);
    expect(seul.bloquants.join()).not.toMatch(/Sable polymère/);
    cat.materiaux.POLY.prix = [ia, { vendorId: "PS", vendorNom: "Pavé Sélect", prixUnitaire: 54.71, date: "2026-11-01", rangSource: 2, source: "LISTE_FOURNISSEUR" }];
    expect(estimer(cat, entree()).options[0].materiaux.find((m) => m.materialId === "POLY")!.prixUnitaire).toBe(54.71);
  });
});

describe("Moteur V2 — sous-traitance, prix, forfait (R15, R17, R18, R19, R20)", () => {
  it("R15 — sous-traitance au prix validé du sous-traitant, revendue avec son markup", () => {
    const o = estimer(catalogue(), entree({ options: [{ numero: 1, titre: "SDB", inclusDansForfait: false, lignes: [{ assemblyCode: "SDB", mesures: {} }] }] })).options[0];
    expect(o.sousTraitance[0]).toMatchObject({ sousTraitantNom: "Plomberie X", cout: 1800, prixVendu: 2250 });
  });
  it("R17 — marge sous le seuil → bloquant", () => {
    const cat = catalogue();
    cat.politique.margeBruteMinPct = 40;
    expect(estimer(cat, entree()).options[0].bloquants.join()).toMatch(/marge brute/);
  });
  it("R19 — taxes TPS 5 % et TVQ 9,975 % sur le prix avant taxes ; prix arrondi aux 5 $", () => {
    const p = estimer(catalogue(), entree()).options[0].prix;
    expect(p.avantTaxes % 5).toBe(0);
    expect(p.tps).toBe(Math.round(p.avantTaxes * 0.05 * 100) / 100);
    expect(p.tvq).toBe(Math.round(p.avantTaxes * 0.09975 * 100) / 100);
  });
  it("R18 — deux options d'une journée en forfait : une seule mobilisation, économie > 0", () => {
    const cat = catalogue();
    cat.assemblages.JOUR = { ...cat.assemblages.PATIO, code: "JOUR", parametres: [], lignes: [{ type: "TACHE", ref: "POSE", quantiteFormule: "120", ordre: 1 }] };
    const r = estimer(cat, entree({ options: [1, 2].map((n) => ({ numero: n, titre: `O${n}`, inclusDansForfait: true, lignes: [{ assemblyCode: "JOUR", mesures: {} }] })) }));
    expect(r.forfait?.options).toEqual([1, 2]);
    expect(r.forfait!.economie).toBeGreaterThan(0);
    expect(r.forfait!.prixForfait).toBeLessThan(r.forfait!.prixSepares);
  });
  it("R20 — déterminisme : 100 entrées aléatoires calculées deux fois → résultats identiques", () => {
    let graine = 42;
    const alea = () => ((graine = (graine * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 100; i++) {
      const e = entree({ options: [{ numero: 1, titre: "x", inclusDansForfait: false, lignes: [{ assemblyCode: "PATIO", mesures: { surface: Math.round(50 + alea() * 900), epaisseurPo: [6, 8, 12][i % 3], coupes: ["peu", "moyen", "beaucoup"][i % 3] } }] }], facteurs: { ACCES: i % 2 ? "difficile" : "aucun" } });
      expect(JSON.stringify(estimer(catalogue(), e))).toBe(JSON.stringify(estimer(catalogue(), e)));
    }
  });
  it("R25 — mesures proposées par l'IA non confirmées → verrouillage bloqué", () => {
    const r = estimer(catalogue(), entree({ options: [{ numero: 1, titre: "x", inclusDansForfait: false, lignes: [{ assemblyCode: "PATIO", mesures: { surface: 400 }, aConfirmer: true }] }] }));
    expect(r.verrouillable).toBe(false);
    expect(r.options[0].bloquants.join()).toMatch(/proposées par l'IA/);
  });
  it("mesure requise manquante et assemblage inconnu → bloquants lisibles", () => {
    const r = estimer(catalogue(), entree({ options: [{ numero: 1, titre: "x", inclusDansForfait: false, lignes: [{ assemblyCode: "PATIO", mesures: {} }, { assemblyCode: "NOPE", mesures: {} }] }] }));
    expect(r.options[0].bloquants.join(" | ")).toMatch(/mesure « surface » manquante.*assemblage inconnu « NOPE »|assemblage inconnu « NOPE ».*mesure/);
  });
});

describe("Moteur V2 — ajustements manuels avec motif", () => {
  const avec = (ajustements: NonNullable<import("./types").LigneEstimation["ajustements"]>, lignesSup: import("./types").LigneEstimation[] = []) =>
    estimer(catalogue(), entree({ options: [{ numero: 1, titre: "x", inclusDansForfait: false, lignes: [{ assemblyCode: "PATIO", mesures: { surface: 400 }, ajustements }, ...lignesSup] }] })).options[0];
  it("heures d'une tâche remplacées, marquées ajustées, tracées avec la valeur calculée", () => {
    const base = estimer(catalogue(), entree()).options[0];
    const o = avec([{ type: "TACHE", ref: "POSE", champ: "heures", valeur: 40, motif: "Motif en éventail" }]);
    const pose = o.taches.find((t) => t.code === "POSE")!;
    expect(pose.heuresPersonne).toBe(40);
    expect(pose.ajuste).toBe(true);
    expect(o.ajustements?.[0]).toMatchObject({ ref: "POSE", calcule: 26.6667, valeur: 40, motif: "Motif en éventail" });
    expect(o.couts.mainOeuvre).toBeGreaterThan(base.couts.mainOeuvre);
    expect(o.bloquants).toEqual(base.bloquants);
  });
  it("quantité de matériau : la perte de la recette s'applique sur la nouvelle quantité nette", () => {
    const o = avec([{ type: "MATERIAU", ref: "PAVE", champ: "quantite", valeur: 450, motif: "Bordure ajoutée" }]);
    const pave = o.materiaux.find((m) => m.materialId === "PAVE")!;
    expect(pave.quantiteNette).toBe(450);
    expect(pave.quantiteBrute).toBeCloseTo(450 * 1.07, 6);
    expect(pave.ajuste).toBe(true);
  });
  it("l'ajustement ne touche que SA ligne : la 2e ligne garde son calcul", () => {
    const o = avec([{ type: "TACHE", ref: "POSE", champ: "heures", valeur: 10, motif: "x" }], [{ assemblyCode: "PATIO", mesures: { surface: 150 } }]);
    expect(o.taches.find((t) => t.code === "POSE")!.heuresPersonne).toBeCloseTo(10 + 150 / 15, 6);
  });
  it("sans motif → appliqué avec le motif par défaut ; cible absente → avertissement, ignoré", () => {
    const sansMotif = avec([{ type: "TACHE", ref: "POSE", champ: "heures", valeur: 40, motif: " " }]);
    expect(sansMotif.bloquants.join()).not.toMatch(/motif/);
    expect(sansMotif.ajustements?.[0]).toMatchObject({ valeur: 40, motif: "Ajusté à l'écran" });
    const o = avec([{ type: "MATERIAU", ref: "INEXISTANT", champ: "quantite", valeur: 3, motif: "x" }]);
    expect(o.avertissements.join()).toMatch(/ajustement ignoré/);
    expect(o.ajustements).toBeUndefined();
  });
  it("prix unitaire d'un matériau entré à la main : remplace le catalogue, source manuelle, tracé", () => {
    const base = estimer(catalogue(), entree()).options[0];
    const o = avec([{ type: "MATERIAU", ref: "PAVE", champ: "prixUnitaire", valeur: 9.5, motif: "Prix Patrick Morin du 9 nov." }]);
    const pave = o.materiaux.find((m) => m.materialId === "PAVE")!;
    expect(pave.prixUnitaire).toBe(9.5);
    expect(pave.vendorNom).toBe("Prix entré à la main");
    expect(pave.montant).toBeCloseTo(pave.quantiteAchat * 9.5, 2);
    expect(o.ajustements?.[0]).toMatchObject({ type: "MATERIAU", champ: "prixUnitaire", valeur: 9.5 });
    expect(o.couts.materiaux).not.toBe(base.couts.materiaux);
  });
  it("matériau sans prix au catalogue : le prix entré à la main lève le bloquant", () => {
    const cat = catalogue();
    cat.materiaux.PAVE.prix = [];
    const sans = estimer(cat, entree()).options[0];
    expect(sans.bloquants.join()).toMatch(/aucun prix/);
    const avecPrix = estimer(cat, entree({ options: [{ numero: 1, titre: "x", inclusDansForfait: false, lignes: [{ assemblyCode: "PATIO", mesures: { surface: 400 }, ajustements: [{ type: "MATERIAU", ref: "PAVE", champ: "prixUnitaire", valeur: 8, motif: "Prix fournisseur" }] }] }] })).options[0];
    expect(avecPrix.bloquants.join()).not.toMatch(/aucun prix/);
  });
  it("montant +/− sur le prix de vente : appliqué avant taxes, négatif permis", () => {
    const base = estimer(catalogue(), entree()).options[0];
    const plus = avec([{ type: "PRIX", ref: "LIGNE", champ: "montant", valeur: 500, motif: "Accès difficile" }]);
    const moins = avec([{ type: "PRIX", ref: "LIGNE", champ: "montant", valeur: -500, motif: "Rabais client fidèle" }]);
    expect(plus.prix.avantTaxes - base.prix.avantTaxes).toBeCloseTo(500, -1);
    expect(base.prix.avantTaxes - moins.prix.avantTaxes).toBeCloseTo(500, -1);
    expect(moins.couts.total).toBe(base.couts.total);
    expect(moins.prix.margeBrutePct).toBeLessThan(base.prix.margeBrutePct);
    expect(plus.ajustements?.[0]).toMatchObject({ type: "PRIX", champ: "montant", valeur: 500 });
  });
  it("valeur négative refusée hors montant", () => {
    expect(avec([{ type: "TACHE", ref: "POSE", champ: "heures", valeur: -2, motif: "x" }]).bloquants.join()).toMatch(/ajustement manuel invalide/);
    expect(avec([{ type: "MATERIAU", ref: "PAVE", champ: "prixUnitaire", valeur: -1, motif: "x" }]).bloquants.join()).toMatch(/ajustement manuel invalide/);
  });
});

describe("Moteur V2 — indice de confiance (11d.1)", () => {
  it("tout saisi, prix de liste récents, taux calibrés → 100 ; taux de départ → les heures tombent à 0", () => {
    const cat = catalogue();
    for (const t of Object.values(cat.taches)) t.tauxSource = "CALIBRE";
    for (const m of Object.values(cat.materiaux)) for (const p of m.prix) p.date = "2026-11-01";
    expect(estimer(cat, entree()).options[0].confiance).toEqual({ indice: 100, mesures: 100, prix: 100, heures: 100, ajustements: 0 });
    const o = estimer(catalogue(), entree()).options[0];
    expect(o.confiance?.heures).toBe(0);
    expect(o.confiance!.indice).toBeLessThan(70);
    expect(o.avertissements.join()).toMatch(/soumission à risque/);
  });
  it("mesures IA ou carte, et ajustements manuels font baisser l'indice", () => {
    const cat = catalogue();
    for (const t of Object.values(cat.taches)) t.tauxSource = "CALIBRE";
    for (const m of Object.values(cat.materiaux)) for (const p of m.prix) p.date = "2026-11-01";
    const avec = (l: Partial<import("./types").LigneEstimation>) => estimer(cat, entree({ options: [{ numero: 1, titre: "x", inclusDansForfait: false, lignes: [{ assemblyCode: "PATIO", mesures: { surface: 400 }, ...l }] }] })).options[0].confiance!;
    expect(avec({ mesureCarte: true }).mesures).toBe(50);
    expect(avec({ aConfirmer: true }).mesures).toBe(0);
    expect(avec({ ajustements: [{ type: "TACHE", ref: "POSE", champ: "heures", valeur: 30, motif: "x" }] }).indice).toBe(98);
  });
});

describe("Moteur V2 — ajustements de l'option (éditeur : tout se modifie sur place)", () => {
  type AjO = NonNullable<import("./types").OptionEstimation["ajustements"]>;
  const opt = (ajustements: AjO, lignes: import("./types").LigneEstimation[] = [{ assemblyCode: "PATIO", mesures: { surface: 400 } }]) =>
    estimer(catalogue(), entree({ options: [{ numero: 1, titre: "x", inclusDansForfait: false, lignes, ajustements }] })).options[0];
  const base = () => estimer(catalogue(), entree()).options[0];

  it("prix cible : remplace le prix calculé, taxes et marge recalculées, coûts inchangés", () => {
    const b = base();
    const o = opt([{ type: "PRIX_CIBLE", ref: "OPTION", valeur: 12345.67 }]);
    expect(o.prix.avantTaxes).toBe(12345.67);
    expect(o.prix.calcule).toBe(b.prix.avantTaxes);
    expect(o.prix.cible).toBe(12345.67);
    expect(o.couts.total).toBe(b.couts.total);
    expect(o.prix.margeBrutePct).toBeCloseTo(((12345.67 - b.couts.total) / 12345.67) * 100, 1);
    expect(o.ajustementsOption?.[0]).toMatchObject({ type: "PRIX_CIBLE", calcule: b.prix.avantTaxes, valeur: 12345.67, motif: "Ajusté à l'écran" });
  });
  it("prix cible sous la marge minimale → toujours bloquant", () => {
    const b = base();
    expect(opt([{ type: "PRIX_CIBLE", ref: "OPTION", valeur: Math.round(b.couts.total) }]).bloquants.join()).toMatch(/marge brute/);
  });
  it("équipe imposée : mêmes heures, jours replanifiés, valeur calculée gardée", () => {
    const b = base();
    const o = opt([{ type: "EQUIPE", ref: "OPTION", valeur: 1, motif: "Seul sur le chantier" }]);
    expect(o.planification.equipe).toBe(1);
    expect(o.planification.equipeCalculee).toBe(b.planification.equipe);
    expect(o.planification.heuresPersonne).toBe(b.planification.heuresPersonne);
    expect(o.planification.jours).toBeGreaterThan(b.planification.jours);
  });
  it("équipement : jours remplacés (coût recalculé) ou coût imposé", () => {
    const b = base();
    const pelle = b.equipement.find((e) => e.equipmentTypeId === "PELLE")!;
    const j = opt([{ type: "EQUIPEMENT", ref: "PELLE", champ: "jours", valeur: pelle.jours + 3 }]).equipement.find((e) => e.equipmentTypeId === "PELLE")!;
    expect(j.jours).toBe(pelle.jours + 3);
    expect(j.joursCalcules).toBe(pelle.jours);
    expect(j.cout).toBeGreaterThan(pelle.cout);
    const c = opt([{ type: "EQUIPEMENT", ref: "PELLE", champ: "cout", valeur: 99 }]);
    const pc = c.equipement.find((e) => e.equipmentTypeId === "PELLE")!;
    expect(pc.cout).toBe(99);
    expect(pc.coutCalcule).toBe(pelle.cout);
    expect(pc.ajuste).toBe(true);
    expect(c.couts.equipement).toBeCloseTo(b.couts.equipement - pelle.cout + 99, 2);
  });
  it("équipement sans tarif : le coût entré à la main lève le bloquant", () => {
    const cat = catalogue();
    cat.equipements.PELLE = { ...cat.equipements.PELLE, locationJour: undefined, locationSemaine: undefined, locationMois: undefined } as never;
    const e = (ajustements: AjO) => estimer(cat, entree({ options: [{ numero: 1, titre: "x", inclusDansForfait: false, lignes: [{ assemblyCode: "PATIO", mesures: { surface: 400 } }], ajustements }] })).options[0];
    expect(e([]).bloquants.join()).toMatch(/aucun tarif/);
    expect(e([{ type: "EQUIPEMENT", ref: "PELLE", champ: "cout", valeur: 500 }]).bloquants.join()).not.toMatch(/aucun tarif/);
  });
  it("sous-traitance : coût imposé, markup appliqué ; sans prix validé le coût entré lève le bloquant", () => {
    const lignes = [{ assemblyCode: "SDB", mesures: {} }];
    const b = opt([], lignes);
    const st = b.sousTraitance[0];
    const o = opt([{ type: "SOUS_TRAITANCE", ref: st.cle, valeur: 1000 }], lignes).sousTraitance[0];
    expect(o.cout).toBe(1000);
    expect(o.coutCalcule).toBe(st.cout);
    expect(o.prixVendu).toBeCloseTo(1000 * (st.prixVendu / st.cout), 2);
    const cat = catalogue();
    cat.sousTraitance = {};
    const sans = (ajustements: AjO) => estimer(cat, entree({ options: [{ numero: 1, titre: "x", inclusDansForfait: false, lignes, ajustements }] })).options[0];
    expect(sans([]).bloquants.join()).toMatch(/aucun prix validé/);
    expect(sans([{ type: "SOUS_TRAITANCE", ref: st.cle, valeur: 1000 }]).bloquants.join()).not.toMatch(/aucun prix validé/);
  });
  it("prix d'un sous-traitant pour CE projet (projet:…) : ajouté avec markup et avertissement, sans ligne de recette", () => {
    const lignes = [{ assemblyCode: "PATIO", mesures: { surface: 400 } }];
    const b = opt([], lignes);
    const o = opt([{ type: "SOUS_TRAITANCE", ref: "projet:ceramique", valeur: 2400, nom: "Céramique — Tuiles Pro", sousTraitantId: "st1" }], lignes);
    const s = o.sousTraitance.find((x) => x.cle === "projet:ceramique")!;
    expect(s.cout).toBe(2400);
    expect(s.sousTraitantNom).toBe("Céramique — Tuiles Pro");
    expect(s.sousTraitantId).toBe("st1");
    expect(o.couts.sousTraitance).toBe(b.couts.sousTraitance + 2400);
    expect(o.prix.avantTaxes).toBeGreaterThan(b.prix.avantTaxes);
    expect(o.avertissements.join()).toMatch(/comptés deux fois/);
    // Une référence « projet:… » qui est aussi une vraie clé de ligne n'est pas ajoutée deux fois.
    expect(opt([{ type: "SOUS_TRAITANCE", ref: "projet:x", valeur: 0 }], lignes).sousTraitance.filter((x) => x.cle === "projet:x")).toHaveLength(1);
  });
  it("valeurs invalides ignorées ; sans ajustement le résultat est identique", () => {
    expect(JSON.stringify(opt([{ type: "PRIX_CIBLE", ref: "OPTION", valeur: -5 }, { type: "EQUIPE", ref: "OPTION", valeur: 0 }, { type: "EQUIPEMENT", ref: "PELLE", champ: "cout", valeur: Number.NaN }]))).toBe(JSON.stringify(opt([])));
  });
  it("forfait : l'écart d'un prix cible est reporté au prix du forfait", () => {
    const deux = (aj: AjO) => estimer(catalogue(), entree({ options: [
      { numero: 1, titre: "a", inclusDansForfait: true, lignes: [{ assemblyCode: "PATIO", mesures: { surface: 400 } }], ajustements: aj },
      { numero: 2, titre: "b", inclusDansForfait: true, lignes: [{ assemblyCode: "PATIO", mesures: { surface: 200 } }] },
    ] }));
    const sans = deux([]);
    const prix1 = sans.options[0].prix.avantTaxes;
    const avec = deux([{ type: "PRIX_CIBLE", ref: "OPTION", valeur: prix1 - 300 }]);
    expect(avec.forfait!.prixForfait).toBeCloseTo(sans.forfait!.prixForfait - 300, 2);
  });
});

describe("Moteur V2 — 3 gammes", () => {
  it("les options d'un groupe de gammes ne forment pas de forfait et gardent leur gamme au résultat", () => {
    const l = [{ assemblyCode: "PATIO", mesures: { surface: 400 } }];
    const r = estimer(catalogue(), entree({ options: [
      { numero: 1, titre: "Patio — Économique", inclusDansForfait: true, lignes: l, gamme: "ECONOMIQUE", groupeGamme: "g1" },
      { numero: 2, titre: "Patio — Standard", inclusDansForfait: true, lignes: l, gamme: "STANDARD", groupeGamme: "g1" },
      { numero: 3, titre: "Patio — Haut de gamme", inclusDansForfait: true, lignes: l, gamme: "HAUT_DE_GAMME", groupeGamme: "g1" },
    ] }));
    expect(r.forfait).toBeNull();
    expect(r.options.map((o) => o.gamme)).toEqual(["ECONOMIQUE", "STANDARD", "HAUT_DE_GAMME"]);
    expect(r.options.every((o) => o.groupeGamme === "g1")).toBe(true);
  });
});
