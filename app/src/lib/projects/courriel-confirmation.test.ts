import { describe, expect, it } from "vitest";
import { identiteDepuis } from "@/lib/organisation/identite";
import { Calendrier } from "./calendrier";
import { construirePlan } from "./plan";
import { acompteDeLaSoumission } from "./start";
import { courrielConfirmation, lireGabaritConfirmation, textoConfirmation, type DonneesConfirmation } from "./courriel-confirmation";
import { contientMontant } from "@/lib/courriel/transactionnels";
import { contexte, detail, materiau, option, sousTraitance, tache } from "./fabrique-test";

/** Module 16 (R17–R19) — courriel de confirmation de la signature et texto d'accompagnement. */
const identite = identiteDepuis({
  raisonSociale: "1234-5678 Québec inc.", nomCommercial: "Exemple", neq: null, numeroTps: null, numeroTvq: null, licenceRbq: null, adresse: "1 rue Principale", ville: "Québec", province: "QC",
  codePostal: "G1A 1A1", telephone: "418 555-0101", telephoneSoumissions: null, courriel: "info@exemple.test", siteWeb: "exemple.test", couleurPrimaire: "#d04c6c",
  signatureCommunications: "Exemple", representant: null, piedFacture: null, conditionsPaiementJours: 30, debutExercice: "01-01",
  interacCourriel: "paiement@exemple.test", interacQuestion: "Nom de l'entreprise ?", interacReponse: "exemple",
});

/** Espaces insécables (fines ou non) de `Intl` fr-CA → espace ordinaire ; balises retirées. */
const texte = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/[  ]/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ");

const cal = new Calendrier();
// Plan avec un fournisseur, un sous-traitant, des heures et des coûts internes : rien de tout ça ne doit sortir.
const o = option(1, {
  titre: "Pavé uni — cour avant",
  jours: [["EXC"], ["PAVE"], ["PAVE"]],
  taches: [tache("EXC", [1], { heuresPersonne: 37.5 }), tache("PAVE", [2, 3], { heuresPersonne: 41.25 })],
  materiaux: [materiau("PIERRE", 15.5, { nom: "Pierre 0-3/4", vendorId: "V", vendorNom: "Carrière Secrète", prixUnitaire: 23.17, montant: 359.14 })],
  livraisons: [{ vendorId: "V", vendorNom: "Carrière Secrète", voyages: 1, tonnes: 15.5, frais: 140 }],
  detailLignes: detail([{ code: "EXC", materiaux: ["PIERRE"] }]),
  sousTraitance: [sousTraitance("arpentage", { sousTraitantId: "st", sousTraitantNom: "Arpenteur Secret", cout: 777.77 })],
});
const plan = construirePlan(contexte({ options: [o], catalogueTaches: { EXC: { nom: "Excavation", prerequisCodes: [] }, PAVE: { nom: "Pose du pavé", prerequisCodes: ["EXC"] } }, dateDebut: "2027-01-15", delaiLivraison: { V: 2 } }), cal);

const donnees = (p: Partial<DonneesConfirmation> = {}): DonneesConfirmation => ({
  prenom: "Julie", nomProjet: "Cour avant", numero: "SOU-2026-0106", typeSoumission: "EXTERIEUR", options: [o.titre],
  sousTotal: 4000, tps: 200, tvq: 399, total: 4599,
  depot: { montant: acompteDeLaSoumission({ total: 4599, aiDraft: { draft: { versements: [25, 75] } } })!, dateLimite: "2027-01-06" },
  paiement: { interacCourriel: identite.interacCourriel, interacQuestion: identite.interacQuestion, interacReponse: identite.interacReponse, chequeOrdre: identite.raisonSociale, adresse: identite.adresseComplete },
  dateDebut: plan.dateDebut, dateDebutStatut: "CONFIRMEE", dureeJoursOuvrables: plan.joursOuvrables, dateFin: plan.dateFin,
  deroulement: plan.deroulement.map((d) => d.libelle), lienSoumission: "https://crm.test/soumission/q/sig", pieceJointe: true, ...p,
});

