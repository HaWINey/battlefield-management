/** Scanner de factures — classement des doublons (code PUR). */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/receipt-ai", () => ({ EXPENSE_CATEGORIES: [] }));

import { classerDoublon, normaliserNumeroPiece, trierDoublons } from "./doublons";
import type { DoublonPossible } from "./types";

const recu = { numeroPiece: "F-00123", date: "2026-12-10", total: 114.98 };

describe("classerDoublon (même fournisseur)", () => {
  it("même numéro de pièce = certain, même sans le même total", () => {
    expect(classerDoublon(recu, { numeroPiece: "f 123", date: "2026-08-01", total: 5 })).toMatchObject({ certain: true });
  });
  it("même total le même jour = certain", () => {
    expect(classerDoublon(recu, { numeroPiece: null, date: "2026-12-10", total: 114.98 })).toMatchObject({ certain: true, raison: "même total le même jour" });
  });
  it("même total à 3 jours près = probable", () => {
    expect(classerDoublon(recu, { numeroPiece: "AUTRE", date: "2026-12-13", total: 114.98 })).toMatchObject({ certain: false, raison: "même total à 3 jours d'écart" });
  });
  it("même total à 4 jours, ou autre total = pas un doublon", () => {
    expect(classerDoublon(recu, { numeroPiece: null, date: "2026-12-14", total: 114.98 })).toBeNull();
    expect(classerDoublon(recu, { numeroPiece: null, date: "2026-12-10", total: 114.97 })).toBeNull();
  });
  it("sans date ni numéro : rien", () => {
    expect(classerDoublon({ numeroPiece: null, date: null, total: 10 }, { numeroPiece: null, date: "2026-12-10", total: 10 })).toBeNull();
  });
  it("numéro de pièce comparable", () => {
    expect(normaliserNumeroPiece(" no-000123 ")).toBe("NO123");
    expect(normaliserNumeroPiece("F-00123")).toBe(normaliserNumeroPiece("f 123"));
    expect(normaliserNumeroPiece("000123")).toBe("123");
  });
});

describe("trierDoublons", () => {
  it("certains d'abord", () => {
    const d = (id: string, certain: boolean, date: string): DoublonPossible => ({ type: "EXPENSE", id, numero: null, date, total: 1, fournisseur: null, raison: "", certain });
    expect(trierDoublons([d("a", false, "2026-12-12"), d("b", true, "2026-12-01")]).map((x) => x.id)).toEqual(["b", "a"]);
  });
});
