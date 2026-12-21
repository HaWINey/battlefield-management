// Plan 18 « Porte-à-porte », ticket T1.6 : règles de classement des types de travaux (cas réels des leads de Exemple).
import { describe, expect, it } from "vitest";
import {
  CATEGORIES_DEPART,
  avecMarqueCategorie,
  classerTexte,
  codeDepuisLibelle,
  deciderParRegles,
  estCategorieManuelle,
  garderMarqueCategorie,
  lireMotsCles,
  normaliser,
  scorerTexte,
  texteDuLead,
  titreDescriptif,
} from "./categorie-regles";

const C = CATEGORIES_DEPART;
const T = "TERRASSEMENT", K = "CUISINE", B = "SALLE_DE_BAIN", A = "AUTRE_INTERIEUR";

// Textes tirés des leads existants (type structuré, description, lignes de soumission, messages reçus).
const CAS: [string, string | null][] = [
  ["Le client a un projet en pavé-uni. Type de travaux : Remplacement Matériau : Pavé uni Quelles sont les dimensions ? : Moins de 150 pi2", T],
  ["murets", T],
  ["Faire des marches avant et stabiliser une boîte à fleurs", T],
  ["Réparation muret en béton, bungalow, début dans 3-4 semaines", T],
  ["Refaire l'entrée de la résidence", T],
  ["Redressement patio", T],
  ["Redressement de pavé", T],
  ["Redressement de pavé Ajout de marche 182 de large sur 23 de long sur 18 de haut en pouce", T],
  ["Client a un bloc appartement et veut remettre son driveway a niveau en 0 3/4", T],
  ["Option 1 — Remise à niveau deux sections de pavé ; Option 2 — Nettoyage pavé arrière + polymère", T],
  ["Option 1 — Démantèlement et débarras deck existant ; Option 3 — Débarras ancien pavé, excavation", T],
  ["Option 1 — Remise à niveau bordure asphalte ; Option 2 — Remise à niveau perron en pavé", T],
  ["Option 1 — Réfection muret 18 pi × 3 pi haute ; Option 3 — Chemin en pavé 4 pi × 10 pi", T],
  ["Oui j'aimerais réaliser un projet d'interlock", T],
  ["Terrassement et aménagement paysager de la cour arrière, tourbe et haie de cèdres", T],
  ["Asphaltage de l'entrée de garage", T],
  ["Installation d'un drain français et excavation autour de la fondation", T],
  ["Aménagement autour de la piscine creusée", T],
  ["Cuisine", K],
  ["Veux refaire sa cuisine d'ici 1 à 2 mois", K],
  ["Rénovation d'îlot central de cuisine", K],
  ["Cuisine Repeinturer armoire Nouveau comptoir", K],
  ["Changer les dessus de comptoir. Refaire le garde manger et agrandir un ilot.", K],
  ["Agrandissement de cuisine avec armoires et peinture", K],
  ["Refacing de 30 porte de cuisine", K],
  ["Refinir comptoirs de cuisine", K],
  ["quelle pièce voulez-vous transformer? : cuisine — quand voulez-vous commencer? : dès_que_possible", K],
  ["Salle de bain", B],
  ["Rénovation de salle de bain", B],
  ["Remplacement de mur de douche en PVC", B],
  ["salle de bain 411", B],
  ["quelle pièce voulez-vous transformer? : salle_de_bain — quand voulez-vous commencer? : j'explore", B],
  ["Voir s'il faut refaire le mur de la douche ou juste faire les joints du bain", B],
  ["Remplacer la vanité et la toilette", B],
  ["Rénovation de sous-sol", A],
  ["Aménagement complet du sous-sol", A],
  ["Salon / pièces de vie", A],
  ["Plusieurs pièces ou autre", A],
  ["quelle pièce voulez-vous transformer? : plusieurs_pièces_ou_autre — quand voulez-vous commencer? : d'ici_6_mois", A],
  ["Changer le plancher flottant du salon et peinturer les murs", A],
  ["Porte rouge", A],
  // Ambigus : égalité → IA.
  ["Cuisine + Salle de bain", null],
  ["Rénovation complète cuisine et salle de bain", null],
  ["Refaire muret logement sous-sol immeuble", null],
  // Rien de reconnaissable → IA (ou non classé).
  ["construction", null],
  ["Bonjour , j'ai pas encore décidé vous reviens cette semaine . Merci", null],
  ["Ville : Vaudreuil-Dorion — Bonjour, Petite précision: ce n'est pas une demande de soumission.", null],
  ["", null],
];

