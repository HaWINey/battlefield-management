import { describe, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
import { erreurChoix, refusRegeneration } from "./generer-soumission";
import { refusAnnulation } from "@/lib/devis-annuler-brouillon";
import { dateLongueIso, dateValiditeValide } from "@/lib/soumission-validite";

const q = (p: Partial<{ status: string; signedAt: Date | null; brouillonAnnuleLe: Date | null; vues: number }> = {}) => ({ status: "BROUILLON", signedAt: null, brouillonAnnuleLe: null, vues: 0, ...p });

describe("regénérer une soumission", () => {
  it("permis : BROUILLON jamais ouvert", () => expect(refusRegeneration(q())).toBeNull());
  it("refusé : ENVOYE, signée, annulée ou ouverte par le client", () => {
    expect(refusRegeneration(q({ status: "ENVOYE" }))).toMatch(/BROUILLON/);
    expect(refusRegeneration(q({ signedAt: new Date() }))).toMatch(/signée/);
    expect(refusRegeneration(q({ brouillonAnnuleLe: new Date() }))).toMatch(/annulé/);
    expect(refusRegeneration(q({ vues: 2 }))).toMatch(/ouvert/);
  });
  it("choix vérifiés : versements, garantie, date", () => {
    expect(erreurChoix({ versements: [30, 70], garantie: { active: true, dureeMois: 12 }, dateValidite: "2027-04-30" })).toBeNull();
    expect(erreurChoix({ versements: [30, 60] })).toMatch(/versements/);
    expect(erreurChoix({ garantie: { active: true, dureeMois: 0 } })).toMatch(/garantie/);
    expect(erreurChoix({ dateValidite: "2027-02-30" })).toMatch(/dateValidite/);
  });
  it("date de validité imprimée : « 30 avril 2027 »", () => {
    expect(dateValiditeValide("2027-04-30")).toBe(true);
    expect(dateLongueIso("2027-04-30")).toBe("30 avril 2027");
    expect(dateLongueIso("2027-05-01")).toBe("1er mai 2027");
  });
});

describe("annuler un brouillon", () => {
  it("seulement un BROUILLON jamais envoyé, pas déjà annulé", () => {
    expect(refusAnnulation(q())).toBeNull();
    expect(refusAnnulation(q({ status: "ENVOYE" }))).toMatch(/BROUILLON/);
    expect(refusAnnulation(q({ brouillonAnnuleLe: new Date() }))).toMatch(/déjà/);
  });
});
