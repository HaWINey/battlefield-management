/** Plan 18 §7 règles 2 et 3, T3.7 — calculs des commissions (au cent), doublons de lead, purge, textos du RDV. */
import { describe, expect, it } from "vitest";
import { attribuable, contratPaye, csvPaie, montantCommission, tauxEffectif } from "./commissions";
import { deciderDoublon, normaliserAdresse, normaliserCourriel, normaliserTelephone, validerLeadPorte, type CandidatDoublon } from "./lead";
import { ajouterCompteurs, seuilsPurge } from "./purge";
import { DUREES_PURGE_DEPART, lireDuree, lireListe, lireTaux } from "./reglages";
import { fusionnerCreneaux, prochainEnvoiPermis, texteAutorise, texteConfirmationRdv } from "./rdv";
import { contientUnPrix } from "@/lib/marketing/publication";
import { instantQuebec } from "@/lib/fuseau-quebec";

const JOUR = 86_400_000;

describe("commission : montant au cent", () => {
  it("% du sous-total avant taxes, arrondi au cent", () => {
    expect(montantCommission(10_000, 0.05)).toBe(500);
    expect(montantCommission(12_345.67, 0.05)).toBe(617.28); // 617.2835
    expect(montantCommission(1_234.5, 0.075)).toBe(92.59); // 92.5875
    expect(montantCommission(0.1 + 0.2, 0.5)).toBe(0.15);
    expect(montantCommission(8_695.65, 0.035)).toBe(304.35); // 304.34775
    expect(montantCommission(100.01, 0.045)).toBe(4.5); // 4.50045
    expect(montantCommission(19_999.99, 0)).toBe(0);
  });
  it("demi-cent arrondi vers le haut, sans erreur de virgule flottante", () => {
    expect(montantCommission(1.01, 0.5)).toBe(0.51); // 0.505
    expect(montantCommission(2_000.1, 0.05)).toBe(100.01); // 100.005
  });
  it("taux : propre au vendeur, sinon celui de l'entreprise", () => {
    expect(tauxEffectif(0.07, 0.05)).toBe(0.07);
    expect(tauxEffectif(0, 0.05)).toBe(0);
    expect(tauxEffectif(null, 0.05)).toBe(0.05);
    expect(lireTaux("0.05")).toBe(0.05);
    expect(lireTaux("0,04")).toBe(0.04);
    expect(lireTaux("5")).toBeNull();
    expect(lireTaux("")).toBeNull();
  });
});

describe("commission due : contrat payé au complet", () => {
  it("toutes les factures non annulées PAYEE et Σ ≥ total − 1 $", () => {
    expect(contratPaye([{ statut: "PAYEE", total: 2_299.5 }, { statut: "PAYEE", total: 9_198 }], 11_497.5)).toBe(true);
    expect(contratPaye([{ statut: "PAYEE", total: 11_496.5 }], 11_497.5)).toBe(true); // 1 $ de tolérance
    expect(contratPaye([{ statut: "PAYEE", total: 11_496.49 }], 11_497.5)).toBe(false);
    expect(contratPaye([{ statut: "PAYEE", total: 2_299.5 }, { statut: "ENVOYEE", total: 9_198 }], 11_497.5)).toBe(false);
    expect(contratPaye([{ statut: "PAYEE", total: 11_497.5 }, { statut: "ANNULEE", total: 500 }], 11_497.5)).toBe(true);
    expect(contratPaye([], 100)).toBe(false);
    expect(contratPaye([{ statut: "ANNULEE", total: 100 }], 100)).toBe(false);
  });
});

describe("attribution : rien pour la même adresse dans les 12 mois avant le lead PAP", () => {
  const cree = new Date("2026-06-01T12:00:00Z");
  it("antérieur dans la fenêtre → pas de commission ; plus vieux ou postérieur → commission", () => {
    expect(attribuable(cree, [])).toBe(true);
    expect(attribuable(cree, [{ createdAt: new Date(cree.getTime() - 30 * JOUR) }])).toBe(false);
    expect(attribuable(cree, [{ createdAt: new Date(cree.getTime() - 366 * JOUR) }])).toBe(true);
    expect(attribuable(cree, [{ createdAt: new Date(cree.getTime() + JOUR) }])).toBe(true);
  });
});

describe("rapport de paie CSV", () => {
  it("séparateur ; et décimales à la virgule, BOM", () => {
    const csv = csvPaie([{ vendeurId: "v", vendeur: 'Jo "Le Cogneur"', heures: 31.5, tauxHoraire: 20, salaire: 630, nbCommissions: 2, commissions: 812.4, total: 1442.4 }], { debut: "2026-11-01", fin: "2026-11-15" });
    expect(csv.startsWith("﻿Période;Vendeur")).toBe(true);
    expect(csv).toContain('"2026-11-01 au 2026-11-15";"Jo ""Le Cogneur""";31,50;20,00;630,00;2;812,40;1442,40');
  });
});

