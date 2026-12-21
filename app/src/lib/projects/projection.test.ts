import { describe, expect, it } from "vitest";
import { calculerProjection, lireSeuil, prochaineEcheance, SEUIL_ECART_DEFAUT } from "./projection";

const base = { avancee: null, termine: false, facture: 0, encaisse: 0 };

describe("coût projeté et marge finale prévue", () => {
  it("budget complet, rien de dépassé : coût final = budget, écart nul, aucune alerte", () => {
    const p = calculerProjection({ ...base, vendu: 13000, prevu: { mainOeuvre: 5000, materiaux: 5000 }, reel: { mainOeuvre: 2000, materiaux: 4000 } });
    expect(p.coutPrevu).toBe(10000);
    expect(p.coutReel).toBe(6000);
    expect(p.coutATerminer).toBe(4000);
    expect(p.coutProjete).toBe(10000);
    expect(p.margeFinale).toBe(3000);
    expect(p.margeFinalePct).toBe(23.1);
    expect(p.margePrevuePct).toBe(23.1);
    expect(p.ecartPoints).toBe(0);
    expect(p.alerte).toBeNull();
  });

  it("un poste dépassé fait monter le coût final ; les autres gardent leur reste", () => {
    const p = calculerProjection({ ...base, vendu: 13000, prevu: { mainOeuvre: 5000, materiaux: 5000 }, reel: { mainOeuvre: 1000, materiaux: 6000 } });
    const mat = p.postes.find((x) => x.cle === "materiaux")!;
    expect(mat).toMatchObject({ resteAFaire: 0, coutFinal: 6000, ecart: 1000 });
    expect(p.postes.find((x) => x.cle === "mainOeuvre")).toMatchObject({ resteAFaire: 4000, coutFinal: 5000 });
    expect(p.coutProjete).toBe(11000);
    expect(p.margeFinalePct).toBe(15.4);
    expect(p.ecartPoints).toBe(-7.7);
    expect(p.alerte?.niveau).toBe("rouge");
    expect(p.alerte?.texte).toMatch(/7,7 points sous la marge prévue \(dépassement : matériaux\)/);
    expect(p.alerte?.texte).not.toMatch(/\$|\d{3,}/);
  });

  it("écart entre la moitié du seuil et le seuil : jaune ; seuil réglable", () => {
    const e = { ...base, vendu: 10000, prevu: { materiaux: 7000 }, reel: { materiaux: 7300 } };
    expect(calculerProjection(e).ecartPoints).toBe(-3);
    expect(calculerProjection(e).alerte?.niveau).toBe("jaune");
    expect(calculerProjection({ ...e, seuilEcartPoints: 10 }).alerte).toBeNull();
    expect(calculerProjection({ ...e, seuilEcartPoints: 2 }).alerte?.niveau).toBe("rouge");
  });

  it("engagé (bons de commande) : compté dans le coût à terminer, pris sur le reste", () => {
    const p = calculerProjection({ ...base, vendu: 10000, prevu: { materiaux: 5000 }, reel: { materiaux: 1000 }, engage: { materiaux: 1500 } });
    expect(p.postes.find((x) => x.cle === "materiaux")).toMatchObject({ engage: 1500, resteAFaire: 2500, coutFinal: 5000 });
    expect(p.coutATerminer).toBe(4000);
    expect(p.limites.some((l) => /bons de commande/.test(l))).toBe(false);
  });

  it("engagé plus grand que le reste du budget : le coût final dépasse le budget (sous-traitance), plus de limite « bons pas comptés »", () => {
    const p = calculerProjection({ ...base, vendu: 10000, prevu: { sousTraitance: 3000 }, reel: { sousTraitance: 500 }, engage: { sousTraitance: 3000 } });
    expect(p.postes.find((x) => x.cle === "sousTraitance")).toMatchObject({ engage: 3000, resteAFaire: 0, coutFinal: 3500, ecart: 500 });
    expect(p.engage).toBe(3000);
    expect(calculerProjection({ ...base, vendu: 10000, prevu: { materiaux: 100 }, reel: {} }).limites.some((l) => /bons de commande/.test(l))).toBe(false);
  });

  it("projet terminé : coût final = coût réel (marge réelle)", () => {
    const p = calculerProjection({ ...base, termine: true, vendu: 10000, prevu: { materiaux: 8000 }, reel: { materiaux: 6000 }, engage: { materiaux: 500 } });
    expect(p.coutProjete).toBe(6000);
    expect(p.coutATerminer).toBe(0);
    expect(p.margeFinale).toBe(4000);
  });

  it("sans soumission acceptée : pas de marge ; sans prévu : coût final = réel", () => {
    const p = calculerProjection({ ...base, vendu: null, prevu: null, reel: { mainOeuvre: 650 } });
    expect(p.margeFinale).toBeNull();
    expect(p.coutPrevu).toBeNull();
    expect(p.coutProjete).toBe(650);
    expect(p.alerte).toBeNull();
    expect(p.limites.join(" ")).toMatch(/aucune soumission acceptée/);
  });

  it("rythme de la main-d'œuvre : seulement entre 20 et 99 % d'avancée des tâches, hors total", () => {
    const e = { ...base, vendu: 10000, prevu: { mainOeuvre: 4000 }, reel: { mainOeuvre: 2000 } };
    expect(calculerProjection({ ...e, avancee: 40 }).resteMainOeuvreAuRythme).toBe(3000);
    expect(calculerProjection({ ...e, avancee: 40 }).coutProjete).toBe(4000);
    expect(calculerProjection({ ...e, avancee: 10 }).resteMainOeuvreAuRythme).toBeNull();
    expect(calculerProjection({ ...e, avancee: null }).resteMainOeuvreAuRythme).toBeNull();
  });

  it("facturé, encaissé et reste à facturer", () => {
    const p = calculerProjection({ ...base, vendu: 10000, prevu: { materiaux: 5000 }, reel: {}, facture: 2000, encaisse: 2299.5 });
    expect(p).toMatchObject({ facture: 2000, encaisse: 2299.5, resteAFacturer: 8000 });
  });
});

describe("seuil et échéance", () => {
  it("seuil : défaut prudent, borné", () => {
    expect(lireSeuil(null)).toBe(SEUIL_ECART_DEFAUT);
    expect(lireSeuil("abc")).toBe(SEUIL_ECART_DEFAUT);
    expect(lireSeuil("8")).toBe(8);
    expect(lireSeuil("0")).toBe(1);
    expect(lireSeuil("500")).toBe(50);
  });

  it("prochaine échéance : facture envoyée non soldée, la plus proche", () => {
    expect(prochaineEcheance([
      { numero: "FAC-3", statut: "ENVOYEE", total: 1000, paye: 0, dateEcheance: "2027-01-20" },
      { numero: "FAC-2", statut: "EN_RETARD", total: 1000, paye: 400, dateEcheance: new Date("2026-12-10T05:00:00Z") },
      { numero: "FAC-1", statut: "PAYEE", total: 1000, paye: 1000, dateEcheance: "2026-11-01" },
      { numero: "FAC-4", statut: "ENVOYEE", total: 500, paye: 500, dateEcheance: "2026-12-01" },
    ])).toEqual({ numero: "FAC-2", reste: 600, le: "2026-12-10" });
    expect(prochaineEcheance([])).toBeNull();
  });
});
