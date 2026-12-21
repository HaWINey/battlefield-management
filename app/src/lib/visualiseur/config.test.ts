import { beforeAll, describe, expect, it } from "vitest";
import { consigne, debutJourQuebec, jourQuebec, lireTemoin, nouveauTemoin, optionsValides, urlFichier, urlFichierValide, hacherIp } from "./config";
import { ratioLePlusProche } from "./image";

beforeAll(() => {
  process.env.RV_COOKIE_SECRET = "secret-de-test";
  process.env.IP_HASH_SALT = "sel-de-test";
});

describe("témoin d'appareil", () => {
  it("un témoin émis est relu, un témoin modifié est refusé", () => {
    const t = nouveauTemoin();
    expect(lireTemoin(t.valeur)).toBe(t.id);
    expect(lireTemoin(t.valeur.slice(0, -1) + (t.valeur.endsWith("0") ? "1" : "0"))).toBeNull();
    expect(lireTemoin("n-importe-quoi")).toBeNull();
    expect(lireTemoin(null)).toBeNull();
  });
});

describe("URL de fichiers signées", () => {
  const id = "11111111-2222-3333-4444-555555555555";
  it("valide avant l'expiration, refusée après, et jamais pour un autre fichier", () => {
    const u = new URL(urlFichier(id, "apercu", 60, 1_000_000));
    const e = u.searchParams.get("e"), s = u.searchParams.get("s");
    expect(u.pathname).toBe(`/api/visualiseur/fichier/${id}/apercu.jpg`);
    expect(urlFichierValide(id, "apercu", e, s, 1_000_000 + 30_000)).toBe(true);
    expect(urlFichierValide(id, "apercu", e, s, 1_000_000 + 61_000)).toBe(false);
    // La signature de l'aperçu ne donne pas accès au rendu net.
    expect(urlFichierValide(id, "apres", e, s, 1_000_000 + 30_000)).toBe(false);
    expect(urlFichierValide(id, "apercu", String(Number(e) + 9999), s, 1_000_000)).toBe(false);
  });
});

describe("consignes", () => {
  it("assemble la consigne à partir de styles.json, sans marqueur restant", () => {
    const c = consigne("cuisine", "noir-laiton", { comptoir: "quartz_fonce", ilot: "oui" });
    expect(c).toContain("kitchen");
    expect(c).toContain("Matte black flat cabinets");
    expect(c).toContain("dark charcoal quartz");
    expect(c).toContain("kitchen island");
    expect(c).not.toMatch(/\{[a-z_]+\}/);
  });
  it("options en liste fermée : absente → premier choix ; valeur ou clé inconnue → null (400)", () => {
    expect(optionsValides("cuisine", null)).toEqual({ comptoir: "quartz_blanc", ilot: "non" });
    expect(optionsValides("cuisine", { comptoir: "quartz_fonce" })).toEqual({ comptoir: "quartz_fonce", ilot: "non" });
    expect(optionsValides("cuisine", { comptoir: "or_massif" })).toBeNull();
    expect(optionsValides("cuisine", { pirate: "x" })).toBeNull();
    expect(optionsValides("cuisine", { comptoir: "toString" })).toBeNull();
    expect(optionsValides("cuisine", "quartz")).toBeNull();
    expect(optionsValides("inconnue", {})).toBeNull();
  });
  it("style inconnu refusé", () => {
    expect(() => consigne("cuisine", "inexistant", {})).toThrow();
  });
});

describe("jour de Québec et IP", () => {
  it("le budget change de jour à minuit, heure de Québec", () => {
    expect(jourQuebec(new Date("2026-11-11T03:30:00Z"))).toBe("2026-11-10");
    expect(jourQuebec(new Date("2026-11-11T05:30:00Z"))).toBe("2026-11-11");
    expect(debutJourQuebec(new Date("2026-11-11T03:30:00Z")).toISOString()).toBe("2026-11-10T05:00:00.000Z");
    expect(debutJourQuebec(new Date("2026-07-02T02:00:00Z")).toISOString()).toBe("2026-07-01T04:00:00.000Z");
  });
  it("l'IP est hachée, jamais gardée en clair", () => {
    const h = hacherIp("203.0.113.9");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain("203");
    expect(hacherIp("203.0.113.9")).toBe(h);
  });
});

describe("ratio d'image", () => {
  it("choisit le ratio le plus proche de la photo", () => {
    expect(ratioLePlusProche(1536, 1152)).toBe("4:3");
    expect(ratioLePlusProche(1536, 864)).toBe("16:9");
    expect(ratioLePlusProche(1000, 1000)).toBe("1:1");
    expect(ratioLePlusProche(900, 1600)).toBe("9:16");
  });
});
