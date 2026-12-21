import { describe, expect, it } from "vitest";
import { absenceLongue, dateRetour, estReponseAutomatique, nouvelleAdresse } from "./absence";

const MAINTENANT = new Date("2026-11-05T16:00:00Z");
const SONIA = "Toujours à l'affût des nouveautés et innovations en design d'intérieur, notre équipe sera en formation le 4, 5 et 6 novembre 2026.\n\nNous répondrons à vos messages à notre retour, le lundi 9 novembre prochain.";
const MATERNITE = "Bonjour,\n\nMerci pour votre message.\nJe suis présentement en congé de maternité et ce jusqu’en novembre prochain. Je garde un œil sur mes courriels.";
const iso = (d: Date | null) => d?.toISOString().slice(0, 10);

describe("estReponseAutomatique", () => {
  it("sujet « Réponse automatique : … » ou en-têtes", () => {
    expect(estReponseAutomatique({ sujet: "Réponse automatique : Vos plans réalisés", corps: "x" })).toBe(true);
    expect(estReponseAutomatique({ sujet: "Automatic reply: hello", corps: "x" })).toBe(true);
    expect(estReponseAutomatique({ sujet: "Re: bonjour", corps: "Oui", entetes: true })).toBe(true);
  });
  it("corps : 2 indices requis", () => {
    expect(estReponseAutomatique({ sujet: "Re: x", corps: MATERNITE + " Je vous reviens à mon retour." })).toBe(true);
    expect(estReponseAutomatique({ sujet: "Re: x", corps: "Je suis de retour de vacances, appelez-moi!" })).toBe(false);
    expect(estReponseAutomatique({ sujet: "Re: x", corps: "Oui ça m'intéresse, dites-m'en plus" })).toBe(false);
  });
});

describe("dateRetour / absenceLongue", () => {
  it("Sonia : lundi 9 novembre (pas le 6, ni 2026 lu comme un jour)", () => {
    expect(iso(dateRetour(SONIA, MAINTENANT))).toBe("2026-11-09");
    expect(absenceLongue(SONIA, dateRetour(SONIA, MAINTENANT), MAINTENANT)).toBe(false);
  });
  it("Congé de maternité : novembre prochain → 1er novembre 2027, absence longue", () => {
    expect(iso(dateRetour(MATERNITE, MAINTENANT))).toBe("2027-11-01");
    expect(absenceLongue(MATERNITE, dateRetour(MATERNITE, MAINTENANT), MAINTENANT)).toBe(true);
  });
  it("date passée sans année → l'an prochain ; rien → null", () => {
    expect(iso(dateRetour("De retour le 3 janvier.", MAINTENANT))).toBe("2027-01-03");
    expect(dateRetour("Merci pour votre message.", MAINTENANT)).toBeNull();
  });
});

describe("nouvelleAdresse", () => {
  const MULTI = "**Changement d’adresse courriel**\n\nJe vous informe que mon adresse courriel a changé. Vous pouvez maintenant me joindre à : courtier4@exemple.ca.\n\nVous pouvez toujours communiquer avec moi au 418-555-4417.";
  it("avis Multi-Prêts → nouvelle adresse", () => {
    expect(nouvelleAdresse(MULTI, "courtier3@exemple.ca")).toBe("courtier4@exemple.ca");
  });
  it("même adresse ou pas d'avis → null", () => {
    expect(nouvelleAdresse(MULTI, "courtier4@exemple.ca")).toBeNull();
    expect(nouvelleAdresse("En vacances, écrivez à adjointe@x.ca", "moi@x.ca")).toBeNull();
  });
});

describe("decalageReprise", () => {
  it("la première relance part le lendemain du retour, jamais plus tôt que prévu", async () => {
    const { decalageReprise } = await import("./absence");
    const retour = new Date("2027-11-01T15:00:00Z");
    expect(decalageReprise(retour, new Date("2026-11-08T16:00:00Z"))).toBe(new Date("2027-11-02T15:00:00Z").getTime() - new Date("2026-11-08T16:00:00Z").getTime());
    expect(decalageReprise(retour, new Date("2027-12-01T15:00:00Z"))).toBe(0);
    expect(decalageReprise(null, new Date())).toBe(0);
    expect(decalageReprise(retour, null)).toBe(0);
  });
});
