import { describe, expect, it } from "vitest";
import { erreurTermesRabais, libelleRabais, offreRabais, rabaisSur, tempsRestant, termesRabais, totauxAvecRabais, GRACE_RABAIS_MS } from "./soumission-rabais";
import { taxesSur } from "./soumission-choix";

const plat = (s: string) => s.replace(/[  ]/g, " ");
const H = 3_600_000;

describe("rabais de signature rapide", () => {
  it("5 % sur 7 900 $ : 395 $ de moins avant taxes, taxes calculées une fois sur 7 505 $", () => {
    const t = totauxAvecRabais(7900, { type: "POURCENTAGE", valeur: 5 });
    expect(t).toMatchObject({ htAvant: 7900, rabais: 395, ht: 7505, tps: 375.25, tvq: 748.62, ttc: 8628.87 });
    expect(t.economieTtc).toBe(454.16); // 9 083,03 − 8 628,87
    expect(t.ttc).toBe(taxesSur(7505).ttc);
  });
  it("montant fixe : jamais plus que le prix ; sans rabais = totaux d'avant", () => {
    expect(rabaisSur(1000, { type: "MONTANT", valeur: 250 })).toBe(250);
    expect(rabaisSur(100, { type: "MONTANT", valeur: 250 })).toBe(100);
    expect(rabaisSur(0, { type: "POURCENTAGE", valeur: 5 })).toBe(0);
    expect(totauxAvecRabais(7900, null)).toMatchObject({ rabais: 0, ttc: 9083.03, economieTtc: 0 });
  });
  it("termes : la soumission d'abord, puis l'entreprise ; désactivé par défaut ; « aucun » pour une soumission", () => {
    const org = { rabaisSignatureActif: true, rabaisSignatureHeures: 24, rabaisSignatureType: "POURCENTAGE", rabaisSignatureValeur: 5 };
    expect(termesRabais({}, org)).toEqual({ actif: true, heures: 24, type: "POURCENTAGE", valeur: 5 });
    expect(termesRabais({ rabaisActif: false }, org).actif).toBe(false);
    expect(termesRabais({ rabaisActif: true, rabaisType: "MONTANT", rabaisValeur: 250, rabaisHeures: 48 }, org)).toEqual({ actif: true, heures: 48, type: "MONTANT", valeur: 250 });
    expect(termesRabais({}, null).actif).toBe(false);
    expect(termesRabais({}, { ...org, rabaisSignatureActif: false }).actif).toBe(false);
    expect(termesRabais({}, { ...org, rabaisSignatureValeur: 0 }).actif).toBe(false);
  });
  it("offre : rien avant l'envoi, en cours jusqu'à la fin, terminée ensuite (tolérance du serveur)", () => {
    const debut = new Date("2026-12-01T15:00:00Z");
    const q = { rabaisActif: true, rabaisType: "POURCENTAGE", rabaisValeur: 5, rabaisDebutLe: debut, rabaisFinLe: new Date(debut.getTime() + 24 * H) };
    expect(offreRabais({ ...q, rabaisDebutLe: null, rabaisFinLe: null }, debut)).toBeNull();
    expect(offreRabais({ ...q, rabaisActif: false }, debut)).toBeNull();
    expect(offreRabais(q, new Date(debut.getTime() + 23 * H))?.etat).toBe("EN_COURS");
    expect(offreRabais(q, new Date(debut.getTime() + 24 * H + 60_000))?.etat).toBe("TERMINEE");
    expect(offreRabais(q, new Date(debut.getTime() + 24 * H + 60_000), GRACE_RABAIS_MS)?.etat).toBe("EN_COURS");
    expect(offreRabais(q, new Date(debut.getTime() + 24 * H + 5 * 60_000), GRACE_RABAIS_MS)?.etat).toBe("TERMINEE");
  });
  it("saisie : bornes refusées", () => {
    expect(erreurTermesRabais({ heures: 24, type: "POURCENTAGE", valeur: 5 })).toBeNull();
    expect(erreurTermesRabais({ valeur: 60, type: "POURCENTAGE" })).toMatch(/50 %/);
    expect(erreurTermesRabais({ heures: 0 })).toMatch(/délai/);
    expect(erreurTermesRabais({ type: "GRATUIT" })).toMatch(/type/);
    expect(erreurTermesRabais({ valeur: -1 })).toMatch(/positive/);
  });
  it("textes : libellé et temps restant", () => {
    expect(plat(libelleRabais({ type: "POURCENTAGE", valeur: 5 }))).toBe("5 %");
    expect(plat(libelleRabais({ type: "POURCENTAGE", valeur: 7.5 }))).toBe("7,5 %");
    expect(plat(libelleRabais({ type: "MONTANT", valeur: 250 }))).toBe("250,00 $");
    expect(tempsRestant(23 * H + 4 * 60_000 + 9_000)).toBe("23 h 04 min 09 s");
    expect(tempsRestant(2 * 24 * H + 3 * H + 15 * 60_000)).toBe("2 j 03 h 15 min");
    expect(tempsRestant(-5)).toBe("00 h 00 min 00 s");
  });
});
