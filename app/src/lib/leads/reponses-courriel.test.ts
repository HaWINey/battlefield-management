import { describe, expect, it } from "vitest";
import { corpsReponse, parleDuRdv } from "./reponses-courriel";

describe("réponses des leads par courriel (Valérie Essai, 2026-11-26)", () => {
  it("garde la réponse, retire le pied Outlook et l'historique cité", () => {
    const brut = "Svp annuler le rdv\n\nObtenir Outlook pour Android<https://aka.ms/AAb9ysg>\n________________________________\nFrom: Exemple Construction <info@exemple-construction.ca>\nSent: Thursday\n\nBonjour Valérie…";
    expect(corpsReponse(brut)).toBe("Svp annuler le rdv");
    expect(corpsReponse("Non merci\n\nOn Thu, Nov 26, 2026 at 11:18 AM vanessa <a@b.c> wrote:\n> Svp")).toBe("Non merci");
  });

  it("repère une annulation ou un déplacement", () => {
    expect(parleDuRdv("Bonjour, je vais annuler le RDV de demain. Merci Valérie")).toBe("annuler");
    expect(parleDuRdv("Est-ce qu'on pourrait déplacer à jeudi?")).toBe("deplacer");
    expect(parleDuRdv("J'ai un empêchement demain")).toBe("deplacer");
    expect(parleDuRdv("Parfait, à demain!")).toBeNull();
  });
});