describe("classerTexte (cas réels)", () => {
  it(`au moins 30 cas réels`, () => expect(CAS.length).toBeGreaterThanOrEqual(30));
  it.each(CAS)("%s → %s", (texte, attendu) => {
    expect(classerTexte(texte, C)).toBe(attendu);
  });
});

describe("règles", () => {
  it("normalise accents, ponctuation et casse", () => {
    expect(normaliser("Pavé-Uni, l'Entrée À ÎLOT")).toBe("pave uni l entree a ilot");
  });
  it("une expression consomme ses mots : « porte d'entrée » n'est pas l'entrée asphaltée, « salle de bain » ne compte pas « bain »", () => {
    expect(classerTexte("Changer la porte d'entrée", C)).toBe(A);
    expect(scorerTexte("salle de bain et bain podium", C).scores[B]).toBe(2);
  });
  it("« porte-à-porte » n'est pas une porte", () => {
    expect(classerTexte("Lead porte-à-porte : refaire le pavé uni", C)).toBe(T);
    expect(classerTexte("porte-à-porte", C)).toBeNull();
  });
  it("égalité = ambigu", () => {
    const r = scorerTexte("cuisine et salle de bain", C);
    expect(r.ambigu).toBe(true);
    expect(r.code).toBeNull();
  });
  it("types désactivés absents de la liste : jamais choisis", () => {
    expect(classerTexte("pavé uni", C.filter((c) => c.code !== T))).toBeNull();
  });
  it("mots-clés saisis : virgules ou lignes, normalisés, sans doublon", () => {
    expect(lireMotsCles("Pavé uni, pave uni\nToiture ; x")).toEqual(["pave uni", "toiture"]);
  });
  it("code d'un nouveau type", () => {
    expect(codeDepuisLibelle("Toiture & soffites")).toBe("TOITURE_SOFFITES");
  });
  it("couleurs hex et pictogramme sur chaque type de départ", () => {
    for (const c of C) {
      expect(c.couleur).toMatch(/^#[0-9a-f]{6}$/);
      expect(c.icone).toBeTruthy();
      expect(c.motsCles.every((m) => m === normaliser(m))).toBe(true);
    }
  });
});

describe("texte d'un lead", () => {
  it("un titre qui n'est qu'un nom est ignoré (« Julie Tourbe »)", () => {
    expect(titreDescriptif("Julie Tourbe")).toBeNull();
    expect(titreDescriptif("Maison neuve (1 à 3 logements) — 760 Rue de l'Empennage")).not.toBeNull();
    expect(deciderParRegles({ title: "Julie Tourbe" }, C)).toEqual({ code: null, aTrancher: false, trouves: {} });
  });
  it("qualificationData : seulement les champs du projet (pas l'adresse)", () => {
    const t = texteDuLead({ qualificationData: { type_projet: "construction - muret", adresse: "12 rue du Gazon", bbCursorMs: 1 } });
    expect(t).toBe("construction - muret");
  });
  it("type structuré net d'abord, puis tout le texte ; texte sans mot-clé = à trancher par l'IA", () => {
    expect(deciderParRegles({ typeTravaux: "Salle de bain", description: "cuisine, comptoir, armoires" }, C).code).toBe(B);
    expect(deciderParRegles({ typeTravaux: "Cuisine + Salle de bain", lignesSoumission: ["Comptoir de quartz"] }, C).code).toBe(K);
    expect(deciderParRegles({ description: "Entretien d'immeuble résidentiel" }, C)).toMatchObject({ code: null, aTrancher: true });
    expect(deciderParRegles({ messagesRecus: ["Nous serions intéressés par les travaux du muret."] }, C).code).toBe(T);
  });
});

describe("type choisi à la main", () => {
  it("marque posée, retirée, et gardée par la structuration", () => {
    const d = avecMarqueCategorie({ version: 1, methode: "ia" }, true);
    expect(estCategorieManuelle(d)).toBe(true);
    expect(estCategorieManuelle(avecMarqueCategorie(d, false))).toBe(false);
    expect(estCategorieManuelle(garderMarqueCategorie(d, { version: 1, methode: "texte" }))).toBe(true);
    expect(estCategorieManuelle(garderMarqueCategorie(d, null))).toBe(true);
    expect(garderMarqueCategorie({}, null)).toBeNull();
    expect(estCategorieManuelle(null)).toBe(false);
  });
});
