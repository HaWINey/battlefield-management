import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { assemblerContrat, texteDesBlocs, variablesDe } from "./assembler";
import { CLAUSES_V1, ORDRE_GARANTIE_V1 } from "./bibliotheque-v1";
import { construireDonnees, donneesManquantes, type SourceDonnees } from "./donnees";
import { empreinteContrat, statutContrat } from "./empreinte";
import { accorderLignes, ajouterMois, etatGaranties, lignesCertificat, ligneSuggeree, miroirSoumission, sectionGarantie } from "./garantie";
import { GAR } from "./garantie-textes";
import { proposerClauses } from "./regles";
import { contratHtml } from "./rendu-html";
import type { ContexteContrat, LigneGarantie } from "./types";

const contexte: ContexteContrat = { typeSoumission: "EXTERIEUR", codesAssemblages: ["PATIO_PAVE"], lignes: ["Option 1 — Patio en pavé-uni", "Rénovation de la cuisine"], categorie: null, anneeConstruction: 1975, nbLogements: 1, unite: null, montant: 20000, dureeJours: 8 };
const source: SourceDonnees = {
  entreprise: { raisonSociale: "1234-5678 Québec inc.", nomCommercial: "Exemple Construction", licenceRbq: "5858-1234-01", neq: "1234567890", adresseComplete: "1 rue Test, Québec (Québec), G1A 1A1", telephone: "418 555-0100", courriel: "info@exemple.ca", siteWeb: "exemple.ca", representant: "Jean Exemple" },
  client: { noms: ["Julie Tremblay", "Marc Roy"], adresse: "12 rue des Érables", ville: "Québec", codePostal: "G1B 2C3", telephone: "418 555-0199", courriel: "julie@exemple.ca" },
  adresseTravaux: null,
  soumission: { numero: "SOU-2026-0100", sousTotal: 20000, tps: 1000, tvq: 1995, total: 22995, dateValidite: new Date("2027-01-15T00:00:00.000Z"), versements: [30, 30, 40] },
  acompteFixe: null, politique: { acomptePct: 20, arrondi: 5 }, dates: { debut: null, fin: null }, signature: null,
};
const analyse = proposerClauses(contexte, CLAUSES_V1);
const lignes: LigneGarantie[] = analyse.typesTravaux.map((t, i) => ({ ...ligneSuggeree(t, i, [], null), confirmee: true }));
const donnees = construireDonnees(source, contexte, analyse);
const assembler = (a = analyse, g = lignes, d = donnees) =>
  assemblerContrat({ clauses: CLAUSES_V1.filter((c) => a.propositions.find((p) => p.code === c.code)?.inclure), donnees: d, garanties: g, etiquettes: a.etiquettes, amianteEnEvidence: a.amianteEnEvidence, ordreGarantie: ORDRE_GARANTIE_V1 });

