import { describe, expect, it } from "vitest";
import { AVANCE_AUTO, SEUIL_AUTO, decider, estComptePaiement, montantsExactsDepuisTtc, refusModifDepenseLiee, scorer, type Candidat } from "./rapprochement";

const j = (iso: string) => new Date(`${iso}T12:00:00Z`);
const cand = (o: Partial<Candidat> & { score: number }): Candidat => ({ type: "EXPENSE", id: "e1", numero: "DEP-0001", date: j("2026-11-20"), nom: null, ...o });

describe("score d'un candidat au même montant", () => {
  it("même jour + même marchand : score maximal", () => {
    expect(scorer({ date: j("2026-11-20"), contrepartie: "BRUNET 5120" }, { date: j("2026-11-20"), nom: "Pharmacie Brunet" })).toBe(100);
  });
  it("la date qui s'éloigne fait baisser le score ; à 10 jours il ne reste que la base", () => {
    const proche = scorer({ date: j("2026-11-20"), contrepartie: null }, { date: j("2026-11-19"), nom: null });
    const loin = scorer({ date: j("2026-11-20"), contrepartie: null }, { date: j("2026-11-12"), nom: null });
    expect(proche).toBeGreaterThan(loin);
    expect(scorer({ date: j("2026-11-20"), contrepartie: null }, { date: j("2026-11-10"), nom: null })).toBe(60);
  });
  it("un autre marchand ne gagne aucun point de nom", () => {
    const bon = scorer({ date: j("2026-11-20"), contrepartie: "CANAC QUEBEC" }, { date: j("2026-11-18"), nom: "Canac" });
    const autre = scorer({ date: j("2026-11-20"), contrepartie: "CANAC QUEBEC" }, { date: j("2026-11-18"), nom: "Rona" });
    expect(bon - autre).toBe(15);
  });
});

describe("décision : lier d'office, proposer, ou rien", () => {
  it("aucun candidat : rien (la transaction reste à classer)", () => {
    expect(decider([])).toEqual({ action: "RIEN" });
  });
  it("un seul candidat proche : lié d'office", () => {
    const d = decider([cand({ score: 90 })]);
    expect(d).toMatchObject({ action: "LIER", candidat: { id: "e1" } });
  });
  it("un seul candidat mais loin en date : proposé, pas lié", () => {
    expect(decider([cand({ score: SEUIL_AUTO - 1 })])).toMatchObject({ action: "PROPOSER" });
  });
  it("deux candidats au coude à coude (deux achats du même montant) : proposé, l'humain choisit", () => {
    const d = decider([cand({ id: "a", score: 88 }), cand({ id: "b", score: 88 - AVANCE_AUTO + 1 })]);
    expect(d).toMatchObject({ action: "PROPOSER", candidat: { id: "a" } });
  });
  it("deux candidats dont un nettement devant : lié au meilleur", () => {
    const d = decider([cand({ id: "b", score: 62 }), cand({ id: "a", score: 95 })]);
    expect(d).toMatchObject({ action: "LIER", candidat: { id: "a" } });
  });
});

describe("L2B-22 — montants exacts d'une dépense créée depuis le relevé", () => {
  it("TTC 113,00 $ avec TPS + TVQ : total exact au cent", () => {
    const m = montantsExactsDepuisTtc(113, 0.05, 0.09975);
    expect(m.total).toBe(113);
    expect(Math.round((m.ht + m.tps + m.tvq) * 100)).toBe(11300);
    expect(m.tps).toBe(Math.round(m.ht * 0.05 * 100) / 100);
  });
  it("une série de TTC retombe toujours sur le relevé", () => {
    for (let c = 100; c < 20000; c += 37) {
      const ttc = c / 100;
      const m = montantsExactsDepuisTtc(ttc, 0.05, 0.09975);
      expect(Math.round((m.ht + m.tps + m.tvq) * 100)).toBe(c);
    }
  });
  it("sans taxe : HT = TTC", () => {
    expect(montantsExactsDepuisTtc(42.5, 0, 0)).toEqual({ ht: 42.5, tps: 0, tvq: 0, total: 42.5 });
  });
});

describe("L2B-16 — dépense rapprochée : total verrouillé", () => {
  it("sans lien : permis ; même total : permis ; autre total : refus clair", () => {
    expect(refusModifDepenseLiee([], 10)).toBeNull();
    expect(refusModifDepenseLiee([{ montant: -114.98 }], "114.98")).toBeNull();
    expect(refusModifDepenseLiee([{ montant: -114.98 }], 115)).toMatch(/relevé de 114,98 \$ : déliez-la d'abord/);
  });
});

describe("L2B-27 — comptes de paiement", () => {
  const relies = new Set(["gl-relie"]);
  it("relié à un compte bancaire, trésorerie ou carte : oui ; charge ou client : non", () => {
    expect(estComptePaiement({ id: "gl-relie", type: "ACTIF", sousType: "Autre", nom: "Desjardins" }, relies)).toBe(true);
    expect(estComptePaiement({ id: "a", type: "ACTIF", sousType: "Trésorerie", nom: "Petite caisse" }, relies)).toBe(true);
    expect(estComptePaiement({ id: "b", type: "PASSIF", sousType: "Court terme", nom: "Carte de crédit à payer" }, relies)).toBe(true);
    expect(estComptePaiement({ id: "c", type: "ACTIF", sousType: "Court terme", nom: "Comptes clients" }, relies)).toBe(false);
    expect(estComptePaiement({ id: "d", type: "PASSIF", sousType: "Court terme", nom: "Comptes fournisseurs" }, relies)).toBe(false);
  });
});