describe("R17 / R18 — contenu du courriel de confirmation", () => {
  const { sujet, html } = courrielConfirmation(identite, donnees());
  const t = texte(html);

  it("total, taxes, dépôt exact (25 % de 4 599,00 $ = 1 149,75 $) et date limite", () => {
    expect(t).toContain("Total avant taxes 4 000,00 $");
    expect(t).toContain("TPS 200,00 $");
    expect(t).toContain("TVQ 399,00 $");
    expect(t).toContain("Total 4 599,00 $");
    expect(t).toContain("Montant du dépôt : 1 149,75 $");
    expect(t).toContain("mercredi 6 janvier 2027");
  });
  it("façons de payer : Interac (courriel, question, réponse, numéro en référence) et chèque", () => {
    expect(t).toContain("Virement Interac à paiement@exemple.test");
    expect(t).toContain("question : « Nom de l'entreprise ? », réponse : « exemple »");
    expect(t).toContain("Indiquez « SOU-2026-0106 » dans le message");
    expect(t).toContain("Chèque à l'ordre de 1234-5678 Québec inc., 1 rue Principale, Québec (Québec), G1A 1A1");
  });
  it("date de début, durée et déroulement", () => {
    expect(t).toContain("vendredi 15 janvier 2027");
    expect(t).toContain(`Durée prévue : ${plan.joursOuvrables} jours ouvrables, fin estimée le ${t.match(/fin estimée le (\w+ \d+ \w+ \d{4})/)?.[1]}`);
    expect(plan.joursOuvrables).toBe(3);
    expect(t).toContain("Déroulement Excavation Pose du pavé Travaux spécialisés");
    expect(t).toContain("Ce que vous devez préparer");
    expect(t).toContain("Votre copie signée est jointe");
    expect(sujet).toBe("Merci Julie ! Votre projet est confirmé — Exemple");
  });
  it("date à confirmer : « à confirmer — nous vous appelons d'ici 48 h »", () => {
    expect(texte(courrielConfirmation(identite, donnees({ dateDebutStatut: "A_CONFIRMER" })).html)).toContain("à confirmer : nous vous appelons d'ici 48 h");
    expect(texte(courrielConfirmation(identite, donnees({ dateDebut: null })).html)).toContain("Nous vous appelons d'ici 48 h pour fixer la date de début");
  });
  it("R19 : aucun nom de fournisseur ni de sous-traitant, aucune heure, aucun coût interne", () => {
    expect(t).not.toMatch(/Carrière Secrète|Arpenteur Secret|Pierre 0-3\/4/);
    // « d'ici 48 h » (délai de rappel) n'est pas une heure de travail : retiré avant la vérification.
    expect(t.replace("d'ici 48 h", "")).not.toMatch(/\d+([.,]\d+)?\s?(h|heures?)\b/);
    expect(t).not.toMatch(/37[.,]5|41[.,]25|23,17|359,14|777,77|140,00/);
  });
  it("sans dépôt : aucune section dépôt", () => {
    expect(texte(courrielConfirmation(identite, donnees({ depot: null })).html)).not.toContain("Montant du dépôt");
  });
  it("gabarit personnalisé : sujet et intro remplacés, variables remplies, valeurs invalides ignorées", () => {
    const g = lireGabaritConfirmation({ sujet: "Projet {projet} confirmé", intro: 42, preparer: { EXTERIEUR: ["Ranger le cabanon", 3] } });
    expect(g).toEqual({ sujet: "Projet {projet} confirmé", intro: undefined, fin: undefined, preparer: { EXTERIEUR: ["Ranger le cabanon"] } });
    const r = courrielConfirmation(identite, donnees(), g);
    expect(r.sujet).toBe("Projet Cour avant confirmé");
    expect(texte(r.html)).toContain("Ranger le cabanon");
    expect(lireGabaritConfirmation(null)).toEqual({});
  });
  it("échappe le HTML des données", () => {
    expect(courrielConfirmation(identite, donnees({ prenom: "<b>Jo</b>" })).html).toContain("&lt;b&gt;Jo&lt;/b&gt;");
  });
});

describe("R19 — texto de confirmation", () => {
  it("aucun montant", () => {
    const s = textoConfirmation(identite, "Julie");
    expect(s).toContain("Merci Julie");
    expect(contientMontant(s)).toBe(false);
  });
});
