import { describe, expect, it } from "vitest";
import { champsDepuisFormulaire, lireDemandeSite, premierMessage, questionFinale, servicesEnMots } from "./premier-message";
import { CHAINES_OPERATRICE, IDENTITE_FICTIVE, IDENTITE_OPERATRICE } from "./organisation/identites.test.data";

const SITE_CHAUDE = [
  "Intention : CHAUDE",
  "Services : Cuisine + Terrassement",
  "Budget : 30 000 $ à 60 000 $",
  "Début souhaité : D'ici 3 mois",
  "Étape : Je compare des soumissions",
  "Propriétaire : Oui",
  "Propriété : Maison unifamiliale",
  "Ville : Lévis",
  "Détails : Cuisine à refaire.",
].join("\n");

describe("lireDemandeSite", () => {
  it("lit le message structuré du formulaire 2 étapes", () => {
    expect(lireDemandeSite(SITE_CHAUDE)).toEqual({
      intention: "CHAUDE",
      services: ["Cuisine", "Terrassement"],
      debut: "D'ici 3 mois",
      ville: "Lévis",
      budget: "30 000 $ à 60 000 $",
      etape: "Je compare des soumissions",
      proprietaire: "Oui",
      propriete: "Maison unifamiliale",
      details: "Cuisine à refaire.",
    });
  });
  it("null pour un message libre ou vide", () => {
    expect(lireDemandeSite("Ville : Lévis | Budget : 15 000 $")).toBeNull();
    expect(lireDemandeSite("")).toBeNull();
    expect(lireDemandeSite(null)).toBeNull();
  });
});

describe("servicesEnMots", () => {
  it("1, 2 ou 3 services", () => {
    expect(servicesEnMots(["Cuisine"])).toBe("votre cuisine");
    expect(servicesEnMots(["Cuisine", "Terrassement"])).toBe("votre cuisine et votre projet de pavé ou d'aménagement");
    expect(servicesEnMots(["Cuisine", "Salle de bain", "Terrassement"])).toBe(
      "votre cuisine, votre salle de bain et votre projet de pavé ou d'aménagement",
    );
  });
});

describe("services ajoutés au formulaire le 2026-11-10", () => {
  it("sous-sol, salon et autre rénovation ont leurs mots", () => {
    expect(servicesEnMots(["Sous-sol"])).toBe("votre sous-sol");
    expect(servicesEnMots(["Salon / pièces de vie", "Autre rénovation"])).toBe("votre salon et vos pièces de vie et votre projet de rénovation");
  });
  it("sous-sol seul : question propre au sous-sol", () => {
    expect(questionFinale(["Sous-sol"], "CHAUDE")).toContain("votre sous-sol");
    expect(questionFinale(["Sous-sol"], "FROIDE")).toContain("sous-sol");
  });
});

describe("premierMessage", () => {
  it("formulaire du site, intention chaude : reprend services, ville, début et propose une visite", () => {
    expect(premierMessage(IDENTITE_OPERATRICE, "Julie", "Rénovation de cuisine + Terrassement", SITE_CHAUDE)).toBe(
      "Bonjour Julie! 😊 C'est Alex de Exemple Construction. Merci pour votre demande pour votre cuisine et votre projet de pavé ou d'aménagement à Lévis! J'ai bien noté que vous aimeriez commencer d'ici 3 mois. Quel moment vous conviendrait pour qu'on passe voir le tout chez vous?",
    );
  });
  it("intention froide, « je m'informe » : pas de date, pas de visite poussée", () => {
    const msg = "Intention : FROIDE\nServices : Salle de bain\nDébut souhaité : Je m'informe pour l'instant\nVille : Québec";
    expect(premierMessage(IDENTITE_OPERATRICE, "Marc", "Rénovation de salle de bain", msg)).toBe(
      "Bonjour Marc! 😊 C'est Alex de Exemple Construction. Merci pour votre demande pour votre salle de bain à Québec! Qu'est-ce que vous aimeriez changer dans votre salle de bain?",
    );
  });
  it("une seule cuisine, intention tiède : visite pour prendre les mesures", () => {
    const msg = "Intention : TIÈDE\nServices : Cuisine\nVille : Lévis";
    expect(premierMessage(IDENTITE_OPERATRICE, "Anne", null, msg)).toBe(
      "Bonjour Anne! 😊 C'est Alex de Exemple Construction. Merci pour votre demande pour votre cuisine à Lévis! Quel moment vous conviendrait pour qu'on passe voir votre cuisine et prendre les mesures?",
    );
  });
  it("pavé seul : demande restauration ou neuf, puis la visite du terrain", () => {
    const msg = "Intention : CHAUDE\nServices : Terrassement\nDébut souhaité : Le plus tôt possible\nVille : Saint-Nicolas";
    expect(premierMessage(IDENTITE_OPERATRICE, "Paul", "Terrassement", msg)).toBe(
      "Bonjour Paul! 😊 C'est Alex de Exemple Construction. Merci pour votre demande pour votre projet de pavé ou d'aménagement à Saint-Nicolas! J'ai bien noté que vous aimeriez commencer le plus tôt possible. Quel moment vous conviendrait pour qu'on passe voir votre terrain?",
    );
  });
  it("pavé seul, intention froide : restauration ou projet neuf", () => {
    const msg = "Intention : FROIDE\nServices : Terrassement";
    expect(premierMessage(IDENTITE_OPERATRICE, "", null, msg)).toContain("Est-ce pour redonner vie à un pavé existant ou pour un projet neuf?");
  });
  it("une seule question par texto (règle d'Jean)", () => {
    for (const services of ["Cuisine", "Salle de bain", "Terrassement", "Cuisine + Terrassement"])
      for (const intention of ["CHAUDE", "TIÈDE", "FROIDE"]) {
        const msg = `Intention : ${intention}\nServices : ${services}\nDébut souhaité : D'ici 3 mois\nVille : Lévis`;
        expect(premierMessage(IDENTITE_OPERATRICE, "Léa", null, msg).split("?").length - 1).toBe(1);
      }
  });
  it("plusieurs services, intention froide : demande par quoi commencer", () => {
    const msg = "Intention : FROIDE\nServices : Cuisine + Salle de bain";
    expect(premierMessage(IDENTITE_OPERATRICE, "", null, msg)).toContain("Par quel projet aimeriez-vous commencer?");
  });
  it("jamais de prix dans le texto, même si le budget est fourni", () => {
    expect(premierMessage(IDENTITE_OPERATRICE, "Julie", null, SITE_CHAUDE)).not.toMatch(/\$|\d{2} ?000/);
  });
  it("anciens comportements inchangés (Meta, message libre, rien)", () => {
    expect(premierMessage(IDENTITE_OPERATRICE, "Luc", "Terrassement", null)).toContain("« Terrassement »");
    expect(premierMessage(IDENTITE_OPERATRICE, "", null, "Allo")).toContain("quel genre de projet");
    expect(premierMessage(IDENTITE_OPERATRICE, "", null, null)).toContain("C'est quoi votre idée?");
  });
});

