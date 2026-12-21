import { describe, expect, it } from "vitest";
import {
  acompteEncadre, avertissementConcordance, dureesOptions, erreurDebutProbable, etendueEcheancier, libelleDuree, montantEncadre, proposerEcheancierOption, resumeDuree, validiteEncadre,
} from "./soumission-echeancier";

describe("durée", () => {
  it("lit mainOeuvre.jours ; absent / invalide → null (pas de donnée, pas de durée)", () => {
    expect(dureesOptions([{ mainOeuvre: { jours: 7 } }, { mainOeuvre: { jours: 4 } }], 2)).toEqual([7, 4]);
    expect(dureesOptions([], 2)).toEqual([null, null]);
    expect(dureesOptions(null, 1)).toEqual([null]);
    expect(dureesOptions([{ mainOeuvre: { jours: 0 } }], 1)).toEqual([null]);
  });
  it("libellé : « environ 2 semaines (7 jours de chantier) »", () => {
    expect(libelleDuree(7)).toBe("environ 2 semaines (7 jours de chantier)");
    expect(libelleDuree(4)).toBe("environ 1 semaine (4 jours de chantier)");
    expect(libelleDuree(1)).toBe("environ 1 semaine (1 jour de chantier)");
  });
  it("encadré : une durée manquante → pas de ligne ; plusieurs options → fourchette", () => {
    expect(resumeDuree([7, null], "A_LA_CARTE")).toBeNull();
    expect(resumeDuree([], "SIMPLE")).toBeNull();
    expect(resumeDuree([7], "SIMPLE")).toBe("environ 2 semaines (7 jours de chantier)");
    expect(resumeDuree([7, 4], "A_LA_CARTE")).toBe("environ 1 à 3 semaines selon les options (4 à 11 jours de chantier)");
    expect(resumeDuree([7, 4], "EXCLUSIVES")).toBe("environ 1 à 2 semaines selon les options (4 à 7 jours de chantier)");
  });
});

// Les montants contiennent des espaces insécables (fr-CA) : on les compare en espaces simples.
const sp = (t: string) => t.replace(/[\u00a0\u202f]/g, " ");

describe("montant, acompte, validité", () => {
  const o = (ttc: number) => ({ numero: 1, titre: "", description: "", etapes: [], ht: 0, tps: 0, tvq: 0, ttc });
  const totaux = { ht: 0, tps: 0, tvq: 0, ttc: 70169.24, acompte: 14033.85, solde: 0 };
  it("1 option : total ; plusieurs : de la moins chère à toutes (ou à la plus chère si exclusives)", () => {
    expect(sp(montantEncadre({ options: [o(52520.58)], structure: "SIMPLE", totaux: { ...totaux, ttc: 52520.58 } }))).toBe("52 520,58 $");
    expect(sp(montantEncadre({ options: [o(52520.58), o(17648.66)], structure: "A_LA_CARTE", totaux }))).toBe("de 17 648,66 $ à 70 169,24 $ selon les options retenues");
    expect(sp(montantEncadre({ options: [o(52520.58), o(17648.66)], structure: "EXCLUSIVES", totaux }))).toBe("de 17 648,66 $ à 52 520,58 $ selon les options retenues");
  });
  it("acompte : montant seulement avec une option", () => {
    expect(sp(acompteEncadre({ options: [o(1), o(2)], acomptePct: 20, totaux }))).toBe("20 % à la signature");
    expect(sp(acompteEncadre({ options: [o(1)], acomptePct: 20, totaux }))).toBe("20 % à la signature (14 033,85 $)");
  });
  it("validité : date de fin calculée ; texte libre inchangé", () => {
    expect(validiteEncadre("30 jours", new Date(2026, 9, 16))).toBe("30 jours (jusqu'au 15 novembre 2026)");
    expect(validiteEncadre("jusqu'au 1er décembre", new Date(2026, 9, 16))).toBe("jusqu'au 1er décembre");
  });
});

