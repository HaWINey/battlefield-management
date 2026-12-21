import { afterAll, describe, expect, it } from "vitest";

/**
 * Verrou des tâches périodiques du worker (L2B-40) — base JETABLE (scripts/tests-integration.sh).
 * Deux appels simultanés de /api/worker/jobs → la partie périodique ne passe qu'une fois.
 */
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { uneSeuleFois } from "./verrou-periodique";

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterAll(async () => {
  await prismaPlateforme.$disconnect();
  await prisma.$disconnect();
});

describe("uneSeuleFois (verrou consultatif)", () => {
  it("deux appels simultanés → un seul passage, l'autre saute sans attendre", async () => {
    if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
    let passages = 0;
    const tache = async () => { passages++; await pause(300); return passages; };
    const [a, b] = await Promise.all([uneSeuleFois("essai:simultane", tache), uneSeuleFois("essai:simultane", tache)]);
    expect(passages).toBe(1);
    expect([a.fait, b.fait].sort()).toEqual([false, true]);
  });

  it("verrou relâché à la fin (aussi après une erreur) : l'appel suivant passe", async () => {
    await expect(uneSeuleFois("essai:suite", async () => { throw new Error("échec voulu"); })).rejects.toThrow("échec voulu");
    const r = await uneSeuleFois("essai:suite", async () => 42);
    expect(r).toEqual({ fait: true, valeur: 42 });
  });

  it("clés différentes : indépendantes", async () => {
    const [a, b] = await Promise.all([
      uneSeuleFois("essai:a", async () => { await pause(200); return "a"; }),
      uneSeuleFois("essai:b", async () => { await pause(200); return "b"; }),
    ]);
    expect(a).toEqual({ fait: true, valeur: "a" });
    expect(b).toEqual({ fait: true, valeur: "b" });
  });
});
