import { describe, expect, it } from "vitest";
import { messageCanal, moyenDe, texteProgramme, type ChantierDuJour } from "./programme";
import { contientMontant } from "@/lib/courriel/transactionnels";

const chantier = (o: Partial<ChantierDuJour> = {}): ChantierDuJour => ({ projectId: "p1", projet: "Robert Essai", adresse: "12 rue des Érables, Québec", heure: "07:00", taches: ["Structure du manteau", "Pose du fibrociment"], equipement: ["Aspirateur HEPA"], responsable: "Jean Exemple", ...o });

describe("programme de chantier", () => {
  it("texto d'un employé : date, adresse, heure, tâches, équipement, lien ; aucun montant", () => {
    const t = texteProgramme({ nom: "Léo Exemple", chantiers: [chantier()] }, "2026-12-01", { entreprise: "Exemple Construction", lien: "https://crm.test/m/jour?d=2026-12-01" });
    expect(t).toContain("Bonjour Léo, ton programme du mardi 1er décembre (Exemple Construction) :");
    expect(t).toContain("• Robert Essai — 12 rue des Érables, Québec, arrivée 07 h 00");
    expect(t).toContain("À faire : Structure du manteau ; Pose du fibrociment");
    expect(t).toContain("Équipement : Aspirateur HEPA");
    expect(t).toContain("Détails : https://crm.test/m/jour?d=2026-12-01");
    expect(contientMontant(t)).toBe(false);
  });
  it("un texte qui contiendrait un prix est refusé", () => {
    expect(() => texteProgramme({ nom: "Maxime", chantiers: [chantier({ taches: ["Poser la céramique à 1 200 $"] })] }, "2026-12-01", { entreprise: "Exemple" })).toThrow(/montant/);
  });
  it("message du canal : chaque employé qui a un compte est mentionné, le sous-traitant est nommé", () => {
    const m = messageCanal(chantier(), "2026-12-01", [
      { nom: "Alex Admin", userId: "cmutilisateurdemo00000000", type: "EMPLOYE", taches: ["Structure du manteau"] },
      { nom: "Julie", userId: null, type: "EMPLOYE", taches: [] },
      { nom: "Marco Essai", userId: null, type: "SOUS_TRAITANT", taches: ["Joints"] },
    ]);
    expect(m).toContain("📋 Programme du mardi 1er décembre");
    expect(m).toContain("<@cmutilisateurdemo00000000> : Structure du manteau");
    expect(m).toContain("Julie : sur le chantier");
    expect(m).toContain("Marco Essai (sous-traitant) : Joints");
    expect(m).toContain("Questions : Jean Exemple");
  });
  it("par où joindre : compte → chat ; cellulaire → texto ; sinon aucun ; un sous-traitant jamais par le chat", () => {
    expect(moyenDe({ type: "EMPLOYE", userId: "u1", telephone: null })).toBe("chat");
    expect(moyenDe({ type: "EMPLOYE", userId: null, telephone: "4185550123" })).toBe("texto");
    expect(moyenDe({ type: "EMPLOYE", userId: null, telephone: null })).toBe("aucun");
    expect(moyenDe({ type: "SOUS_TRAITANT", userId: null, telephone: "4185550123" })).toBe("texto");
  });
});
