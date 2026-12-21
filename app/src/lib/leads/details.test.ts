import { describe, expect, it } from "vitest";
import {
  completerDepuisQualification,
  detailsEnTexte,
  detailsPourAffichage,
  empreinteTexte,
  extraireDeterministe,
  humaniser,
  lireDetails,
  nettoyerDetailsIa,
  nombresPresents,
  resumeCompact,
} from "./details";

// Exemples INVENTÉS (aucune donnée réelle).
const T = new Date("2026-11-20T15:00:00Z");

describe("formulaire du site", () => {
  const message = [
    "Intention : CHAUDE",
    "Services : Cuisine + Salle de bain",
    "Budget : 30 000 $ à 60 000 $",
    "Début souhaité : D'ici 3 mois",
    "Étape : Je compare des soumissions",
    "Propriétaire : Oui",
    "Propriété : Maison unifamiliale",
    "Ville : Sainte-Foy",
    "Détails : Refaire la cuisine au complet, plus de rangement.",
    "Aussi la salle de bain du 2e : douche plus grande.",
  ].join("\n");

  it("chaque réponse va dans son champ, Détails garde toutes ses lignes", () => {
    const { details, iaUtile } = extraireDeterministe({ source: "WEB", description: message, qualificationData: {} }, T);
    expect(iaUtile).toBe(false);
    expect(details).toMatchObject({
      methode: "formulaire",
      origine: "site",
      typeTravaux: "Cuisine + Salle de bain",
      budget: "30 000 $ à 60 000 $",
      echeance: "D'ici 3 mois",
      etape: "Je compare des soumissions",
      intention: "CHAUDE",
      proprietaire: "Oui",
      typePropriete: "Maison unifamiliale",
      ville: "Sainte-Foy",
      provenance: "Formulaire du site web",
    });
    expect(details?.resume).toBe("Refaire la cuisine au complet, plus de rangement.\nAussi la salle de bain du 2e : douche plus grande.");
    expect(details?.empreinte).toBe(empreinteTexte(message));
  });

  it("« Non précisé » est ignoré", () => {
    const { details } = extraireDeterministe({ source: "WEB", description: "Services : Cuisine\nBudget : Non précisé" }, T);
    expect(details?.budget).toBeUndefined();
  });

  it("visualiseur : liens photo avant / rendu, sortis du résumé", () => {
    const m = "Services : Cuisine\nVille : Lévis\nPropriétaire : Oui\nDétails : Visualiseur IA. Style Bois chaleureux.\nPhoto avant : https://exemple.test/a.jpg?s=1\nRendu IA : https://exemple.test/b.jpg?s=2";
    const { details } = extraireDeterministe({ source: "VISUALISEUR_IA", description: m, qualificationData: { origine: "visualiseur-ia" } }, T);
    expect(details?.origine).toBe("visualiseur");
    expect(details?.resume).toBe("Visualiseur IA. Style Bois chaleureux.");
    expect(details?.liens).toEqual([
      { libelle: "Photo avant", url: "https://exemple.test/a.jpg?s=1" },
      { libelle: "Rendu IA", url: "https://exemple.test/b.jpg?s=2" },
    ]);
  });

  it("ancien formulaire « Ville : X — Budget : Y — texte »", () => {
    const { details } = extraireDeterministe({ source: "WEB", description: "Ville : Beauport — Budget : 15 000 $ – 30 000 $ — Refaire le patio arrière." }, T);
    expect(details).toMatchObject({ ville: "Beauport", budget: "15 000 $ – 30 000 $", resume: "Refaire le patio arrière." });
  });

  it("ancien formulaire avec un long message libre : IA utile (type de travaux, sollicitation)", () => {
    const r = extraireDeterministe({ source: "WEB", description: `Ville : Québec — ${"Bonjour, nous offrons un service de référencement pour votre site web. ".repeat(3)}` }, T);
    expect(r.iaUtile).toBe(true);
    expect(r.details?.ville).toBe("Québec");
  });
});