describe("doublons de lead (règle 1)", () => {
  it("normalisation", () => {
    expect(normaliserTelephone("(418) 555-1234")).toBe("4185551234");
    expect(normaliserTelephone("+1 418 555 1234")).toBe("4185551234");
    expect(normaliserTelephone("555-1234")).toBeNull();
    expect(normaliserCourriel("  Jo@Exemple.CA ")).toBe("jo@exemple.ca");
    expect(normaliserCourriel("pas un courriel")).toBeNull();
    expect(normaliserAdresse("1234, rue Saint-Jean, Québec, G1R 1R5")).toBe("1234 st jean");
    expect(normaliserAdresse("1234 St-Jean")).toBe("1234 st jean");
    expect(normaliserAdresse("55 boulevard de l'Ormière")).toBe(normaliserAdresse("55 boul. de L'Ormière"));
    expect(normaliserAdresse("Rang sans numéro")).toBeNull();
  });
  const c = (x: Partial<CandidatDoublon>): CandidatDoublon => ({ type: "LEAD", id: "l", par: "adresse", actif: true, titre: "t", ...x });
  it("lead actif → rattacher (téléphone avant adresse) ; client → nouveau lead lié ; rien → nouveau", () => {
    expect(deciderDoublon([c({ id: "a", par: "adresse" }), c({ id: "b", par: "telephone" })])).toMatchObject({ action: "RATTACHER", lead: { id: "b" } });
    expect(deciderDoublon([c({ id: "a", actif: false, clientId: "k1" })])).toMatchObject({ action: "NOUVEAU", clientId: "k1" });
    expect(deciderDoublon([c({ type: "CLIENT", id: "k2" }), c({ id: "x", actif: false })])).toMatchObject({ action: "NOUVEAU", clientId: "k2" });
    expect(deciderDoublon([c({ type: "CLIENT", id: "k2" }), c({ id: "y", actif: true, par: "courriel" })])).toMatchObject({ action: "RATTACHER", lead: { id: "y" } });
    expect(deciderDoublon([])).toEqual({ action: "NOUVEAU", clientId: null });
  });
  it("fiche : nom, téléphone ou courriel, et consentement Loi 25 obligatoires", () => {
    const m = new Date("2026-11-24T15:00:00Z");
    const ok = { porteId: "p", nom: "Tremblay", telephone: "418 555-1234", consentementLe: "2026-11-24T14:58:00Z" };
    expect(validerLeadPorte(ok, m)).toBeNull();
    expect(validerLeadPorte({ ...ok, telephone: null }, m)).toMatch(/téléphone/);
    expect(validerLeadPorte({ ...ok, telephone: null, courriel: "a@b.ca" }, m)).toBeNull();
    expect(validerLeadPorte({ ...ok, consentementLe: "" }, m)).toMatch(/Loi 25/);
    expect(validerLeadPorte({ ...ok, nom: " " }, m)).toMatch(/Nom/);
  });
});

describe("purge Loi 25 (plan §6)", () => {
  it("durées de départ et seuils", () => {
    expect(DUREES_PURGE_DEPART).toEqual({ pasLa: 183, refus: 365, positions: 30, prospect: 183, notes: 365 });
    const m = new Date("2026-11-24T00:00:00Z");
    const s = seuilsPurge(DUREES_PURGE_DEPART, m);
    expect(s.positions.toISOString()).toBe("2026-10-25T00:00:00.000Z");
    expect(s.refus.getTime()).toBe(m.getTime() - 365 * JOUR);
    expect(lireDuree("90", 30)).toBe(90);
    expect(lireDuree("0", 30)).toBe(30);
    expect(lireDuree("abc", 30)).toBe(30);
    expect(lireListe('["u1","u2",3]')).toEqual(["u1", "u2"]);
    expect(lireListe("{")).toEqual([]);
  });
  it("compteurs anonymes cumulés par mois et par statut", () => {
    const r = ajouterCompteurs({ "2026-05": { PAS_LA: 2 } }, [{ mois: "2026-05", code: "PAS_LA" }, { mois: "2026-05", code: "PAS_INTERESSE" }, { mois: "2026-06", code: "PAS_LA" }]);
    expect(r).toEqual({ "2026-05": { PAS_LA: 3, PAS_INTERESSE: 1 }, "2026-06": { PAS_LA: 1 } });
  });
});

describe("RDV : texto et créneaux", () => {
  const debut = instantQuebec(2026, 11, 26, 14);
  it("confirmation : aucun prix, signée, heure de Québec", () => {
    const t = texteConfirmationRdv("Exemple Construction", "Julie", debut, "Exemple");
    expect(t).toMatch(/^Bonjour Julie, votre rendez-vous d'estimation gratuite avec Exemple Construction est confirmé le jeudi 26 novembre à 14 h 00\./);
    expect(t.endsWith("— Exemple")).toBe(true);
    expect(contientUnPrix(t)).toBe(false);
  });
  it("rien après 20 h ni avant 8 h ; heures de silence respectées", () => {
    expect(texteAutorise(instantQuebec(2026, 11, 24, 19, 59), "")).toBe(true);
    expect(texteAutorise(instantQuebec(2026, 11, 24, 20, 0), "")).toBe(false);
    expect(texteAutorise(instantQuebec(2026, 11, 24, 7, 59), "")).toBe(false);
    expect(texteAutorise(instantQuebec(2026, 11, 24, 8, 30), "21-09")).toBe(false);
    expect(prochainEnvoiPermis(instantQuebec(2026, 11, 24, 20, 10), "21-09").toISOString()).toBe(instantQuebec(2026, 11, 25, 9).toISOString());
    expect(prochainEnvoiPermis(instantQuebec(2026, 11, 24, 21, 10), "").toISOString()).toBe(instantQuebec(2026, 11, 25, 8).toISOString());
  });
  it("fusion des créneaux de plusieurs estimateurs : par heure, sans doublon", () => {
    const s = (h: number) => ({ start: instantQuebec(2026, 11, 26, h), end: instantQuebec(2026, 11, 26, h + 1) });
    const r = fusionnerCreneaux([{ estimateurId: "admin", estimateur: "L'admin", slots: [s(10), s(14)] }, { estimateurId: "assistant", estimateur: "Jean", slots: [s(9), s(10)] }], 3);
    expect(r.map((x) => `${x.estimateurId}@${x.libelle}`)).toEqual(["assistant@jeudi 26 novembre à 09 h 00", "admin@jeudi 26 novembre à 10 h 00", "admin@jeudi 26 novembre à 14 h 00"]);
  });
});