describe("champsDepuisFormulaire", () => {
  it("pré-remplit la fiche et les champs d'Jean", () => {
    expect(champsDepuisFormulaire(SITE_CHAUDE)).toEqual({
      city: "Lévis",
      qualificationScore: 80,
      qualificationData: {
        services: ["Cuisine", "Terrassement"],
        residentiel_commercial: "résidentiel",
        intention: "CHAUDE",
        budget_approximatif: "30 000 $ à 60 000 $",
        echeancier: "D'ici 3 mois",
        proprietaire_terrain: "Oui",
        etape_projet: "Je compare des soumissions",
        type_propriete: "Maison unifamiliale",
        ville: "Lévis",
        details: "Cuisine à refaire.",
      },
    });
  });
  it("ignore les réponses laissées vides", () => {
    const msg = "Intention : TIÈDE\nServices : Salle de bain\nBudget : Non précisé\nVille : ";
    const r = champsDepuisFormulaire(msg)!;
    expect(r.city).toBeNull();
    expect(r.qualificationScore).toBe(50);
    expect(r.qualificationData).not.toHaveProperty("budget_approximatif");
    expect(r.qualificationData).not.toHaveProperty("ville");
  });
  it("null hors formulaire du site (Meta, message libre)", () => {
    expect(champsDepuisFormulaire("Allo")).toBeNull();
    expect(champsDepuisFormulaire(null)).toBeNull();
  });
});

describe("premier message avec une autre entreprise (Toitures Test)", () => {
  it("nomme l'entreprise de l'identité et aucune valeur de Exemple", () => {
    for (const m of [premierMessage(IDENTITE_FICTIVE, "Julie", "Rénovation de cuisine", SITE_CHAUDE), premierMessage(IDENTITE_FICTIVE, "", null, null)]) {
      expect(m).toContain("C'est Paule de Toitures Test.");
      for (const c of CHAINES_OPERATRICE) expect(m).not.toContain(c);
    }
  });
});

describe("premier texto d'un lead Facebook (Lead Ads, 2026-11-22)", () => {
  it("ne redemande ni la pièce ni le délai, parle du Programme vitrine si la pub le présentait, une seule question", () => {
    const t = premierMessage(IDENTITE_OPERATRICE, "Annie", "cuisine", "quelle pièce : cuisine", { leadAds: true, vitrine: true });
    expect(t).toContain("Bonjour Annie!");
    expect(t).toContain("votre cuisine");
    expect(t).toContain("Programme vitrine");
    expect(t).not.toMatch(/quel genre de projet/i);
    expect(t.split("?").length - 1).toBe(1);
    expect(t).not.toMatch(/\$/);
  });

  it("sans pub vitrine ni pièce connue : demande quelles pièces", () => {
    const t = premierMessage(IDENTITE_OPERATRICE, "Marco", "plusieurs pièces ou autre", null, { leadAds: true, vitrine: false });
    expect(t).not.toContain("vitrine");
    expect(t).toContain("Quelles pièces");
  });
});