describe("Meta Lead Ads", () => {
  const qd = {
    meta_leadgen_id: "999000111",
    meta_platform: "ig",
    meta_campaign_name: "Campagne test — Cuisine",
    meta_ad_name: "Pub carrousel — v2",
    meta_reponses: {
      "quelle_pièce_voulez-vous_transformer?": "salle_de_bain",
      "quand_voulez-vous_commencer?": "d'ici_3_mois",
      "quel_est_votre_budget_approximatif?": "moins_de_20_000_$",
      is_qualified: "true",
      "avez-vous_des_photos?": "oui",
    },
  };
  const brut = "quelle pièce voulez-vous transformer? : salle_de_bain — is qualified : true — Campagne : Campagne test — Cuisine";

  it("questions personnalisées → champs, valeurs lisibles", () => {
    const { details, iaUtile } = extraireDeterministe({ source: "PUBLICITE", description: brut, qualificationData: qd }, T);
    expect(iaUtile).toBe(false);
    expect(details).toMatchObject({
      origine: "meta",
      typeTravaux: "Salle de bain",
      echeance: "D'ici 3 mois",
      budget: "Moins de 20 000 $",
      qualifieFormulaire: true,
      provenance: "Publicité Instagram (formulaire Meta)",
      campagne: "Campagne test — Cuisine",
      publicite: "Pub carrousel — v2",
    });
    expect(details?.reponses).toEqual([{ question: "Avez-vous des photos?", reponse: "Oui" }]);
  });

  it("humaniser", () => {
    expect(humaniser("j'explore_pour_l'instant")).toBe("J'explore pour l'instant");
    expect(humaniser("plus_de_50_000_$")).toBe("Plus de 50 000 $");
  });
});

describe("SoumissionRénovation et scan", () => {
  it("clés du scan (qualificationDepuisScan) → champs", () => {
    const qd = {
      origine: "import_soumission_renovation",
      type_projet: "Rénovation de sous-sol",
      details: "Finir le sous-sol : gypse, plancher flottant.",
      budget_approximatif: "10 000 $ - 15 000 $",
      echeancier: "Dans 1 à 3 mois",
      type_propriete: "Bungalow",
      statut_client: "Propriétaire (occupant)",
      disponibilite: "Le soir",
      plateforme: "SoumissionRénovation",
      reference_externe: "1234567",
      cout_lead: 30.5,
      autres: [{ label: "Pièces jointes", valeur: "2 fichier(s)" }],
    };
    const { details } = extraireDeterministe({ source: "SOUMISSION_RENOVATION", description: "…", qualificationData: qd, city: "Charlesbourg", address: "12 rue Inventée" }, T);
    expect(details).toMatchObject({
      origine: "soumission_renovation",
      typeTravaux: "Rénovation de sous-sol",
      budget: "10 000 $ - 15 000 $",
      echeance: "Dans 1 à 3 mois",
      typePropriete: "Bungalow",
      proprietaire: "Propriétaire (occupant)",
      disponibilites: "Le soir",
      reference: "1234567",
      coutLead: 30.5,
      adresse: "12 rue Inventée",
      ville: "Charlesbourg",
      provenance: "SoumissionRénovation (lead acheté)",
    });
    expect(details?.reponses).toEqual([{ question: "Pièces jointes", reponse: "2 fichier(s)" }]);
  });
});

describe("guides, messagerie, texte libre", () => {
  it("guide gratuit", () => {
    const qd = { origine: "guide-site", type_projet: "Guide Salle de bain", echeancier: "D'ici 6 mois", code_postal: "G1A 1A1", hors_zone: true, source_detail: "Site — Guide Salle de bain" };
    const { details } = extraireDeterministe({ source: "WEB", description: "Source : Site — Guide Salle de bain", qualificationData: qd }, T);
    expect(details).toMatchObject({ origine: "guide", typeTravaux: "Salle de bain", echeance: "D'ici 6 mois", horsZone: true, codePostal: "G1A 1A1" });
  });

  it("agent de messagerie", () => {
    const qd = { origine: "agent_ia_chatbotx", type_projet: "Pavé uni", ville: "Lévis", echeancier: "Printemps", proprietaire: "oui", message: "Redresser l'entrée", canal: "Instagram" };
    const { details } = extraireDeterministe({ source: "RESEAU_SOCIAL", description: "Projet : Pavé uni", qualificationData: qd }, T);
    expect(details).toMatchObject({ origine: "messagerie", typeTravaux: "Pavé uni", resume: "Redresser l'entrée", provenance: "Messagerie Instagram (agent IA)" });
  });

  it("texte court : repris tel quel, pas d'IA", () => {
    const { details, iaUtile } = extraireDeterministe({ source: "REFERENCE", description: "Redressement de patio" }, T);
    expect(iaUtile).toBe(false);
    expect(details).toMatchObject({ methode: "texte", resume: "Redressement de patio", provenance: "Référence" });
  });

  it("texte long : IA utile ; préfixe [via Claude] retiré", () => {
    const long = "[via Claude] " + "Le client veut refaire sa toiture et ses gouttières avant l'hiver, il a un budget d'environ 12 000 $. ".repeat(2);
    const { details, iaUtile } = extraireDeterministe({ source: "AUTRE", description: long }, T);
    expect(iaUtile).toBe(true);
    expect(details?.resume?.startsWith("Le client veut")).toBe(true);
  });

  it("signal de permis : rien", () => {
    expect(extraireDeterministe({ source: "AUTRE", description: "Signal : permis de la Ville n° X" }, T)).toEqual({ details: null, iaUtile: false });
  });
});

