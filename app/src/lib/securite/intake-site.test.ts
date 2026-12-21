import { describe, expect, it } from "vitest";
import { telephoneNanp, typeProjetValide, validerLeadSite } from "./intake-site";
import { nettoyerTexte, nomPourMessage } from "./texte-sur";
import { verdictTurnstile } from "./turnstile";

describe("textes venus de l'extérieur", () => {
  it("contrôle et Unicode invisible retirés", () => {
    expect(nettoyerTexte("Ju​lie‮\u0007 ")).toBe("Julie");
    expect(nettoyerTexte("a\nb", true)).toBe("a\nb");
    expect(nettoyerTexte("a\nb")).toBe("a b");
  });
  it("prénom inséré dans un texto : ni lien, ni chiffre, 50 car. au plus", () => {
    expect(nomPourMessage("Marie-Ève")).toBe("Marie-Ève");
    expect(nomPourMessage("Bob, va sur evil.com/x 5145551234")).toBe("Bob va sur evilcomx");
    expect(nomPourMessage("x".repeat(80))).toHaveLength(50);
  });
});

describe("formulaire du site", () => {
  it("téléphone : E.164 +1 NANP seulement", () => {
    expect(telephoneNanp("(418) 555-1234")).toBe("+14185551234");
    expect(telephoneNanp("1 418 555 1234")).toBe("+14185551234");
    expect(telephoneNanp("+33 6 12 34 56 78")).toBeNull();
    expect(telephoneNanp("418 055-1234")).toBeNull();
    expect(telephoneNanp("418555123x")).toBeNull();
  });
  it("type de projet en liste fermée", () => {
    expect(typeProjetValide("Rénovation de cuisine + Terrassement")).toBe("Rénovation de cuisine + Terrassement");
    expect(typeProjetValide("Non précisé")).toBe("Non précisé");
    expect(typeProjetValide("Piscine")).toBeNull();
    expect(typeProjetValide("Terrassement + Terrassement")).toBeNull();
  });
  it("courriel de plus de 120 car. refusé ; champs inconnus absents du résultat", () => {
    const base = { prenom: "A", telephone: "4185551234", duree_ms: 10_000 };
    expect(validerLeadSite({ ...base, courriel: `${"a".repeat(115)}@b.com` }, true).type).toBe("refus");
    const v = validerLeadSite({ ...base, extra: { x: 1 } }, true);
    expect(v.type).toBe("ok");
    expect(JSON.stringify(v)).not.toContain("extra");
  });
});

describe("Turnstile", () => {
  it("success + domaine + action exigés", () => {
    expect(verdictTurnstile({ success: true, hostname: "exemple-construction.ca", action: "lead" }, "lead", ["exemple-construction.ca"])).toBe(true);
    expect(verdictTurnstile({ success: true, hostname: "exemple-construction.ca", action: "lead" }, "visualiseur", ["exemple-construction.ca"])).toBe(false);
    expect(verdictTurnstile({ success: true, hostname: "autre.ca", action: "lead" }, "lead", ["exemple-construction.ca"])).toBe(false);
    expect(verdictTurnstile({ success: false, hostname: "exemple-construction.ca", action: "lead" }, "lead", ["exemple-construction.ca"])).toBe(false);
    expect(verdictTurnstile({}, "lead", ["exemple-construction.ca"])).toBe(false);
  });
});
