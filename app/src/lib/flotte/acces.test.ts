import { describe, expect, it, vi } from "vitest";

// lib/session charge l'authentification : seule la règle des finances sert ici (même règle que permissions.ts « factures »).
vi.mock("@/lib/session", () => ({
  canEditFinance: (r: string) => ["SUPERADMIN", "ADMIN", "OFFICE", "COMPTABLE"].includes(r),
}));

import { Prisma } from "@prisma/client";
import { entretienVisible, ficheVisible, voitTraceur } from "./acces";

const fiche = {
  id: "v1",
  nom: "F-250",
  plaque: "ABC 123",
  prixAchat: new Prisma.Decimal(65000),
  dateAchat: new Date("2024-05-01T12:00:00Z"),
  vendorId: "f1",
  fixedAssetId: "a1",
  emplacementTraceur: "Sous le siège passager",
  moteur: "6,7 L",
};

describe("ficheVisible", () => {
  it("un employé (FIELD) ne voit ni le prix d'achat ni le traceur", () => {
    const v = ficheVisible(fiche, "FIELD");
    expect(v).not.toHaveProperty("prixAchat");
    expect(v).not.toHaveProperty("dateAchat");
    expect(v).not.toHaveProperty("fixedAssetId");
    expect(v).not.toHaveProperty("vendorId");
    expect(v).not.toHaveProperty("emplacementTraceur");
    expect(v.moteur).toBe("6,7 L");
    expect(v.plaque).toBe("ABC 123");
  });
  it("le bureau (OFFICE) voit le prix mais pas le traceur", () => {
    const v = ficheVisible(fiche, "OFFICE");
    expect(Number(v.prixAchat)).toBe(65000);
    expect(v).not.toHaveProperty("emplacementTraceur");
  });
  it("un administrateur voit le traceur à l'écran", () => {
    expect(ficheVisible(fiche, "ADMIN").emplacementTraceur).toBe("Sous le siège passager");
    expect(ficheVisible(fiche, "SUPERADMIN").emplacementTraceur).toBe("Sous le siège passager");
  });
  it("mcp: true retire TOUJOURS le traceur, même pour un SUPERADMIN", () => {
    for (const r of ["SUPERADMIN", "ADMIN", "OFFICE", "FIELD"] as const) expect(ficheVisible(fiche, r, { mcp: true })).not.toHaveProperty("emplacementTraceur");
  });
  it("ne modifie pas l'objet reçu", () => {
    ficheVisible(fiche, "FIELD", { mcp: true });
    expect(fiche.emplacementTraceur).toBe("Sous le siège passager");
    expect(Number(fiche.prixAchat)).toBe(65000);
  });
  it("voitTraceur : SUPERADMIN et ADMIN seulement", () => {
    expect(voitTraceur("SUPERADMIN")).toBe(true);
    expect(voitTraceur("ADMIN")).toBe(true);
    expect(voitTraceur("OFFICE")).toBe(false);
    expect(voitTraceur("FIELD")).toBe(false);
  });
});

describe("entretienVisible", () => {
  const e = { id: "e1", type: "HUILE", cout: 189.5, expenseId: "x1", billId: "b1", description: "Huile et filtre" };
  it("un employé ne voit ni le coût ni les liens comptables", () => {
    const r = entretienVisible(e, "FIELD");
    expect(r).not.toHaveProperty("cout");
    expect(r).not.toHaveProperty("expenseId");
    expect(r).not.toHaveProperty("billId");
    expect(r.description).toBe("Huile et filtre");
  });
  it("les finances voient le coût", () => {
    expect(entretienVisible(e, "OFFICE").cout).toBe(189.5);
    expect(entretienVisible(e, "ADMIN").billId).toBe("b1");
  });
});