describe("réponse de l'IA", () => {
  const source = "Bonjour, je voudrais refaire ma salle de bain au printemps, budget autour de 25 000$. Écrivez-moi par courriel svp, pas d'appel.";

  it("garde les champs dits, retire un montant inventé et les clés inconnues", () => {
    const d = nettoyerDetailsIa(
      { typeTravaux: "Rénovation de salle de bain", budget: "25 000 $", echeance: "Au printemps", contactPrefere: "Courriel seulement", adresse: "45 rue des Érables", resume: "Refaire la salle de bain.", pirate: "x", sollicitation: false },
      source,
      null,
      T,
    );
    expect(d).toMatchObject({ methode: "ia", typeTravaux: "Rénovation de salle de bain", budget: "25 000 $", echeance: "Au printemps", contactPrefere: "Courriel seulement" });
    expect(d.adresse).toBeUndefined(); // « 45 » absent du texte : jugé inventé
    expect((d as unknown as Record<string, unknown>).pirate).toBeUndefined();
    expect(d.sollicitation).toBeUndefined();
  });

  it("ne remplace pas un champ déjà lu ; le résumé de l'IA remplace le texte brut", () => {
    const deja = extraireDeterministe({ source: "EMAIL", description: source, city: "Québec" }, T).details;
    const d = nettoyerDetailsIa({ ville: "Montréal", resume: "Salle de bain au printemps." }, source, deja, T);
    expect(d.ville).toBe("Québec");
    expect(d.resume).toBe("Salle de bain au printemps.");
  });

  it("sollicitation signalée", () => {
    expect(nettoyerDetailsIa({ sollicitation: true }, "Offre SEO", null, T).sollicitation).toBe(true);
  });

  it("nombresPresents", () => {
    expect(nombresPresents("25 000 $", "budget 25000$")).toBe(true);
    expect(nombresPresents("25 k$", "budget 25 000 $")).toBe(true);
    expect(nombresPresents("40 000 $", "budget 25 000 $")).toBe(false);
    expect(nombresPresents("Au printemps", "x")).toBe(true);
  });
});

describe("affichage", () => {
  it("lireDetails refuse une version inconnue", () => {
    expect(lireDetails({ version: 99, methode: "ia" })).toBeNull();
    expect(lireDetails(null)).toBeNull();
  });

  it("calcul à la volée quand rien n'est rangé, complété par la conversation", () => {
    const d = detailsPourAffichage({ source: "WEB", description: "Services : Cuisine\nVille : Lévis", qualificationData: { budget_approximatif: "environ_20_000_$" } }, T);
    expect(d?.budget).toBe("Environ 20 000 $");
    expect(resumeCompact(d)).toBe("Cuisine · Environ 20 000 $");
  });

  it("completerDepuisQualification ne remplace rien d'existant", () => {
    const d = completerDepuisQualification({ version: 1, methode: "formulaire", origine: "site", budget: "B", empreinte: "x", genereLe: "" }, { budget_approximatif: "autre", echeancier: "été" });
    expect(d.budget).toBe("B");
    expect(d.echeance).toBe("Été");
  });

  it("detailsEnTexte et resumeCompact", () => {
    const d = { version: 1, methode: "ia" as const, origine: "courriel", typeTravaux: "Toiture", resume: "Refaire la toiture.", empreinte: "x", genereLe: "" };
    expect(resumeCompact(d)).toBe("Toiture");
    expect(detailsEnTexte(d)).toBe("Travaux : Toiture\nProjet : Refaire la toiture.");
    expect(resumeCompact({ ...d, typeTravaux: undefined })).toBe("Refaire la toiture.");
    expect(resumeCompact(null)).toBeNull();
  });
});
