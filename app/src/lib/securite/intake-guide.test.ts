import { describe, expect, it } from "vitest";
import { codePostalCanadien, horsZone, validerGuideSite } from "./intake-guide";

const base = {
  guide: "cuisine",
  prenom: "Julie",
  courriel: "Julie@Exemple.ca",
  telephone: "",
  code_postal: "g1v4m6",
  echeancier: "3-12-mois",
  consent: true,
  website: "",
  duree_ms: 9000,
};

describe("validerGuideSite", () => {
  it("envoi complet sans téléphone → ok, courriel en minuscules, code postal normalisé", () => {
    const v = validerGuideSite(base);
    expect(v.type).toBe("ok");
    if (v.type !== "ok") return;
    expect(v.lead.courriel).toBe("julie@exemple.ca");
    expect(v.lead.codePostal).toBe("G1V 4M6");
    expect(v.lead.telephoneE164).toBeNull();
  });
  it("téléphone fourni valide → E.164 ; invalide → refus", () => {
    const ok = validerGuideSite({ ...base, telephone: "418 555-1234" });
    expect(ok.type === "ok" && ok.lead.telephoneE164).toBe("+14185551234");
    expect(validerGuideSite({ ...base, telephone: "123" }).type).toBe("refus");
  });
  it("piège rempli ou envoi trop rapide → faux succès", () => {
    expect(validerGuideSite({ ...base, website: "http://spam" }).type).toBe("faux-succes");
    expect(validerGuideSite({ ...base, duree_ms: 500 }).type).toBe("faux-succes");
    expect(validerGuideSite({ ...base, duree_ms: undefined }).type).toBe("faux-succes");
  });
  it.each([
    ["guide inconnu", { guide: "piscine" }],
    ["consentement non coché", { consent: false }],
    ["courriel invalide", { courriel: "julie@" }],
    ["code postal américain", { code_postal: "90210" }],
    ["code postal avec D", { code_postal: "D1V 4M6" }],
    ["échéancier inconnu", { echeancier: "demain" }],
    ["prénom vide", { prenom: "  " }],
  ])("%s → refus", (_n, change) => {
    expect(validerGuideSite({ ...base, ...change }).type).toBe("refus");
  });
  it("attribution : seules les clés connues sont gardées", () => {
    const v = validerGuideSite({ ...base, attribution: { utm_source: "facebook", fbclid: "abc", pirate: "x" } });
    expect(v.type === "ok" && v.lead.attribution).toEqual({ utm_source: "facebook", fbclid: "abc" });
  });
});

describe("codePostalCanadien / horsZone", () => {
  it("formats acceptés", () => {
    expect(codePostalCanadien("G6V-1A1")).toBe("G6V 1A1");
    expect(codePostalCanadien("h2x 1y4")).toBe("H2X 1Y4");
  });
  it("zone : Québec et Lévis dedans, Montréal dehors", () => {
    expect(horsZone("G1V 4M6", "G1,G2,G3,G6,G7")).toBe(false);
    expect(horsZone("G6V 1A1", "G1,G2,G3,G6,G7")).toBe(false);
    expect(horsZone("H2X 1Y4", "G1,G2,G3,G6,G7")).toBe(true);
  });
});
