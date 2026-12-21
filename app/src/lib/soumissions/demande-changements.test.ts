import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {}, sqlOrg: () => ({}) }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: {}, orgId: "org1" }) }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org1" }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}` }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn(async () => undefined) }));
import type { LeadStage } from "@prisma/client";
import { descriptionTacheChangements, lireDemande, MAX_TEXTE_CHANGEMENTS, passeACorrection, titreTacheChangements } from "./demande-changements";
import { estTacheSuivi } from "@/lib/leads/tache-suivi";

describe("lireDemande (L4-12)", () => {
  it("texte obligatoire", () => {
    expect(lireDemande({ texte: "   " }).ok).toBe(false);
    expect(lireDemande(null).ok).toBe(false);
    expect(lireDemande({ texte: 42 }).ok).toBe(false);
  });
  it("1 000 caractères au plus", () => {
    expect(lireDemande({ texte: "a".repeat(MAX_TEXTE_CHANGEMENTS) }).ok).toBe(true);
    expect(lireDemande({ texte: "a".repeat(MAX_TEXTE_CHANGEMENTS + 1) }).ok).toBe(false);
  });
  it("garde le texte tel quel (jamais interprété), retire les caractères de contrôle", () => {
    const r = lireDemande({ texte: "  <b>Retirer</b>\u0007 l'option 2\r\n", rappel: true });
    expect(r).toEqual({ ok: true, texte: "<b>Retirer</b> l'option 2", rappel: true });
  });
  it("case « qu'on m'appelle » : vrai seulement si cochée", () => {
    expect(lireDemande({ texte: "x", rappel: "oui" })).toEqual({ ok: true, texte: "x", rappel: false });
  });
});

describe("étape du lead (L4-12)", () => {
  it("passe à « Correction soumission » depuis une étape qui n'est pas plus avancée", () => {
    for (const s of ["NOUVEAU", "RDV_BOOKE", "SOUMISSION", "EN_ATTENTE", "PAS_SUR", "PROPOSITION_3D"] as LeadStage[]) expect(passeACorrection(s)).toBe(true);
  });
  it("jamais de recul : Gagné, En cours, Fini, Perdu, déjà en correction", () => {
    for (const s of ["GAGNE", "EN_COURS", "FINI", "PERDU", "CORRECTION_SOUMISSION"] as LeadStage[]) expect(passeACorrection(s)).toBe(false);
  });
});

describe("tâche (L4-12)", () => {
  it("un titre par soumission, reconnu comme tâche de suivi (une seule ouverte par lead)", () => {
    expect(titreTacheChangements("SOU-2026-0001")).toContain("SOU-2026-0001");
    expect(estTacheSuivi({ titre: titreTacheChangements("SOU-2026-0001") })).toBe(true);
  });
  it("description : demande du client, préférence d'appel, aucun prix ajouté", () => {
    const d = descriptionTacheChangements({ texte: "Retirer la céramique", rappel: true, le: new Date("2026-12-16T15:00:00Z") });
    expect(d).toContain("Retirer la céramique");
    expect(d).toContain("préfère qu'on l'appelle");
    expect(d).not.toMatch(/\$/);
  });
});
