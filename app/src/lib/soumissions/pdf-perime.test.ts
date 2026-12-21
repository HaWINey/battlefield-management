import { describe, expect, it } from "vitest";
import { pdfPerime } from "./pdf-perime";

const aiDraft = { draft: { options: [{ numero: 1, titre: "Pavé-uni", ht: 1000 }, { numero: 2, titre: "Muret", ht: 500.5 }] } };
const lignes = [{ description: "Option 1 — Pavé-uni", montant: "1000.00" }, { description: "Option 2 — Muret", montant: "500.50" }];
const base = { pdfCustomPath: "a.pdf", signedAt: null, aiDraft, lignes };

describe("pdfPerime (L2A-32)", () => {
  it("lignes identiques au brouillon : le PDF est à jour", () => {
    expect(pdfPerime(base)).toBe(false);
  });
  it("ligne modifiée, ajoutée ou retirée à la main : PDF périmé", () => {
    expect(pdfPerime({ ...base, lignes: [lignes[0], { description: "Option 2 — Muret", montant: "650.00" }] })).toBe(true);
    expect(pdfPerime({ ...base, lignes: [lignes[0]] })).toBe(true);
    expect(pdfPerime({ ...base, lignes: [...lignes, { description: "Extra", montant: 10 }] })).toBe(true);
  });
  it("devis manuel, sans PDF, ou signé : jamais signalé", () => {
    expect(pdfPerime({ ...base, aiDraft: null, lignes: [lignes[0]] })).toBe(false);
    expect(pdfPerime({ ...base, pdfCustomPath: null, lignes: [lignes[0]] })).toBe(false);
    expect(pdfPerime({ ...base, signedAt: new Date(), lignes: [lignes[0]] })).toBe(false);
  });
});
