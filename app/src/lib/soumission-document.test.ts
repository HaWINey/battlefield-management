import { describe, expect, it } from "vitest";
import type { SoumissionDraft } from "@/lib/soumission-ai";
import { IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";
import { PHRASE_GARANTIE, argent, dureeTexte, groupesDepuisEtapes, modeleSoumission, pourPolice, prenomClient, valideJusquau } from "./soumission-document";

const base = (p: Partial<SoumissionDraft> = {}): SoumissionDraft => ({
  client: { nom: "Luc Sainte-Croix", adresse: null, telephone: null, courriel: null },
  projet: "Rénovation du sous-sol",
  validite: "30 jours",
  structure: "RABAIS",
  reglesCombinaison: null,
  garantie2ans: false,
  signatureOperatrice: true,
  acomptePct: 20,
  options: [
    { numero: 1, titre: "Escalier", description: "Ouverture.", etapes: ["Protection."], ht: 3845, tps: 0, tvq: 0, ttc: 0 },
    { numero: 2, titre: "Atelier et garde-robe", description: "Atelier.", etapes: ["## Démolition", "Mur."], ht: 17900, tps: 0, tvq: 0, ttc: 0 },
  ],
  forfait: { titre: "Les deux projets", options: [1, 2], ht: 20723.33 },
  inclusions: [],
  exclusions: ["Permis municipal."],
  hypotheses: ["Murs non porteurs."],
  notes: [],
  avertissements: ["⚠️ interne"],
  totaux: { ht: 0, tps: 0, tvq: 0, ttc: 0, acompte: 0, solde: 0 },
  ...p,
});
const EMISSION = new Date(2026, 10, 4, 12);

describe("formats", () => {
  it("argent : espaces insécables, virgule", () => expect(argent(23826.65)).toBe("23 826,65 $"));
  it("durée : virgule décimale, singulier sous 2", () => {
    expect(dureeTexte(1.5)).toBe("Environ 1,5 jour de chantier");
    expect(dureeTexte(10)).toBe("Environ 10 jours de chantier");
    expect(dureeTexte(null)).toBeNull();
  });
  it("valide jusqu'au : 30 jours après le 4 novembre", () => expect(valideJusquau("30 jours", EMISSION)).toBe("4 décembre 2026"));
  it("police : émojis, cases et flèches retirés", () => expect(pourPolice("💡 Étape 1 → étape 2 ☐")).toBe("Étape 1 – étape 2"));
  it("étapes : « ## » ouvre un sous-titre, sinon « Travaux inclus »", () => {
    expect(groupesDepuisEtapes(["a", "## Chambre", "b"])).toEqual([
      { sousTitre: "Travaux inclus", puces: ["a"] },
      { sousTitre: "Chambre", puces: ["b"] },
    ]);
  });
});

describe("Sainte-Croix (forfait)", () => {
  const m = modeleSoumission(base(), { identite: IDENTITE_OPERATRICE, type: "RENOVATION_INTERIEURE", durees: [3, 10], emission: EMISSION, numero: "SOU-2026-0051" });
  it("en-tête", () => {
    expect([m.titre, m.numero, m.client, m.date, m.valideJusquau]).toEqual(["Rénovation du sous-sol", "SOU-2026-0051", "Luc Sainte-Croix", "4 novembre 2026", "4 décembre 2026"]);
    expect(m.bandeau).toBe("exemple-construction.ca · 418 555-0142 · RBQ 1234-5678-9-01");
    expect(m.mentionLegale).toBe("Exemple Construction — 1234-5678 Québec inc. · RBQ 1234-5678-9-01 · Entrepreneur licencié et assuré");
    expect(m.accueil).toMatch(/^Bonjour Luc, merci pour votre confiance\./);
    expect(m.encadre.garanti).toBe("Prix garanti jusqu'au 4 décembre 2026");
    expect(m.pourquoi.titre).toBe("Pourquoi choisir EXEMPLE");
    expect(m.pourquoi.points[3]).toBe("Un entrepreneur licencié et assuré (RBQ 1234-5678-9-01), pour des travaux faits dans les règles de l'art.");
    expect(m.entreprise).toEqual({ nom: "Exemple Construction", marque: "exemple" });
  });
  it("encadré : forfait 23 826,65 $, économie 1 174,67 $, acompte 4 765,33 $", () => {
    const [f, p1, p2] = m.encadre.colonnes;
    expect([f.etiquette, f.prix, f.economie]).toEqual(["FORFAIT · Les deux projets", argent(23826.65), `Économie de ${argent(1174.67)}`]);
    expect([p1.etiquette, p1.prix, p1.ligne]).toEqual(["Projet 1 seul · Escalier", argent(4420.79), "Environ 3 jours de chantier"]);
    expect(p2.prix).toBe(argent(20580.53));
    expect(m.encadre.bas).toContain(`20\u00a0% à la signature (${argent(4765.33)})`);
    expect(m.encadre.bas).toContain("(forfait)");
  });
  it("tableau des choix : forfait en dernier, mis en valeur", () => {
    expect(m.choix.rangees.map((r) => [r.libelle, r.tps, r.tvq, r.ttc, r.accent])).toEqual([
      ["Projet 1 seul · Escalier", argent(192.25), argent(383.54), argent(4420.79), false],
      ["Projet 2 seul · Atelier et garde-robe", argent(895), argent(1785.53), argent(20580.53), false],
      ["Forfait · Les deux projets", argent(1036.17), argent(2067.15), argent(23826.65), true],
    ]);
  });
  it("projets et fin du document (signature en ligne, plus d'acceptation papier)", () => {
    expect(m.projets.map((p) => [p.titre, p.prixLibelle])).toEqual([
      ["Projet 1 · Escalier", "Prix du projet 1 fait seul"],
      ["Projet 2 · Atelier et garde-robe", "Prix du projet 2 fait seul"],
    ]);
    expect(m).not.toHaveProperty("acceptation");
    expect(m.signer).not.toHaveProperty("lien");
    expect(m.signer.texte).toMatch(/^Pour accepter, choisissez votre option et signez directement sous ce document/);
    expect(m.signer.etapes.map((e) => e.titre)).toEqual(["Vous signez", "Votre date est réservée", "Les travaux commencent"]);
    expect(m.signer.contact).toBe("Des questions ? Alex Admin · 418 555-0142");
    expect(m.pied).toBe("Luc Sainte-Croix · Soumission avec forfait · 4 novembre 2026");
  });
  it("jamais les avertissements internes ni l'ancien numéro", () => {
    const tout = JSON.stringify(m);
    expect(tout).not.toContain("interne");
    expect(tout).not.toContain("555-0100");
  });
});

describe("sans forfait", () => {
  it("une option : « Prix », acompte chiffré, aucune case", () => {
    const m = modeleSoumission(base({ forfait: null, structure: "SIMPLE", options: [base().options[0]] }), { identite: IDENTITE_OPERATRICE, type: "EXTERIEUR", emission: EMISSION });
    expect(m.encadre.colonnes.map((c) => c.etiquette)).toEqual(["Montant total"]);
    expect(m.choix.titre).toBe("Prix");
    expect(m.choix.note).toContain(argent(884.16)); // 20 % de 4 420,79
    expect(m.projets[0].titre).toBe("Escalier");
    expect(m.pied).toContain("Travaux extérieurs");
  });
  it("à la carte : options + « Toutes les options », taxes calculées une fois", () => {
    const m = modeleSoumission(base({ forfait: null, structure: "A_LA_CARTE" }), { identite: IDENTITE_OPERATRICE, type: "EXTERIEUR", emission: EMISSION });
    expect(m.choix.rangees.map((r) => r.libelle)).toEqual(["Option 1 · Escalier", "Option 2 · Atelier et garde-robe", "Toutes les options"]);
    expect(m.choix.rangees[2].ttc).toBe(argent(25001.31)); // 21 745 + 1 087,25 + 2 169,06
  });
  it("plan 24 : base + ajout → « Selon vos choix · à partir de » (la base seule), plus de total « toutes »", () => {
    const d = base({ forfait: null, structure: "A_LA_CARTE" });
    d.options[0].role = "BASE";
    d.options[1].role = "AJOUT";
    const m = modeleSoumission(d, { identite: IDENTITE_OPERATRICE, type: "EXTERIEUR", emission: EMISSION });
    expect(m.choix.rangees.map((r) => r.libelle)).toEqual(["Option 1 · Escalier", "Option 2 · Atelier et garde-robe", "Selon vos choix · à partir de"]);
    expect(m.choix.rangees[2].ht).toBe(argent(3845));
  });
  it("exclusives : pas de total « toutes »", () => {
    const m = modeleSoumission(base({ forfait: null, structure: "EXCLUSIVES" }), { identite: IDENTITE_OPERATRICE, type: "EXTERIEUR", emission: EMISSION });
    expect(m.choix.rangees.map((r) => r.libelle)).not.toContain("Toutes les options");
    expect(m.aNoter[0]).toMatch(/une seule des options/);
  });
});

describe("gabarit ultime (2026-11-21)", () => {
  const trois = base({
    forfait: null,
    structure: "EXCLUSIVES",
    options: [1, 2, 3].map((n) => ({ numero: n, titre: `Gamme ${n}`, description: "", etapes: ["a"], ht: 10000 * n, tps: 0, tvq: 0, ttc: 0 })),
  });
  it("aucune recommandation sans choix ; celle choisie partout (encadré, section, tableau)", () => {
    expect(modeleSoumission(trois, { identite: IDENTITE_OPERATRICE, type: "EXTERIEUR", emission: EMISSION }).encadre.colonnes.some((c) => c.recommande)).toBe(false);
    const m = modeleSoumission({ ...trois, recommandee: 2 }, { identite: IDENTITE_OPERATRICE, type: "EXTERIEUR", emission: EMISSION });
    expect(m.encadre.colonnes.map((c) => c.recommande)).toEqual([false, true, false]);
    expect(m.projets.map((p) => p.recommande)).toEqual([false, true, false]);
    expect(m.choix.rangees.map((r) => r.recommande)).toEqual([false, true, false]);
  });
  it("recommandée au choix, jamais avec un forfait", () => {
    expect(modeleSoumission({ ...trois, recommandee: 3 }, { identite: IDENTITE_OPERATRICE, type: "EXTERIEUR", emission: EMISSION }).projets.map((p) => p.recommande)).toEqual([false, false, true]);
    expect(modeleSoumission({ ...base(), recommandee: 1 }, { identite: IDENTITE_OPERATRICE, type: "EXTERIEUR", emission: EMISSION }).encadre.colonnes.some((c) => c.recommande)).toBe(false);
  });
  it("modalités 30/30/40 : phrase, montants et étapes", () => {
    const m = modeleSoumission(base({ forfait: null, structure: "SIMPLE", options: [base().options[0]], versements: [30, 30, 40] }), { identite: IDENTITE_OPERATRICE, type: "EXTERIEUR", emission: EMISSION });
    expect(m.choix.note).toBe(`Paiement : 30\u00a0% à la signature (${argent(1326.24)}), 30\u00a0% à mi-chantier (${argent(1326.24)}) et 40\u00a0% à la fin des travaux (${argent(1768.31)}).`);
    expect(m.signer.etapes[1].texte).toContain("versement de 30\u00a0%");
    expect(m.signer.etapes[2].texte).toContain("30\u00a0% à mi-chantier et 40\u00a0% à la fin des travaux");
  });
  it("options au choix : versement à la signature de chaque option, en dollars", () => {
    const m = modeleSoumission({ ...trois, recommandee: 2 }, { identite: IDENTITE_OPERATRICE, type: "EXTERIEUR", emission: EMISSION });
    expect(m.choix.note).toContain(`Option\u00a01\u00a0: ${argent(2299.5)}`);
  });
  it("note Google en vedette (réelle, avec lien) ; note basse ou absente : rien", () => {
    const avis = { note: 5, nombre: 5, lien: "https://maps.google.com/?cid=1" };
    const m = modeleSoumission(base(), { identite: IDENTITE_OPERATRICE, type: "EXTERIEUR", emission: EMISSION, avis });
    expect(m.pourquoi.avis).toEqual({ note: "5,0", titre: "Noté 5 étoiles sur 5 sur Google", sousTitre: "5 avis vérifiés · voyez-les vous-même :", lien: avis.lien });
    expect(modeleSoumission(base(), { identite: IDENTITE_OPERATRICE, type: "EXTERIEUR", emission: EMISSION, avis: { ...avis, note: 4.8 } }).pourquoi.avis?.titre).toBe("Noté 4,8 étoiles sur 5 sur Google");
    expect(modeleSoumission(base(), { identite: IDENTITE_OPERATRICE, type: "EXTERIEUR", emission: EMISSION, avis: { ...avis, note: 3.6 } }).pourquoi.avis).toBeNull();
  });
  it("garantie choisie : mention dans l'encadré", () => {
    expect(modeleSoumission(base({ garantie2ans: true }), { identite: IDENTITE_OPERATRICE, type: "EXTERIEUR", emission: EMISSION }).encadre.atouts[0]).toBe("Garantie de 2 ans sur la main-d'œuvre");
    expect(modeleSoumission(base(), { identite: IDENTITE_OPERATRICE, type: "EXTERIEUR", emission: EMISSION }).encadre.atouts.join()).not.toContain("Garantie");
  });
  it("prénom : personne seulement", () => {
    expect(prenomClient("Inès Essai")).toBe("Inès");
    expect(prenomClient("Gestion ABC inc.")).toBeNull();
    expect(prenomClient("Martin")).toBeNull();
    expect(prenomClient("")).toBeNull();
  });

  it("« Vos choix de matériaux » : absent sans planche ; en mots, groupe vide retiré", () => {
    expect(modeleSoumission(base(), { identite: IDENTITE_OPERATRICE, type: "RENOVATION_INTERIEURE", emission: EMISSION }).choixMateriaux).toEqual([]);
    const m = modeleSoumission(base({ choixMateriaux: [{ titre: "Cuisine — style moderne", lignes: [{ libelle: "Comptoir", description: "quartz blanc" }] }, { titre: "Vide", lignes: [] }] }), { identite: IDENTITE_OPERATRICE, type: "RENOVATION_INTERIEURE", emission: EMISSION });
    expect(m.choixMateriaux).toEqual([{ titre: "Cuisine — style moderne", puces: ["Comptoir : quartz blanc"] }]);
  });
});

describe("garantie personnalisée", () => {
  const opts = { identite: IDENTITE_OPERATRICE, type: "EXTERIEUR" as const, emission: EMISSION };
  it("12 mois : mention « 1 an » dans l'encadré et phrase dans la section Garantie", () => {
    const m = modeleSoumission(base({ garantie: { active: true, dureeMois: 12 } }), opts);
    expect(m.encadre.atouts).toContain("Garantie de 1 an sur la main-d'œuvre");
    expect(m.garantie).toBe("Les travaux décrits sont couverts par une garantie de 1 an sur la main-d'œuvre (défauts d'installation), à compter de la fin des travaux.");
  });
  it("texte libre : remplace la phrase générée", () => {
    const m = modeleSoumission(base({ garantie: { active: true, dureeMois: 12, texte: "Joints garantis 12 mois." } }), opts);
    expect(m.garantie).toBe("Joints garantis 12 mois.");
  });
  it("rétrocompatibilité : garantie2ans = phrase d'origine ; sans garantie = rien", () => {
    expect(modeleSoumission(base({ garantie2ans: true }), opts).garantie).toBe(PHRASE_GARANTIE);
    expect(modeleSoumission(base(), opts).garantie).toBeNull();
    expect(modeleSoumission(base({ garantie2ans: true, garantie: { active: false, dureeMois: 24 } }), opts).garantie).toBeNull();
  });
});
