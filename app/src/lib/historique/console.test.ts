import { describe, expect, it } from "vitest";
import { limitesApresRecharge } from "./console";
import { lienRechargeHistorique, TEXTE_RECHARGE_HISTORIQUE } from "@/lib/acces/quotas";

describe("H7 — recharge de l'enveloppe d'import", () => {
  it("ajoute aux limites actuelles (pages entières, $ au cent)", () => {
    expect(limitesApresRecharge({ pages: 1000, usd: 30 }, { pages: 1000, usd: 12.345 })).toEqual({ pages: 2000, usd: 42.35 });
    expect(limitesApresRecharge({ pages: 1000, usd: 30 }, { pages: 500, usd: 0 })).toEqual({ pages: 1500, usd: 30 });
  });
  it("refus lisibles : rien à ajouter, valeurs invalides, aucune limite à recharger", () => {
    expect(() => limitesApresRecharge({ pages: 1000, usd: 30 }, { pages: 0, usd: 0 })).toThrow(/Indiquez/);
    expect(() => limitesApresRecharge({ pages: 1000, usd: 30 }, { pages: -5, usd: 0 })).toThrow(/Pages/);
    expect(() => limitesApresRecharge({ pages: 1000, usd: 30 }, { pages: 1.5, usd: 0 })).toThrow(/Pages/);
    expect(() => limitesApresRecharge({ pages: 1000, usd: 30 }, { pages: 0, usd: 5000 })).toThrow(/Montant/);
    expect(() => limitesApresRecharge({ pages: null, usd: null }, { pages: 100, usd: 0 })).toThrow(/aucune limite/);
  });
  it("les alertes 80 / 100 % pointent vers la recharge", () => {
    expect(TEXTE_RECHARGE_HISTORIQUE).toMatch(/recharger l'enveloppe/i);
    expect(lienRechargeHistorique("org_x")).toMatch(/\/admin\/entreprises\/org_x\?onglet=historique$/);
  });
});
