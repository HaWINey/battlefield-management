import { describe, expect, it } from "vitest";
import { verifierReleve, type EtatCompteur } from "./releve-compteur";

const LE = new Date("2026-12-20T15:00:00Z");
const ETAT: EtatCompteur = { heures: 240, heuresLe: LE, km: null };
const apres = new Date("2026-12-21T15:00:00Z");
const avant = new Date("2026-12-19T15:00:00Z");

describe("verifierReleve", () => {
  it("relevé plus récent et plus élevé : accepté, met le compteur à jour", () => {
    const r = verifierReleve(ETAT, { date: apres, heures: 248.24 }, { admin: false });
    expect(r).toEqual({ ok: true, heures: 248.2, km: null, majHeures: true, majKm: false, correction: false });
  });

  it("premier relevé d'une machine : accepté", () => {
    const r = verifierReleve({ heures: null, heuresLe: null, km: null }, { date: avant, heures: 12 }, { admin: false });
    expect(r.ok && r.majHeures).toBe(true);
  });

  it("recul refusé pour un employé", () => {
    const r = verifierReleve(ETAT, { date: apres, heures: 230 }, { admin: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("ne peut pas reculer");
  });

  it("recul refusé pour un administrateur sans motif, accepté avec motif (correction)", () => {
    expect(verifierReleve(ETAT, { date: apres, heures: 230 }, { admin: true }).ok).toBe(false);
    const r = verifierReleve(ETAT, { date: apres, heures: 230 }, { admin: true, motif: "Faute de frappe (2300 → 230)" });
    expect(r).toMatchObject({ ok: true, majHeures: true, correction: true });
  });

  it("relevé daté d'avant le dernier : gardé à l'historique sans toucher au compteur, mais jamais plus élevé", () => {
    expect(verifierReleve(ETAT, { date: avant, heures: 235 }, { admin: false })).toMatchObject({ ok: true, majHeures: false });
    expect(verifierReleve(ETAT, { date: avant, heures: 260 }, { admin: false }).ok).toBe(false);
  });

  it("même valeur : acceptée (pas un recul)", () => {
    expect(verifierReleve(ETAT, { date: apres, heures: 240 }, { admin: false }).ok).toBe(true);
  });

  it("km : recul refusé, hausse acceptée", () => {
    const etat = { heures: null, heuresLe: null, km: 52_000 };
    expect(verifierReleve(etat, { date: apres, km: 51_000 }, { admin: false }).ok).toBe(false);
    expect(verifierReleve(etat, { date: apres, km: 52_500 }, { admin: false })).toMatchObject({ ok: true, majKm: true });
  });

  it("valeurs vides ou invalides refusées", () => {
    expect(verifierReleve(ETAT, { date: apres }, { admin: false }).ok).toBe(false);
    expect(verifierReleve(ETAT, { date: apres, heures: -1 }, { admin: false }).ok).toBe(false);
    expect(verifierReleve(ETAT, { date: apres, heures: Number.NaN }, { admin: false }).ok).toBe(false);
    expect(verifierReleve(ETAT, { date: new Date("x"), heures: 250 }, { admin: false }).ok).toBe(false);
  });
});
