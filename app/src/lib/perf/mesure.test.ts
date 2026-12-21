/**
 * L10-01 — mesure de la vitesse : compte des requêtes par mesure (imbriquées, concurrentes), journal seulement au-delà
 * du seuil, aucune donnée autre que modèle / opération / route / durées.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ warn: vi.fn() }));
vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: h.warn, error: vi.fn() } }));

import { compteurCourant, lireSeuil, mesurer, noterRequete, reinitialiserSeuils } from "./mesure";

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  h.warn.mockClear();
  delete process.env.PERF_SEUIL_REQUETE_MS;
  delete process.env.PERF_SEUIL_PAGE_MS;
  reinitialiserSeuils();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("lireSeuil", () => {
  it("valeur positive retenue, sinon le défaut", () => {
    expect(lireSeuil("250", 500)).toBe(250);
    expect(lireSeuil(undefined, 500)).toBe(500);
    expect(lireSeuil("", 500)).toBe(500);
    expect(lireSeuil("abc", 500)).toBe(500);
    expect(lireSeuil("0", 500)).toBe(500);
    expect(lireSeuil("-3", 500)).toBe(500);
  });
});

describe("noterRequete", () => {
  it("rien au journal sous le seuil (défaut 500 ms)", () => {
    noterRequete("Lead", "findMany", 120);
    expect(h.warn).not.toHaveBeenCalled();
  });

  it("requête lente : modèle, opération et durée seulement", () => {
    noterRequete("Lead", "findMany", 812.34);
    expect(h.warn).toHaveBeenCalledWith("[perf] requête lente", { modele: "Lead", operation: "findMany", ms: 812.3 });
  });

  it("SQL brut (sans modèle) → « sql » ; seuil réglable par variable", () => {
    process.env.PERF_SEUIL_REQUETE_MS = "50";
    reinitialiserSeuils();
    noterRequete(undefined, "queryRaw", 60);
    expect(h.warn).toHaveBeenCalledWith("[perf] requête lente", { modele: "sql", operation: "queryRaw", ms: 60 });
  });

  it("hors mesure : aucun compteur", () => {
    expect(compteurCourant()).toBeNull();
  });
});

describe("mesurer", () => {
  it("compte les requêtes faites pendant la mesure, y compris dans une mesure imbriquée", async () => {
    let interieur: { requetes: number } | null = null;
    let total: { requetes: number; msBase: number } | null = null;
    await mesurer("page", "/projets/[id]", async () => {
      noterRequete("Project", "findUnique", 3);
      await mesurer("action", "projets.modifier", async () => {
        noterRequete("Todo", "findMany", 2);
        noterRequete("Todo", "count", 1);
        interieur = compteurCourant();
      });
      total = compteurCourant();
    });
    expect(interieur).toMatchObject({ requetes: 2 });
    expect(total).toEqual({ requetes: 3, msBase: 6 });
  });

  it("deux mesures concurrentes ne se mélangent pas", async () => {
    const lus: Record<string, number> = {};
    await Promise.all([
      mesurer("page", "/a", async () => {
        noterRequete("Lead", "findMany", 1);
        await attendre(5);
        noterRequete("Lead", "count", 1);
        lus.a = compteurCourant()!.requetes;
      }),
      mesurer("page", "/b", async () => {
        await attendre(1);
        noterRequete("Quote", "findMany", 1);
        lus.b = compteurCourant()!.requetes;
      }),
    ]);
    expect(lus).toEqual({ a: 2, b: 1 });
  });

  it("requête lente dans une mesure : la route (gabarit) est jointe", async () => {
    await mesurer("page", "/dashboard", async () => noterRequete("Lead", "findMany", 900));
    expect(h.warn).toHaveBeenCalledWith("[perf] requête lente", { modele: "Lead", operation: "findMany", ms: 900, route: "/dashboard" });
  });

  it("page lente journalisée avec ses compteurs ; rapide = rien", async () => {
    process.env.PERF_SEUIL_PAGE_MS = "20";
    reinitialiserSeuils();
    await mesurer("page", "/rapide", async () => noterRequete("Lead", "count", 1));
    expect(h.warn).not.toHaveBeenCalled();
    await mesurer("page", "/lente", async () => {
      noterRequete("Lead", "count", 1);
      await attendre(30);
    });
    expect(h.warn).toHaveBeenCalledTimes(1);
    const [message, detail] = h.warn.mock.calls[0];
    expect(message).toBe("[perf] page lente");
    expect(detail).toMatchObject({ route: "/lente", requetes: 1, msBase: 1 });
    expect(Object.keys(detail).sort()).toEqual(["ms", "msBase", "requetes", "route"]);
  });

  it("une erreur est relancée telle quelle (et la durée quand même mesurée)", async () => {
    process.env.PERF_SEUIL_PAGE_MS = "1";
    reinitialiserSeuils();
    await expect(mesurer("action", "x.verbe", async () => { await attendre(5); throw new Error("boum"); })).rejects.toThrow("boum");
    expect(h.warn.mock.calls[0][0]).toBe("[perf] action lente");
  });
});
