import { describe, expect, it } from "vitest";
import { ajouterJoursOuvrables, courrielProjet, courrielRelanceProjet, sujetProjet } from "./prix-projet-courriel";
import { ajustementsAvecPrixProjet, montantDansCourriel, devisTechnique, infosClientTrouvees, lireMontant, nouvelleRef, refDansSujet, regrouperParSpecialite, specialitesDeRecette, type AssemblageInfo } from "./travaux-specialites";
import { expediteurDepuis } from "@/lib/partenaires/gabarits";
import { IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";

const A: Record<string, AssemblageInfo> = {
  CERAMIQUE_PLANCHER: {
    code: "CERAMIQUE_PLANCHER", nom: "Céramique de plancher", clesSousTraitance: [],
    parametres: [
      { cle: "surface", type: "nombre", unite: "pi²", libelle: "Surface" },
      { cle: "materiauCeramique", type: "materiau", libelle: "Céramique", categorie: "CERAMIQUE" },
      { cle: "coupes", type: "choix", libelle: "Coupes", options: ["peu", "moyen"], defaut: "moyen" },
    ],
  },
  PLOMBERIE_SDB: { code: "PLOMBERIE_SDB", nom: "Plomberie de salle de bain (sous-traitant licencié)", clesSousTraitance: ["plomberie-sdb"], parametres: [{ cle: "nb", type: "nombre", unite: "forfait", libelle: "Salles de bain" }] },
  DEMOLITION_INTERIEURE: { code: "DEMOLITION_INTERIEURE", nom: "Démolition intérieure", clesSousTraitance: [], parametres: [{ cle: "surface", type: "nombre", unite: "pi²" }] },
  FINITION_SOUS_SOL: { code: "FINITION_SOUS_SOL", nom: "Finition de sous-sol", clesSousTraitance: [], parametres: [{ cle: "surface", type: "nombre", unite: "pi²", libelle: "Surface" }] },
};
const MAT: Record<string, string> = { CER_GRISE: "Porcelaine 12 × 24 grise", CER_BLANC: "Porcelaine blanche mate" };
const nomMat = (c: string) => MAT[c] ?? null;

describe("travaux par spécialité", () => {
  it("recette → spécialités ; démolition et temps restent à l'équipe", () => {
    expect(specialitesDeRecette("PLOMBERIE_SDB", "")).toEqual(["Plombier"]);
    expect(specialitesDeRecette("DEMOLITION_INTERIEURE", "Démolition intérieure")).toEqual([]);
    expect(specialitesDeRecette("TEMPS_HEURES", "Temps de travail")).toEqual([]);
    expect(specialitesDeRecette("NOUVELLE_RECETTE", "Pose de céramique murale")).toEqual(["Céramique / carrelage"]);
    expect(specialitesDeRecette("AUTRE_CHOSE", "Quelque chose d'inconnu")).toEqual([]);
  });

  it("regroupe, garde quantités et matériaux, fusionne les gammes, ignore les travaux internes", () => {
    const g = regrouperParSpecialite([
      { assemblyCode: "CERAMIQUE_PLANCHER", mesures: { surface: 120, materiauCeramique: "CER_GRISE" }, optionNumero: 1, gamme: "STANDARD" },
      { assemblyCode: "CERAMIQUE_PLANCHER", mesures: { surface: 120, materiauCeramique: "CER_BLANC" }, optionNumero: 2, gamme: "HAUT_DE_GAMME" },
      { assemblyCode: "PLOMBERIE_SDB", mesures: { nb: 1 }, optionNumero: 1 },
      { assemblyCode: "DEMOLITION_INTERIEURE", mesures: { surface: 80 }, optionNumero: 1 },
      { assemblyCode: "FINITION_SOUS_SOL", mesures: { surface: 500 }, optionNumero: 1 },
    ], A, nomMat);
    expect(g.map((x) => x.specialite)).toEqual(["Céramique / carrelage", "Gypse / tirage de joints", "Plancher", "Plombier"]);
    const cer = g[0];
    expect(cer.travaux).toHaveLength(1);
    expect(cer.travaux[0].details).toEqual(["Surface : 120 pi²", "Coupes : moyen"]);
    expect(cer.travaux[0].materiaux).toEqual(["Céramique : Porcelaine 12 × 24 grise (Standard)", "Céramique : Porcelaine blanche mate (Haut de gamme)"]);
    expect(cer.travaux[0].options).toEqual([1, 2]);
    const pl = g.find((x) => x.specialite === "Plombier")!;
    expect(pl.cles).toEqual(["plomberie-sdb"]);
    expect(pl.travaux[0].libelle).toBe("Plomberie de salle de bain");
    expect(pl.travaux[0].details).toEqual(["Salles de bain : 1"]);
  });

  it("devis technique : travaux, matériaux, fourni / exclu, aucun prix", () => {
    const g = regrouperParSpecialite([{ assemblyCode: "CERAMIQUE_PLANCHER", mesures: { surface: 120, materiauCeramique: "CER_GRISE" }, optionNumero: 1 }], A, nomMat)[0];
    const d = devisTechnique(g, { piece: "Salle de bain", entreprise: "OPERATRICE" });
    expect(d).toContain("Céramique de plancher : Surface : 120 pi²");
    expect(d).toContain("Porcelaine 12 × 24 grise");
    expect(d).toContain("Fourni par OPERATRICE");
    expect(d).not.toMatch(/\d+\s*\$/);
  });
});

describe("garde-fou : aucune info du client chez le sous-traitant (BLOQUANT)", () => {
  const client = { noms: ["Julie Tremblay"], telephones: ["(418) 555-1234"], courriels: ["julie.t@exemple.ca"], adresses: ["1234 rue des Érables, Québec, G1A 1A1"] };
  it("trouve nom, nom de famille, téléphone, courriel, adresse", () => {
    expect(infosClientTrouvees("Projet chez Julie Tremblay", client)).toContain("nom du client");
    expect(infosClientTrouvees("famille tremblay, cuisine", client)).toContain("nom du client");
    expect(infosClientTrouvees("appelez au 418.555.1234", client)).toContain("téléphone du client");
    expect(infosClientTrouvees("écrire à JULIE.T@exemple.ca", client)).toContain("courriel du client");
    expect(infosClientTrouvees("au 1234 rue des Erables", client)).toContain("adresse du client");
    expect(infosClientTrouvees("sur la rue des érables", client)).toContain("adresse du client");
  });
  it("laisse passer le secteur et les travaux", () => {
    expect(infosClientTrouvees("Céramique de plancher : 120 pi² à Québec (Charlesbourg)", client)).toEqual([]);
  });

  it("le courriel et la relance ne contiennent que le secteur et les travaux", () => {
    const identite = expediteurDepuis(IDENTITE_OPERATRICE, { adressePostale: "C.P. 1, Québec" });
    const e = {
      ref: "DP-ABCDE", specialite: "Céramique / carrelage", secteur: "Charlesbourg", delaiSouhaite: "d'ici 2 semaines",
      travaux: [{ libelle: "Céramique de plancher", details: ["Surface : 120 pi²"] }], contactNom: "Marc Gagnon",
      lienProjet: "https://exemple/sous-traitant/projet/r1/sig", lienDesabonnement: "https://exemple/desabonner", identite,
    };
    for (const { sujet, html } of [courrielProjet(e), courrielRelanceProjet(e)]) {
      expect(sujet).toContain("[réf. DP-ABCDE]");
      expect(infosClientTrouvees(`${sujet}\n${html}`, client)).toEqual([]);
      expect(html).toContain("Charlesbourg");
      expect(html).toContain(e.lienProjet);
      expect(html).not.toMatch(/\d\s*\$/);
    }
    expect(courrielProjet(e).html).toContain("Je suis ");
  });

  it("lien 3D anonyme (H1) : bouton dans le courriel et lien dans la relance, seulement s'il y en a un", () => {
    const identite = expediteurDepuis(IDENTITE_OPERATRICE, { adressePostale: "C.P. 1, Québec" });
    const e = {
      ref: "DP-ABCDE", specialite: "Ébénisterie", secteur: "Lévis", delaiSouhaite: null,
      travaux: [{ libelle: "Armoires de cuisine", details: [] }], contactNom: null,
      lienProjet: "https://exemple/sous-traitant/projet/r1/sig", lienDesabonnement: "https://exemple/desabonner", identite,
      lien3d: "https://exemple/conception/st/r1/abc",
    };
    expect(courrielProjet(e).html).toContain("Voir la pièce en 3D");
    expect(courrielProjet(e).html).toContain(e.lien3d);
    expect(courrielRelanceProjet(e).html).toContain(e.lien3d);
    expect(infosClientTrouvees(courrielProjet(e).html, client)).toEqual([]);
    const sans = { ...e, lien3d: null };
    expect(courrielProjet(sans).html).not.toContain("/conception/");
    expect(courrielRelanceProjet(sans).html).not.toContain("/conception/");
  });
});

describe("utilitaires", () => {
  it("référence : création et lecture dans un sujet de réponse", () => {
    const r = nouvelleRef(() => 0.5);
    expect(r).toMatch(/^DP-[2-9A-HJ-NP-Z]{5}$/);
    expect(refDansSujet(`RE: ${sujetProjet({ ref: r, secteur: "Lévis", travaux: [], specialite: "Plombier" })}`)).toBe(r);
    expect(refDansSujet("RE: Du travail régulier en sous-traitance")).toBeNull();
  });
  it("montants", () => {
    expect(lireMontant("1 250,50 $")).toBe(1250.5);
    expect(lireMontant("1250")).toBe(1250);
    expect(lireMontant("1,250.00")).toBe(1250);
    expect(lireMontant("abc")).toBeNull();
    expect(lireMontant("0")).toBeNull();
  });
  it("jours ouvrables : vendredi + 3 = mercredi", () => {
    const vendredi = new Date("2026-11-20T15:00:00Z");
    expect(ajouterJoursOuvrables(vendredi, 3).toISOString().slice(0, 10)).toBe("2026-11-25");
  });
});

describe("« Utiliser ce prix »", () => {
  const base = { specialite: "Céramique / carrelage", montant: 2400, sousTraitantNom: "Tuiles Pro", sousTraitantId: "st1", motif: "Prix reçu DP-ABCDE", par: "L'admin", le: "2026-11-22T00:00:00Z" };
  it("sans ligne de sous-traitance : coût « projet:… », remplace l'ancien, garde les autres ajustements", () => {
    const avant = [{ type: "PRIX_CIBLE" as const, ref: "OPTION", valeur: 9000 }, { type: "SOUS_TRAITANCE" as const, ref: "projet:ceramique-carrelage", valeur: 1, champ: "cout" as const }];
    const r = ajustementsAvecPrixProjet(avant, { ...base, clesOption: [] });
    expect(r).toHaveLength(2);
    expect(r[0].type).toBe("PRIX_CIBLE");
    expect(r[1]).toMatchObject({ type: "SOUS_TRAITANCE", ref: "projet:ceramique-carrelage", valeur: 2400, nom: "Céramique / carrelage — Tuiles Pro" });
  });
  it("avec lignes de sous-traitance : prix sur la première, les autres à 0", () => {
    const r = ajustementsAvecPrixProjet([], { ...base, specialite: "Plombier", clesOption: ["plomberie-sdb", "plomberie-cuisine"] });
    expect(r.map((a) => [a.ref, a.valeur])).toEqual([["plomberie-sdb", 2400], ["plomberie-cuisine", 0]]);
  });
});

describe("montant d'un courriel de réponse", () => {
  it("un seul montant clair → noté ; plusieurs ou aucun → null (L'admin le lit)", () => {
    expect(montantDansCourriel("Bonjour, ce serait 2 400 $ plus taxes. Merci")).toBe(2400);
    expect(montantDansCourriel("Total 1850,50$ + tx")).toBe(1850.5);
    expect(montantDansCourriel("Option A 2 000 $, option B 2 600 $")).toBeNull();
    expect(montantDansCourriel("Je vous reviens demain")).toBeNull();
    expect(montantDansCourriel("2 400 $ et 2 400 $ (rappel)")).toBe(2400);
  });
});
