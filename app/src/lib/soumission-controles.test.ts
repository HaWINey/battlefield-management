import { describe, expect, it } from "vitest";
import type { SoumissionDraft } from "@/lib/soumission-ai";
import { noteInterne, typeDouteux } from "./soumission-controles";
import { lireModalite, montantsVersements, phraseVersements, versementsDe, versementsValides } from "./soumission-versements";

const d = (projet: string, titre = "Travaux") => ({ projet, options: [{ numero: 1, titre, description: "" }] }) as unknown as SoumissionDraft;

describe("notes internes", () => {
  it("le résumé de SOU-2026-0071 est refusé", () => {
    expect(noteInterne("[via Jarvis] Version sans plancher de la SOU-2026-0050 (finition de sous-sol)")).toBe("[via Jarvis]");
    expect(noteInterne("Prix ajusté à la demande d'Jean")).toBe("à la demande d'Jean");
  });
  it("un vrai titre passe", () => expect(noteInterne("Finition du sous-sol")).toBeNull());
});

describe("type douteux", () => {
  it("sous-sol en extérieur : avertissement", () => expect(typeDouteux(d("Finition du sous-sol"), "EXTERIEUR")).toMatch(/intérieurs/));
  it("pavé en extérieur : rien", () => expect(typeDouteux(d("Patio de pavé"), "EXTERIEUR")).toBeNull());
  it("pavé en intérieur : avertissement", () => expect(typeDouteux(d("Entrée en pavé"), "RENOVATION_INTERIEURE")).toMatch(/extérieurs/));
});

describe("modalités de paiement", () => {
  it("lecture", () => {
    expect(lireModalite("30/30/40")).toEqual([30, 30, 40]);
    expect(lireModalite("20-80")).toEqual([20, 80]);
    expect(lireModalite("50/60")).toBeNull();
    expect(lireModalite("100")).toBeNull();
  });
  it("défaut = acompte + solde", () => {
    expect(versementsDe({ acomptePct: 25 })).toEqual([25, 75]);
    expect(versementsDe({ acomptePct: 20, versements: [30, 70] })).toEqual([30, 70]);
    expect(versementsValides([30, 30, 41])).toBe(false);
  });
  it("montants : le dernier absorbe l'arrondi", () => {
    const m = montantsVersements(1000.01, [30, 30, 40]);
    expect(m).toEqual([300, 300, 400.01]);
  });
  it("phrase", () => expect(phraseVersements([20, 80])).toBe("20 % à la signature et 80 % à la fin des travaux"));
});

describe("courriel de remerciement", () => {
  it("aucun montant, copie signée et prochaines étapes", async () => {
    const { courrielRemerciement } = await import("./soumission-courriel");
    const { IDENTITE_OPERATRICE } = await import("@/lib/organisation/identites.test.data");
    const c = courrielRemerciement(IDENTITE_OPERATRICE, { numero: "SOU-2026-0099", destNom: "Inès", paiement: "30 % à la signature et 70 % à la fin des travaux", lienPage: "https://x.test/s/a/b", contact: "Votre contact : Jean Exemple" });
    expect(c.sujet).toContain("SOU-2026-0099");
    expect(c.html).not.toMatch(/\d\s?\$/);
    expect(c.html).toContain("copie signée");
    expect(c.html).toContain("30 % à la signature");
  });
});

describe("certificat de signature", () => {
  it("date et heure de Québec", async () => {
    const { dateHeureQuebec } = await import("./soumission-copie-signee");
    expect(dateHeureQuebec(new Date("2026-11-21T19:05:00Z"))).toBe("21 novembre 2026 à 14 h 05 (heure de Québec)");
  });
});
