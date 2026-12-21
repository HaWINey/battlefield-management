import { describe, it, expect } from "vitest";
import { IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";
import { consignePrixWeb, elementsManquants, lireReponsePrixWeb, magasinDuLien, type ElementManquant } from "./prix-web";
import type { ResultatEstimation, ResultatOption } from "./types";

const option = (o: Partial<ResultatOption>): ResultatOption => ({ numero: 1, titre: "A", materiaux: [], sousTraitance: [], equipement: [], ...o } as unknown as ResultatOption);
const resultat = (options: ResultatOption[]): ResultatEstimation => ({ options, forfait: null, versions: { assemblies: {}, pricingPolicyId: "p", calculeLe: "" }, verrouillable: false });
const mat = (code: string, prixUnitaire: number | null, quantiteAchat = 10) => ({ materialId: code, nom: code, categorie: "GYPSE", quantiteNette: 1, quantiteBrute: 1, quantiteAchat, unite: "pi²", uniteAchat: "pi²", vendorId: null, vendorNom: null, prixUnitaire, prixDate: null, rangSource: null, montant: 0, avertissements: [] });

const GYPSE: ElementManquant = { cle: "MAT:GYPSE", type: "MATERIAU", ref: "GYPSE", nom: "Gypse 1/2", unite: "pi²", quantite: 320 };
const PLOMB: ElementManquant = { cle: "ST:plomberie-sdb", type: "SOUS_TRAITANCE", ref: "plomberie-sdb", nom: "plomberie-sdb", unite: "forfait", quantite: 1 };
const PELLE: ElementManquant = { cle: "EQ:PELLE", type: "EQUIPEMENT", ref: "PELLE", nom: "Mini-pelle", unite: "jour", quantite: 2 };

describe("Prix web — éléments manquants", () => {
  it("dédoublonne entre options, garde la plus grande quantité, ignore ce qui a un prix ou un coût entré", () => {
    const r = resultat([
      option({ numero: 1, materiaux: [mat("GYPSE", null, 100), mat("VIS", 0.1)], sousTraitance: [{ cle: "plomberie-sdb", sousTraitantId: null, sousTraitantNom: null, quantite: 1, unite: "", prix: null, cout: 0, prixVendu: 0, avertissement: null }] }),
      option({ numero: 2, materiaux: [mat("GYPSE", null, 320)], sousTraitance: [{ cle: "electricite", sousTraitantId: null, sousTraitantNom: null, quantite: 1, unite: "", prix: null, cout: 900, prixVendu: 0, avertissement: null, ajuste: true }], equipement: [{ equipmentTypeId: "PELLE", nom: "Mini-pelle", jours: 2, mode: "LOCATION", tarifRetenu: "aucun tarif", cout: 0 }] }),
    ]);
    const e = elementsManquants(r);
    expect(e.map((x) => x.cle)).toEqual(["MAT:GYPSE", "ST:plomberie-sdb", "EQ:PELLE"]);
    expect(e[0].quantite).toBe(320);
    expect(elementsManquants(null)).toEqual([]);
  });
  it("la consigne nomme chaque élément par sa clé et interdit d'inventer", () => {
    const c = consignePrixWeb(IDENTITE_OPERATRICE, [GYPSE, PLOMB, PELLE], "2026-11-12");
    expect(c).toContain('cle "MAT:GYPSE"');
    expect(c).toContain('cle "EQ:PELLE"');
    expect(c).toMatch(/JAMAIS de lien ou de prix inventé/);
  });
});

describe("Prix web — lecture revérifiée de la réponse", () => {
  it("magasin reconnu par le DOMAINE du lien, pas par le nom donné", () => {
    expect(magasinDuLien("https://www.canac.ca/canac/fr/p/x")).toBe("Canac");
    expect(magasinDuLien("https://canac.ca.exemple.com/p")).toBeNull();
    expect(magasinDuLien("pas un lien")).toBeNull();
  });
  it("garde les produits valides, convertit à l'unité, rejette lien hors magasin, prix absurde et erreur d'unité", () => {
    const texte = "Voici :\n```json\n" + JSON.stringify({ elements: [{
      cle: "MAT:GYPSE",
      trouves: [
        { magasin: "Canac", produit: "Gypse 4x8", url: "https://www.canac.ca/p/1248", prix: 17.59, unite_vente: "feuille", unites_par_unite_vente: 32 },
        { magasin: "Rona", produit: "Gypse", url: "https://faux-site.com/rona", prix: 15, unites_par_unite_vente: 32 },
        { magasin: "Home Depot", produit: "Gypse", url: "https://www.homedepot.ca/p/2", prix: 18, unites_par_unite_vente: 1 },
        { magasin: "BMR", produit: "Gypse", url: "https://www.bmr.ca/p/3", prix: "19,25 $", unites_par_unite_vente: 32 },
      ],
      estimation: { bas: 0.45, haut: 0.7, retenu: 0.55, raison: "feuilles 15-20 $", sources: ["https://www.canac.ca/p/1248", "pas-un-lien"] },
    }, { cle: "INCONNUE", estimation: { bas: 1, haut: 2, retenu: 1.5 } }] }) + "\n```";
    const r = lireReponsePrixWeb(texte, [GYPSE]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.resultats).toHaveLength(1);
    const g = r.resultats[0];
    expect(g.trouves.map((t) => [t.magasin, t.prixParUnite])).toEqual([["Canac", 0.5497], ["BMR", 0.6016]]);
    expect(g.rejets.join()).toMatch(/hors des magasins permis/);
    expect(g.rejets.join()).toMatch(/erreur d'unité/);
    expect(g.estimation?.sources).toEqual(["https://www.canac.ca/p/1248"]);
  });
  it("estimation incohérente rejetée ; location gardée avec un lien ; sous-traitance sans produits", () => {
    const texte = JSON.stringify({ elements: [
      { cle: "ST:plomberie-sdb", trouves: [{ magasin: "Canac", url: "https://www.canac.ca/p", prix: 5, unites_par_unite_vente: 1 }], estimation: { bas: 1500, haut: 2500, retenu: 1900, raison: "guide Québec", sources: [] } },
      { cle: "EQ:PELLE", location: { loueur: "Lou-Tec", url: "https://www.lou-tec.com/x", jour: 320, semaine: null, mois: 0 }, estimation: { bas: 300, haut: 200, retenu: 250 } },
    ] });
    const r = lireReponsePrixWeb(texte, [PLOMB, PELLE]);
    if (!r.ok) throw new Error(r.erreur);
    const [st, eq] = r.resultats;
    expect(st.trouves).toEqual([]);
    expect(st.estimation?.retenu).toBe(1900);
    expect(eq.estimation).toBeNull();
    expect(eq.rejets.join()).toMatch(/incohérente/);
    expect(eq.location).toMatchObject({ loueur: "Lou-Tec", jour: 320, semaine: null, mois: null });
  });
  it("réponse sans JSON → erreur lisible", () => {
    const r = lireReponsePrixWeb("Désolé, je n'ai rien trouvé.", [GYPSE]);
    expect(r.ok).toBe(false);
  });
});
