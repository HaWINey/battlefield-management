import { describe, expect, it } from "vitest";
import { estTypeCanal, hoteDuSite, masquerValeur, normaliserHote, normaliserNumero, normaliserValeurCanal, valeursOperatrice } from "./canaux-valeurs";

describe("normalisation des canaux entrants (lot 11)", () => {
  it("numéros → E.164", () => {
    expect(normaliserNumero("581 555-0199")).toBe("+15815550199");
    expect(normaliserNumero("+1 (581) 555-0199")).toBe("+15815550199");
    expect(normaliserNumero("15815550199")).toBe("+15815550199");
    expect(normaliserNumero("+33 1 23 45 67 89")).toBe("+33123456789");
    expect(normaliserNumero("123")).toBeNull();
    expect(normaliserNumero("pas un numéro")).toBeNull();
  });
  it("hôtes de site : minuscules, sans www., sans chemin", () => {
    expect(normaliserHote("https://www.exemple-construction.ca/contact")).toBe("exemple-construction.ca");
    expect(normaliserHote("site-alpha.test")).toBe("site-alpha.test");
    expect(normaliserHote("http://localhost:8282")).toBe("localhost:8282");
    expect(normaliserHote("null")).toBeNull();
    expect(normaliserHote("")).toBeNull();
  });
  it("par type ; valeur invalide = null (canal inconnu)", () => {
    expect(normaliserValeurCanal("TWILIO_NUMERO", " 418-555-0199 ")).toBe("+14185550199");
    expect(normaliserValeurCanal("SITE_ORIGINE", "https://www.site.ca")).toBe("site.ca");
    expect(normaliserValeurCanal("GMAIL_BOITE", " Info@Site.CA ")).toBe("info@site.ca");
    expect(normaliserValeurCanal("GMAIL_BOITE", "pas-un-courriel")).toBeNull();
    expect(normaliserValeurCanal("META_PAGE", " 1234567890 ")).toBe("1234567890");
    expect(normaliserValeurCanal("CHATBOTX_COMPTE", "11768759948523612")).toBe("11768759948523612");
    expect(normaliserValeurCanal("CHATBOTX_COMPTE", "a b; drop")).toBeNull();
    expect(normaliserValeurCanal("META_PAGE", null)).toBeNull();
    expect(estTypeCanal("TWILIO_NUMERO")).toBe(true);
    expect(estTypeCanal("AUTRE")).toBe(false);
  });
  it("valeurs de l'opératrice lues de son intégration (.env), jamais en dur", () => {
    const env = { TWILIO_FROM_NUMBER: "5815550199", META_PAGE_ID: "100", TURNSTILE_HOSTNAMES: "exemple-construction.ca, www.exemple-construction.ca" };
    expect(valeursOperatrice("TWILIO_NUMERO", env)).toEqual(["+15815550199"]);
    expect(valeursOperatrice("META_PAGE", env)).toEqual(["100"]);
    expect(valeursOperatrice("SITE_ORIGINE", env)).toEqual(["exemple-construction.ca"]);
    expect(valeursOperatrice("TWILIO_NUMERO", {})).toEqual([]);
    expect(valeursOperatrice("META_PAGE", {})).toEqual([]);
    expect(valeursOperatrice("CHATBOTX_COMPTE", env)).toEqual([]);
  });
  it("hôte du site : Origin, sinon X-Forwarded-Host ; appel machine ou du CRM = aucun site", () => {
    const env = { AUTH_URL: "https://crm.example.com" };
    expect(hoteDuSite(new Headers({ origin: "https://www.exemple-construction.ca" }), env)).toBe("exemple-construction.ca");
    expect(hoteDuSite(new Headers({ "x-forwarded-host": "site-alpha.test" }), env)).toBe("site-alpha.test");
    expect(hoteDuSite(new Headers({}), env)).toBeNull();
    expect(hoteDuSite(new Headers({ origin: "https://crm.example.com" }), env)).toBeNull();
  });
  it("journal : valeur masquée", () => {
    expect(masquerValeur("+15815550199")).toBe("…0199");
    expect(masquerValeur("ab")).toBe("…");
  });
});