describe("bibliothèque de clauses v1", () => {
  it("le texte de la version 1 est figé : toute modification passe par une NOUVELLE version", () => {
    const empreinte = createHash("sha256").update(JSON.stringify(CLAUSES_V1)).digest("hex");
    expect(empreinte).toBe("aeb8336ea24ac34e5b13b1be3d900b9bd6efa9250aa5d847a55f64d854d5f765");
  });
  it("aucune clause de commerce itinérant, et les corrections de l'admin du 2026-12-01 sont là", () => {
    const tout = CLAUSES_V1.map((c) => c.corpsMarkdown).join("\n");
    expect(tout).not.toMatch(/itin[ée]rant|10 jours|Office de la protection du consommateur|permis de l'OPC/i);
    expect(tout).toContain("Les prix soumis sont valides {{soumission.validite}}.");
    expect(tout).toContain("argent comptant, virement Interac, chèque.");
    expect(tout).toContain("Main-d'œuvre : 115 $/heure par travailleur");
    expect(/(^|[^0-9])50 \$/.test(tout)).toBe(false);
  });
  it("toutes les variables des clauses existent dans ContratDonnees ; seules les clauses [BASE] sont obligatoires", () => {
    for (const c of CLAUSES_V1) {
      for (const v of variablesDe(c.corpsMarkdown)) {
        const [a, b] = v.split(".");
        expect((donnees as unknown as Record<string, Record<string, unknown>>)[a]?.[b], `${c.code} : {{${v}}}`).toBeDefined();
      }
      expect(c.obligatoire, c.code).toBe(c.tags.length === 1 && c.tags[0] === "BASE");
    }
  });
});

describe("contrat rempli", () => {
  const blocs = assembler();
  const texte = texteDesBlocs(blocs);
  it("aucune variable non remplacée, données du CRM en place, dates « À confirmer » si absentes", () => {
    expect(texte).not.toContain("{{");
    expect(texte).toContain("Client(s) : Julie Tremblay et Marc Roy (« le Client »)");
    expect(texte).toContain("Adresse des travaux : 12 rue des Érables, Québec, G1B 2C3");
    expect(texte).toContain("Prix forfaitaire (avant taxes) : 20 000,00 $ + TPS + TVQ");
    expect(texte).toContain("Acompte : 6 898,50 $");
    expect(texte).toContain("Date de début prévue : À confirmer");
    expect(texte).toContain("Les prix soumis sont valides jusqu'au 15 janvier 2027.");
    expect(texte).toContain("☑ Pavage");
    expect(texte).toContain("tout l'entretien des aménagements paysagers, des ouvrages de pavé et de maçonnerie et des surfaces et ouvrages rénovés relève du Client.");
  });
  it("articles des conditions générales numérotés sans trou ni doublon, quelles que soient les clauses retirées", () => {
    const numeros = (b: ReturnType<typeof assembler>) => b.flatMap((x) => (x.type === "p" && x.numero ? [x.numero] : []));
    const n = numeros(blocs);
    expect(n).toEqual(n.map((_, i) => i + 1));
    const reno = proposerClauses({ ...contexte, typeSoumission: "RENOVATION_INTERIEURE", lignes: ["Cuisine"], dureeJours: 2 }, CLAUSES_V1);
    const n2 = numeros(assembler(reno));
    expect(n2).toEqual(n2.map((_, i) => i + 1));
    expect(n2.length).toBeLessThan(n.length);
    // Info-Excavation : sous-section NON numérotée, juste après les limites de propriété.
    const i = blocs.findIndex((x) => x.type === "sousTitre" && x.texte === "Localisation des infrastructures souterraines");
    expect(blocs[i - 1]).toMatchObject({ type: "p", texte: expect.stringContaining("limites de sa propriété") });
    expect(blocs[i + 1]).toMatchObject({ type: "p" });
    expect((blocs[i + 1] as { numero?: number }).numero).toBeUndefined();
  });
  it("tableau des versements après le point 3 des paiements, numérotation des points intacte", () => {
    const i = blocs.findIndex((x) => x.type === "versements");
    expect(blocs[i - 1]).toMatchObject({ type: "liste", ordonnee: true, debut: 1 });
    expect(blocs[i + 1]).toMatchObject({ type: "liste", ordonnee: true, debut: 4 });
    expect((blocs[i] as { lignes: { pct: number; montant: string }[] }).lignes.map((l) => l.pct)).toEqual([30, 30, 40]);
  });
  it("amiante en encadré (maison de 1975 avec démolition) ; « Exemples de telles conditions » retirée sans exemple", () => {
    const demo = proposerClauses({ ...contexte, lignes: [...contexte.lignes, "Démolition des armoires"] }, CLAUSES_V1);
    expect(assembler(demo).some((x) => x.type === "encadre" && x.texte.includes("CNESST"))).toBe(true);
    const sans = proposerClauses({ ...contexte, typeSoumission: null, codesAssemblages: [], lignes: ["Travaux divers"] }, CLAUSES_V1);
    expect(texteDesBlocs(assembler(sans))).not.toContain("Exemples de telles conditions");
    expect(texte).toContain("Exemples de telles conditions (liste non limitative) :");
  });
  it("le HTML échappe tout le texte", () => {
    const d = construireDonnees({ ...source, client: { ...source.client, noms: ["<script>alert(1)</script>"] } }, contexte, analyse);
    expect(contratHtml(assembler(analyse, lignes, d))).not.toContain("<script>");
  });
  it("données manquantes : client sans adresse, prix nul, garantie non confirmée → liste claire", () => {
    const s: SourceDonnees = { ...source, client: { ...source.client, adresse: null, ville: null, codePostal: null }, soumission: { ...source.soumission, sousTotal: 0, total: 0 } };
    const m = donneesManquantes(construireDonnees(s, contexte, analyse), s, lignes.map((l, i) => ({ ...l, confirmee: i > 0 })));
    expect(m.join(" ")).toMatch(/Adresse du client/);
    expect(m.join(" ")).toMatch(/montant avant taxes est nul/);
    expect(m.join(" ")).toMatch(/Garantie non confirmée : Pavé-uni et maçonnerie paysagère/);
    expect(donneesManquantes(donnees, source, lignes)).toEqual([]);
  });
});

describe("garantie par contrat", () => {
  it("soumission mixte pavé + rénovation : deux lignes différentes (3 ans suggérés pour le pavé, 12 mois sinon)", () => {
    expect(lignes.map((l) => [l.typeTravaux, l.dureeMois])).toEqual([["HARDSCAPE", 36], ["RENO_CUISINE", 12]]);
    expect(lignes[0].couverture).toBe(GAR.couvertureHardscape);
    expect(lignes[1].couverture).toBe(GAR.couvertureDefaut);
    const t = texteDesBlocs(sectionGarantie(lignes, analyse.etiquettes));
    expect(t).toContain("Pavé-uni et maçonnerie paysagère : l'Entrepreneur offre une garantie de main-d'œuvre de 3 ans à compter de la fin des travaux.");
    expect(t).toContain("Rénovation de cuisine : l'Entrepreneur offre une garantie de main-d'œuvre de 1 an à compter de la fin des travaux.");
    expect(t).toContain("La garantie exclut le sable polymère, les matériaux fissurés ou ébréchés (couverts uniquement par la garantie du fabricant), les défauts de fabrication, les dommages causés par d'autres, les problèmes de drainage hors de la portée des travaux et les mouvements saisonniers.");
    expect(t).toContain(GAR.gelDegel);
    expect(t).toContain(GAR.delai);
    expect(t).toContain("Le service sous garantie est limité à un maximum de 2 visites de retour.");
    expect(t.trim().endsWith(GAR.legale)).toBe(true);
  });
  it("la dernière valeur choisie par l'équipe est suggérée la fois suivante, sauf pour le pavé (3 ans) ; jamais confirmée d'office", () => {
    const pref = [{ typeTravaux: "RENO_CUISINE", dureeMois: 24, visitesMax: 3 }, { typeTravaux: "HARDSCAPE", dureeMois: 60 }];
    expect(ligneSuggeree("RENO_CUISINE", 0, pref, null)).toMatchObject({ dureeMois: 24, visitesMax: 3, confirmee: false });
    expect(ligneSuggeree("HARDSCAPE", 0, pref, null).dureeMois).toBe(36);
    expect(ligneSuggeree("TERRASSEMENT", 0, pref, 24).dureeMois).toBe(24);
  });
  it("garantie « Aucune » partout : seules les garanties légales du Code civil s'appliquent", () => {
    const aucune = lignes.map((l) => ({ ...l, dureeMois: 0 }));
    const t = texteDesBlocs(sectionGarantie(aucune, analyse.etiquettes));
    expect(t).toBe(["GARANTIE", GAR.aucune, GAR.legaleSeule].join("\n"));
    expect(miroirSoumission(aucune)).toMatchObject({ active: false });
    expect(lignesCertificat(aucune, null, "À compter de la fin des travaux")[0]).toMatchObject({ duree: "Aucune", debut: "—" });
  });
  it("construction neuve : le plan de garantie des bâtiments résidentiels neufs s'ajoute à la fin", () => {
    const neuf = proposerClauses({ ...contexte, corrections: { constructionNeuve: true } }, CLAUSES_V1);
    expect(texteDesBlocs(sectionGarantie(lignes, neuf.etiquettes)).trim().endsWith(`${GAR.legale}\n${GAR.neuf}`)).toBe(true);
  });
  it("visites max. différentes : une phrase par ligne ; exclusions personnalisées ajoutées", () => {
    const g = [{ ...lignes[0], exclusions: "les taches d'huile" }, { ...lignes[1], visitesMax: 1 }];
    const t = texteDesBlocs(sectionGarantie(g, analyse.etiquettes));
    expect(t).toContain("Pavé-uni et maçonnerie paysagère : maximum de 2 visites de retour.");
    expect(t).toContain("Rénovation de cuisine : maximum de 1 visites de retour.");
    expect(t).toContain("les mouvements saisonniers et les taches d'huile.");
  });
  it("miroir vers la soumission : une durée = phrase habituelle ; durées différentes = phrase qui les énumère", () => {
    expect(miroirSoumission([lignes[0]])).toEqual({ active: true, dureeMois: 36, texte: null });
    const m = miroirSoumission(lignes);
    expect(m.texte).toContain("3 ans pour pavé-uni et maçonnerie paysagère et 1 an pour rénovation de cuisine");
    expect(m.mention).toBe("Garantie de 1 à 3 ans sur la main-d'œuvre, selon les travaux");
  });
  it("accorder les lignes : un type ajouté reçoit une ligne, un type disparu perd la sienne, un type retiré par l'équipe ne revient pas", () => {
    const r = accorderLignes(lignes, ["HARDSCAPE", "RENO_SALLE_DE_BAIN"], [], null);
    expect(r.lignes.map((l) => l.typeTravaux)).toEqual(["HARDSCAPE", "RENO_SALLE_DE_BAIN"]);
    expect(r.lignes[0].confirmee).toBe(true);
    expect(r.lignes[1].confirmee).toBe(false);
    expect(accorderLignes(lignes, ["HARDSCAPE", "RENO_CUISINE"], [], null).change).toBe(false);
    expect(accorderLignes([lignes[0]], ["HARDSCAPE", "RENO_CUISINE"], [], null, ["RENO_CUISINE"]).lignes).toHaveLength(1);
    // Ligne fusionnée : couvre les deux types.
    const fusion = [{ ...lignes[0], typeTravaux: "HARDSCAPE+RENO_CUISINE" }];
    expect(accorderLignes(fusion, ["HARDSCAPE", "RENO_CUISINE"], [], null).lignes).toHaveLength(1);
  });
  it("certificat : « À compter de la fin des travaux » avant la fin ; vraies dates de début et d'expiration après", () => {
    expect(lignesCertificat(lignes, null, "À compter de la fin des travaux")[0]).toMatchObject({ duree: "3 ans", debut: "À compter de la fin des travaux", expiration: "À compter de la fin des travaux", visitesMax: "2" });
    const c = lignesCertificat(lignes, new Date("2027-06-18T00:00:00.000Z"), "x");
    expect(c[0]).toMatchObject({ debut: "18 juin 2027", expiration: "18 juin 2030" });
    expect(c[1]).toMatchObject({ debut: "18 juin 2027", expiration: "18 juin 2028" });
    expect(ajouterMois(new Date("2027-01-31T00:00:00.000Z"), 1).toISOString().slice(0, 10)).toBe("2027-02-28");
    const e = etatGaranties(lignes, new Date("2027-06-18T00:00:00.000Z"), new Date("2029-01-01T00:00:00.000Z"));
    expect(e.map((x) => x.etat)).toEqual(["EN_VIGUEUR", "EXPIREE"]);
    expect(etatGaranties(lignes, null, new Date())[0].etat).toBe("EN_ATTENTE_FIN_TRAVAUX");
  });
});

describe("empreinte : soumission modifiée après validation → contrat et garantie à revalider", () => {
  const matiere = { modeleVersion: 1, clausesRetenues: ["A", "B"], amianteEnEvidence: false, donnees, garanties: lignes, lignes: [{ description: "Patio", montant: 20000 }], pdf: "a.pdf" };
  const validee = empreinteContrat(matiere);
  it("rien n'a changé : validé (l'ordre des clauses et la signature ne comptent pas)", () => {
    expect(statutContrat(validee, empreinteContrat({ ...matiere, clausesRetenues: ["B", "A"], donnees: { ...donnees, signature: { nom: "x", date: "y", ip: "z" } } }))).toBe("VALIDE");
    expect(statutContrat(null, validee)).toBe("A_FAIRE");
  });
  it("prix, ligne, PDF régénéré, garantie, clause ou version du modèle changés : à revalider", () => {
    const variantes = [
      { ...matiere, lignes: [{ description: "Patio", montant: 21000 }] },
      { ...matiere, pdf: "b.pdf" },
      { ...matiere, garanties: [{ ...lignes[0], dureeMois: 24 }, lignes[1]] },
      { ...matiere, clausesRetenues: ["A"] },
      { ...matiere, modeleVersion: 2 },
      { ...matiere, donnees: construireDonnees({ ...source, soumission: { ...source.soumission, sousTotal: 21000 } }, contexte, analyse) },
    ];
    for (const v of variantes) expect(statutContrat(validee, empreinteContrat(v))).toBe("A_REVALIDER");
  });
});
