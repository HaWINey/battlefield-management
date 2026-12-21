/**
 * L10-09 — tâches périodiques du worker espacées en mémoire : sautées avant l'intervalle, appelées après, réessayées
 * après une erreur, toutes appelées au démarrage (mémoire vide).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { espacer, estDue, oublierEspacements } from "./espacement";

const MIN = 60_000;

beforeEach(() => oublierEspacements());

describe("espacer", () => {
  it("premier appel (redémarrage) : la tâche passe", async () => {
    const fn = vi.fn(async () => 7);
    expect(await espacer("t", 5 * MIN, fn, 1_000)).toBe(7);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("sautée avant l'intervalle, appelée après", async () => {
    const fn = vi.fn(async () => "ok");
    await espacer("t", 5 * MIN, fn, 0);
    expect(await espacer("t", 5 * MIN, fn, 30_000)).toBeUndefined();
    expect(await espacer("t", 5 * MIN, fn, 4 * MIN)).toBeUndefined();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(await espacer("t", 5 * MIN, fn, 5 * MIN)).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("une tâche en erreur est réessayée au passage suivant, l'erreur remonte", async () => {
    const fn = vi.fn().mockRejectedValueOnce(new Error("base")).mockResolvedValue(1);
    await expect(espacer("t", 5 * MIN, fn, 0)).rejects.toThrow("base");
    expect(await espacer("t", 5 * MIN, fn, 30_000)).toBe(1);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("les clés sont indépendantes", async () => {
    const a = vi.fn(async () => 1);
    const b = vi.fn(async () => 2);
    await espacer("a", 5 * MIN, a, 0);
    expect(await espacer("b", 5 * MIN, b, 1_000)).toBe(2);
    expect(estDue("a", 5 * MIN, 1_000)).toBe(false);
  });

  it("horloge qui recule (changement d'heure du système) : la tâche redevient due", async () => {
    await espacer("t", 5 * MIN, async () => 1, 10 * MIN);
    expect(estDue("t", 5 * MIN, 1 * MIN)).toBe(true);
  });
});
