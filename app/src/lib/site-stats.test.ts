import { describe, expect, it } from "vitest";
import { appareil, canal, court, domaineReferent, estRobot, formatDuree, jourQuebec, nettoyerChemin } from "./site-stats";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

describe("estRobot", () => {
  it("laisse passer un vrai navigateur", () => expect(estRobot(IPHONE)).toBe(false));
  it("écarte robots, aperçus et navigateurs automatisés", () => {
    for (const ua of [
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/130.0 Safari/537.36",
      "curl/8.5.0",
      "",
      null,
    ]) expect(estRobot(ua)).toBe(true);
  });
});

describe("appareil", () => {
  it("d'après la largeur", () => {
    expect(appareil(390)).toBe("mobile");
    expect(appareil(820)).toBe("tablette");
    expect(appareil(1440)).toBe("ordinateur");
  });
  it("repli sur l'agent utilisateur", () => expect(appareil(undefined, IPHONE)).toBe("mobile"));
});

describe("canal", () => {
  it("pubs", () => {
    expect(canal({ gclid: true })).toBe("Google Ads");
    expect(canal({ us: "google", um: "cpc" })).toBe("Google Ads");
    expect(canal({ us: "facebook", um: "paid" })).toBe("Facebook / Instagram (pub)");
    expect(canal({ fbclid: true, ref: "facebook.com" })).toBe("Facebook / Instagram (pub)");
    expect(canal({ fbclid: true })).toBe("Facebook / Instagram (pub)");
  });
  it("référents", () => {
    expect(canal({ ref: "www.google.ca" })).toBe("Google");
    expect(canal({ ref: "l.facebook.com" })).toBe("Facebook / Instagram");
    expect(canal({ ref: "chatgpt.com" })).toBe("IA (ChatGPT, Perplexity…)");
    expect(canal({ us: "chatgpt.com" })).toBe("IA (ChatGPT, Perplexity…)");
    expect(canal({ ref: "duckduckgo.com" })).toBe("Bing / autres moteurs");
    expect(canal({ ref: "pagesjaunes.ca" })).toBe("Autre site");
    expect(canal({ um: "sms" })).toBe("Courriel / texto");
  });
  it("direct", () => expect(canal({})).toBe("Direct"));
});

describe("nettoyage", () => {
  it("chemin", () => {
    expect(nettoyerChemin("/renovation-cuisine-quebec?utm_source=x#soumission")).toBe("/renovation-cuisine-quebec");
    expect(nettoyerChemin("/terrassement-quebec.html")).toBe("/terrassement-quebec");
    expect(nettoyerChemin("/")).toBe("/");
    expect(nettoyerChemin("https://evil.example/")).toBe("/");
    expect(nettoyerChemin(42)).toBe("/");
  });
  it("référent : domaine externe seulement", () => {
    expect(domaineReferent("https://www.google.ca/search?q=x", "exemple-construction.ca")).toBe("google.ca");
    expect(domaineReferent("https://exemple-construction.ca/terrassement-quebec", "exemple-construction.ca")).toBeNull();
    expect(domaineReferent("javascript:alert(1)", "exemple-construction.ca")).toBeNull();
    expect(domaineReferent("", null)).toBeNull();
  });
  it("court", () => {
    expect(court("  printemps\n ")).toBe("printemps");
    expect(court("")).toBeNull();
    expect(court({})).toBeNull();
  });
});

describe("formats", () => {
  it("jour à Québec (UTC-4/-5)", () => expect(jourQuebec(new Date("2026-11-03T03:30:00Z"))).toBe("2026-11-02"));
  it("durée", () => {
    expect(formatDuree(45_000)).toBe("45 s");
    expect(formatDuree(125_000)).toBe("2 min 05 s");
    expect(formatDuree(3_900_000)).toBe("1 h 05");
  });
});
