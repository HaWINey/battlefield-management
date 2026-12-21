import { describe, expect, it } from "vitest";
import { computeTotaux } from "./tax";

const ligne = (montant: number) => ({ montant, tauxTps: "0.05", tauxTvq: "0.09975" });

describe("computeTotaux (L2A-27)", () => {
  it("mode par défaut : taxe arrondie par ligne (inchangé pour les factures ordinaires)", () => {
    const t = computeTotaux([ligne(10.1), ligne(10.1), ligne(10.1)]);
    expect(t.sousTotal.toFixed(2)).toBe("30.30");
    expect(t.tps.toFixed(2)).toBe("1.53");
    expect(t.tvq.toFixed(2)).toBe("3.03");
  });

  it("mode total : taxe calculée une fois sur le sous-total, comme à la signature", () => {
    const t = computeTotaux([ligne(10.1), ligne(10.1), ligne(10.1)], { mode: "total" });
    expect(t.tps.toFixed(2)).toBe("1.52");
    expect(t.tvq.toFixed(2)).toBe("3.02");
    expect(t.total.toFixed(2)).toBe("34.84");
  });

  it("mode total : options retenues + rabais « ensemble » + rabais de signature rapide = total signé au cent près", () => {
    // Signature : 1 234,57 + 765,43 − 100 − 50 = 1 850,00 $ avant taxes → TPS 92,50, TVQ 184,54, total 2 127,04 $
    const t = computeTotaux([ligne(1234.57), ligne(765.43), ligne(-100), ligne(-50)], { mode: "total" });
    expect(t.sousTotal.toFixed(2)).toBe("1850.00");
    expect(t.tps.toFixed(2)).toBe("92.50");
    expect(t.tvq.toFixed(2)).toBe("184.54");
    expect(t.total.toFixed(2)).toBe("2127.04");
  });

  it("mode total : une ligne non taxable ne reçoit pas de taxe", () => {
    const t = computeTotaux([ligne(100), { montant: 50, tauxTps: 0, tauxTvq: 0 }], { mode: "total" });
    expect(t.tps.toFixed(2)).toBe("5.00");
    expect(t.tvq.toFixed(2)).toBe("9.98");
    expect(t.total.toFixed(2)).toBe("164.98");
  });
});