describe("proposition d'échéancier (règle 2) — étapes réelles", () => {
  it("cuisine SOU-2026-0042 (7 jours, 11 étapes) : 2 semaines, une ligne par semaine", () => {
    const etapes = [
      "Protection des lieux et démolition par sous-traitant", "Finition de l'ouverture du mur (plafond et plancher)",
      "Installation gypse, joints et peinture", "Pose céramique plancher 170 pi²", "Installation armoires mélamine 11 pi lin. (jusqu'au plafond)",
      "Installation comptoir quartz 9 pi lin. par fabricant", "Sous-traitance plomberie (évier, robinet, raccordements)",
      "Sous-traitance électricité (luminaires, prises, vérification panneau)", "Pose dosseret céramique 30 pi²",
      "Déplacement porte garde-manger et finition", "Nettoyage final",
    ];
    expect(proposerEcheancierOption(etapes, 7)).toEqual([
      "Semaine 1 — démolition et préparation, installation, finition et nettoyage",
      "Semaine 2 — plomberie et électricité, installation, finition et nettoyage",
    ]);
  });
  it("≤ 5 jours : en jours ; jours voisins identiques fusionnés ; sans durée → rien", () => {
    expect(proposerEcheancierOption(["Démolition", "Démolition", "Pose céramique", "Nettoyage"], 4)).toEqual([
      "Jours 1 à 2 — démolition et préparation", "Jour 3 — installation", "Jour 4 — finition et nettoyage",
    ]);
    expect(proposerEcheancierOption(["Démolition"], 0)).toEqual([]);
    expect(proposerEcheancierOption([], 5)).toEqual([]);
  });
});

describe("début probable", () => {
  it("vide ou correct → aucune erreur ; « coût » refusé sans « ligne 1 » ; trop long refusé", () => {
    expect(erreurDebutProbable("")).toBeNull();
    expect(erreurDebutProbable(null)).toBeNull();
    expect(erreurDebutProbable("semaine du 3 novembre 2026")).toBeNull();
    expect(erreurDebutProbable("selon le coût des matériaux")).toBe(
      "Début probable : le mot « coût » est refusé — ce texte est lu par le client et ne doit jamais révéler un coût interne.",
    );
    expect(erreurDebutProbable("x".repeat(121))).toMatch(/120 caractères/);
  });
});

describe("concordance encadré / échéancier (avertissement)", () => {
  it("cas réel du test d'hier : encadré 1 à 2 semaines, échéancier 3 semaines → avertissement", () => {
    const ech = ["Semaine 1 — démolition", "Semaine 2 — armoires", "Semaine 3 — céramique et finition"];
    expect(avertissementConcordance(ech, [7, 3], "A_LA_CARTE")).toBe(
      "L'échéancier couvre 3 semaines, mais l'encadré annonce environ 1 à 2 semaines (tiré de l'estimation). Le client verra les deux : ajustez l'un ou l'autre.",
    );
  });
  it("concordant → rien ; trop court → avertissement", () => {
    expect(avertissementConcordance(["Semaine 1 — a", "Semaine 2 — b"], [7], "SIMPLE")).toBeNull();
    expect(avertissementConcordance(["Semaine 1 — tout"], [7], "SIMPLE")).toMatch(/couvre 1 semaine, mais l'encadré annonce environ 2 semaines/);
  });
  it("« Semaines 1 à 3 » et préfixe « Option 2 — » reconnus", () => {
    expect(etendueEcheancier(["Option 2 — Semaines 1 à 3 — gros œuvre"])).toEqual({ unite: "semaine", max: 3 });
  });
  it("en jours : comparé en jours", () => {
    expect(avertissementConcordance(["Jour 1 — a", "Jours 2 à 4 — b"], [4], "SIMPLE")).toBeNull();
    expect(avertissementConcordance(["Jour 1 — a", "Jours 2 à 6 — b"], [4], "SIMPLE")).toMatch(/couvre 6 jours, mais l'encadré annonce environ 4 jours/);
  });
  it("PAS d'avertissement : sans « Semaine »/« Jour », échéancier vide, ou durée inconnue", () => {
    expect(avertissementConcordance(["Démolition puis armoires, fin vers la mi-novembre"], [7], "SIMPLE")).toBeNull();
    expect(avertissementConcordance([], [7], "SIMPLE")).toBeNull();
    expect(avertissementConcordance(["Semaine 5 — a"], [7, null], "A_LA_CARTE")).toBeNull();
  });
});
