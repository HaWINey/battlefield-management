import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/reglages", () => ({ reglagesOrg: vi.fn() }));

import type { Reglages } from "@/lib/reglages";
import { avecVerrouGeneration, cleVerrouGeneration, EXPIRATION_MS, MESSAGE_DEJA_EN_COURS } from "./verrou-generation";

/** Réglages en mémoire : `creerSiAbsent` atomique comme la clé unique d'AppSetting. */
function reglagesMemoire(): Reglages & { valeurs: Map<string, string> } {
  const valeurs = new Map<string, string>();
  return {
    orgId: "org_test",
    valeurs,
    lire: async (k) => valeurs.get(k) ?? null,
    ecrire: async (k, v) => { valeurs.set(k, v); },
    creerSiAbsent: async (k, v) => { if (valeurs.has(k)) return false; valeurs.set(k, v); return true; },
    supprimer: async (...ks) => { ks.forEach((k) => valeurs.delete(k)); },
    parPrefixe: async () => [],
    parCles: async () => [],
  };
}

describe("avecVerrouGeneration (L2A-25)", () => {
  const cle = cleVerrouGeneration("estimation", "e1");

  it("deux appels simultanés : un seul génère, le 2e reçoit « déjà en cours »", async () => {
    const reglages = reglagesMemoire();
    let creations = 0;
    let liberer!: () => void;
    const attente = new Promise<void>((r) => { liberer = r; });
    const generer = async () => { creations++; await attente; return { ok: true, numero: "SOU-1" }; };
    const premier = avecVerrouGeneration(cle, generer, { reglages });
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    const second = await avecVerrouGeneration(cle, generer, { reglages });
    expect(second).toEqual({ ok: false, error: MESSAGE_DEJA_EN_COURS });
    liberer();
    expect(await premier).toEqual({ ok: true, numero: "SOU-1" });
    expect(creations).toBe(1);
    expect(reglages.valeurs.has(cle)).toBe(false);
  });

  it("la marque est retirée même en erreur", async () => {
    const reglages = reglagesMemoire();
    await expect(avecVerrouGeneration(cle, async () => { throw new Error("PDF"); }, { reglages })).rejects.toThrow("PDF");
    expect(reglages.valeurs.has(cle)).toBe(false);
    expect(await avecVerrouGeneration(cle, async () => ({ ok: true }), { reglages })).toEqual({ ok: true });
  });

  it("une marque abandonnée depuis plus de 10 minutes est reprise", async () => {
    const reglages = reglagesMemoire();
    const t = 1_000_000_000;
    reglages.valeurs.set(cle, String(t - EXPIRATION_MS - 1));
    expect(await avecVerrouGeneration(cle, async () => ({ ok: true }), { reglages, maintenant: () => t })).toEqual({ ok: true });
  });

  it("une marque récente bloque", async () => {
    const reglages = reglagesMemoire();
    const t = 1_000_000_000;
    reglages.valeurs.set(cle, String(t - 1000));
    expect(await avecVerrouGeneration(cle, async () => ({ ok: true }), { reglages, maintenant: () => t })).toEqual({ ok: false, error: MESSAGE_DEJA_EN_COURS });
  });
});
