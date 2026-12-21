/** Phase 3 du spec VID : type fiable (table explicite + ordre), délais, textes modifiables sans montant. */
import { describe, expect, it } from "vitest";
import { contientMontant } from "@/lib/courriel/transactionnels";
import {
  MESSAGES_DEFAUT,
  borneJoursApres,
  cleAutoLead,
  erreurMessage,
  lireMessages,
  lireVideotheque,
  remplirMessage,
  typeDeCategorie,
  typeExplique,
} from "./modele";
import { textesVideo } from "./textes";

describe("type de projet (table explicite et ordre de décision)", () => {
  it("terrassement, excavation, pavé, muret, drainage, asphalte, paysager → EXTERIEUR", () => {
    for (const code of ["TERRASSEMENT", "EXCAVATION", "PAVE_UNI", "PAVÉ", "MURET", "DRAINAGE", "ASPHALTE", "AMENAGEMENT_PAYSAGER"]) expect(typeDeCategorie(code), code).toBe("EXTERIEUR");
    for (const code of ["CUISINE", "SALLE_DE_BAIN", "AUTRE_INTERIEUR"]) expect(typeDeCategorie(code), code).toBe("INTERIEUR");
    expect(typeDeCategorie("PEINTURE")).toBeNull();
    expect(typeDeCategorie(null)).toBeNull();
  });
  it("ordre : type imposé > soumission > secteur > catégorie du lead > inconnu", () => {
    expect(typeExplique({ typeForce: "INTERIEUR", typeSoumission: "EXTERIEUR", secteur: "PAVAGE", categorieCode: "TERRASSEMENT" }).type).toBe("INTERIEUR");
    expect(typeExplique({ typeSoumission: "EXTERIEUR", categorieCode: "CUISINE" }).type).toBe("EXTERIEUR");
    expect(typeExplique({ secteur: "EXCAVATION", categorieCode: "CUISINE" }).type).toBe("EXTERIEUR");
    expect(typeExplique({ secteur: "CONSTRUCTION", categorieCode: "TERRASSEMENT" }).type).toBe("EXTERIEUR");
    expect(typeExplique({ typeForce: "n'importe quoi", categorieCode: "CUISINE" }).type).toBe("INTERIEUR");
    expect(typeExplique({ secteur: "AUTRE" })).toEqual({ type: null, raison: expect.stringContaining("par défaut") });
  });
});

describe("délais et clés", () => {
  it("après les travaux : 0 à 7 jours ouvrables, défaut 1", () => {
    expect(borneJoursApres(undefined)).toBe(1);
    expect(borneJoursApres(0)).toBe(0);
    expect(borneJoursApres(12)).toBe(7);
    expect(borneJoursApres(-3)).toBe(0);
    expect(lireVideotheque(JSON.stringify({ cases: {} })).joursApresFin).toBe(1);
    expect(lireVideotheque(JSON.stringify({ cases: {}, joursApresFin: 4 })).joursApresFin).toBe(4);
  });
  it("une clé par lead pour la vidéo avant la rencontre", () => {
    expect(cleAutoLead("L1", "AVANT_RENCONTRE")).toBe("lead:L1:AVANT_RENCONTRE");
  });
});

describe("textes modifiables", () => {
  it("refuse un montant, un texte sans {lien}, vide ou trop long", () => {
    expect(erreurMessage("Bonjour {prenom}, c'est 500 $ : {lien}", contientMontant)).toMatch(/montant/);
    expect(erreurMessage("Bonjour, à partir de 2000 dollars {lien}", contientMontant)).toMatch(/montant/);
    expect(erreurMessage("Bonjour {prenom} $ {lien}", contientMontant)).toMatch(/montant/);
    expect(erreurMessage("Bonjour {prenom}", contientMontant)).toMatch(/\{lien\}/);
    expect(erreurMessage("   ", contientMontant)).toMatch(/vide/);
    expect(erreurMessage(`{lien} ${"x".repeat(500)}`, contientMontant)).toMatch(/long/);
    expect(erreurMessage(MESSAGES_DEFAUT.AVANT_TRAVAUX, contientMontant)).toBeNull();
    expect(erreurMessage(MESSAGES_DEFAUT.APRES_TRAVAUX, contientMontant)).toBeNull();
  });
  it("relit les textes enregistrés, défaut pour ce qui manque ou est invalide", () => {
    expect(lireMessages(null)).toEqual(MESSAGES_DEFAUT);
    expect(lireMessages(JSON.stringify({ AVANT_TRAVAUX: "Salut {lien}", APRES_TRAVAUX: "sans lien" }))).toEqual({ AVANT_TRAVAUX: "Salut {lien}", APRES_TRAVAUX: MESSAGES_DEFAUT.APRES_TRAVAUX });
  });
  it("remplit le gabarit, avec ou sans prénom", () => {
    expect(remplirMessage(MESSAGES_DEFAUT.AVANT_TRAVAUX, { prenom: "Julie", lien: "https://x/v", signature: "Exemple" })).toBe(
      "Bonjour Julie, vos travaux commencent bientôt. Voici une courte vidéo pour savoir comment ça va se passer et comment vous préparer : https://x/v Exemple",
    );
    expect(remplirMessage(MESSAGES_DEFAUT.APRES_TRAVAUX, { prenom: "", lien: "https://x/v", signature: "Exemple" })).toMatch(/^Bonjour, merci encore/);
  });
  it("texto et courriel des vidéos de projet : texte du spec, objet « Votre projet avec … », image cliquable", () => {
    const t = textesVideo({ nom: "Exemple Construction", signature: "Exemple" }, "APRES_TRAVAUX", { prenom: "Marc", titre: "Après vos travaux", lien: "https://x/v", poster: "https://x/p" }, MESSAGES_DEFAUT);
    expect(t.sms).toBe("Bonjour Marc, merci encore de votre confiance. Voici une courte vidéo avec nos conseils d'entretien et la suite : https://x/v Exemple");
    expect(t.sujet).toBe("Votre projet avec Exemple Construction");
    expect(t.html).toContain('<a href="https://x/v"><img src="https://x/p"');
    expect(t.html).not.toMatch(/\$/);
  });
  it("« avant la rencontre » garde son texte d'origine", () => {
    const sans = textesVideo({ nom: "Exemple Construction", signature: "Exemple" }, "AVANT_RENCONTRE", { prenom: "Marc", titre: "T", lien: "https://x/v" });
    const avec = textesVideo({ nom: "Exemple Construction", signature: "Exemple" }, "AVANT_RENCONTRE", { prenom: "Marc", titre: "T", lien: "https://x/v" }, MESSAGES_DEFAUT);
    expect(avec).toEqual(sans);
  });
});
