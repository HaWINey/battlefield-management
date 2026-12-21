import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/organisation/db", () => ({ prismaOrg: vi.fn() }));

import { choisirProchainPas, libelleJob, quandLisible, titreTache } from "./prochain-pas";

// Samedi 5 décembre 2026, 16 h à Québec (21 h UTC).
const MAINTENANT = new Date("2026-12-05T21:00:00Z");
const quebec = (iso: string) => new Date(`${iso}-05:00`);

describe("quandLisible", () => {
  it("dit aujourd'hui, demain, le jour de la semaine, puis la date", () => {
    expect(quandLisible(quebec("2026-12-05T16:10"), MAINTENANT)).toBe("aujourd'hui 16 h 10");
    expect(quandLisible(quebec("2026-12-06T10:00"), MAINTENANT)).toBe("demain 10 h");
    expect(quandLisible(quebec("2026-12-07T10:00"), MAINTENANT)).toBe("lun. 7 déc., 10 h");
    expect(quandLisible(quebec("2026-12-20T10:00"), MAINTENANT)).toBe("20 déc., 10 h");
    expect(quandLisible(quebec("2027-04-15T09:00"), MAINTENANT, false)).toBe("15 avr. 2027");
  });
  it("compte les jours à l'heure de Québec, pas en UTC", () => {
    // 23 h à Québec le 5 = 4 h UTC le 6 : c'est encore aujourd'hui.
    expect(quandLisible(quebec("2026-12-05T23:00"), MAINTENANT)).toBe("aujourd'hui 23 h");
  });
});

describe("libelleJob / titreTache", () => {
  it("nomme le canal de chaque envoi", () => {
    expect(libelleJob({ type: "SUIVI_LEAD", payload: { canal: "texto" } }).libelle).toBe("Texto auto");
    expect(libelleJob({ type: "SUIVI_LEAD", payload: { canal: "courriel" } }).libelle).toBe("Courriel auto");
    expect(libelleJob({ type: "SUIVI_SOUMISSION", payload: { step: "5j" } }).libelle).toBe("Texto soumission auto 2 de 3");
    expect(libelleJob({ type: "SUIVI_SOUMISSION", payload: { step: "10j", canal: "courriel" } }).libelle).toBe("Courriel soumission auto 3 de 3");
    expect(libelleJob({ type: "SEND_SMS", payload: {} }).libelle).toBe("Texto prévu");
  });
  it("retire le pictogramme de tête", () => {
    expect(titreTache("✍️ Appeler Amélie : ouverte 3 fois")).toBe("Appeler Amélie : ouverte 3 fois");
    expect(titreTache("📞 Suivi lead")).toBe("Suivi lead");
  });
});

describe("choisirProchainPas", () => {
  const base = { stage: "NOUVEAU" as const, jobs: [], taches: [], rdv: null };

  it("rien de prévu → Aucun suivi prévu", () => {
    expect(choisirProchainPas(base, MAINTENANT)).toMatchObject({ niveau: "aucun", libelle: "Aucun suivi prévu" });
  });
  it("projet signé ou perdu → rien à montrer", () => {
    for (const stage of ["GAGNE", "EN_COURS", "FINI", "PERDU"] as const) expect(choisirProchainPas({ ...base, stage }, MAINTENANT)).toBeNull();
  });
  it("message automatique prévu → bleu, le plus proche", () => {
    const p = choisirProchainPas(
      { ...base, jobs: [{ type: "SUIVI_LEAD", runAt: quebec("2026-12-10T10:00"), payload: { canal: "texto" } }, { type: "SUIVI_LEAD", runAt: quebec("2026-12-07T10:00"), payload: { canal: "courriel" } }] },
      MAINTENANT,
    );
    expect(p).toMatchObject({ niveau: "auto", genre: "courriel", libelle: "Courriel auto · lun. 7 déc., 10 h" });
  });
  it("tâche en retard passe avant tout", () => {
    const p = choisirProchainPas(
      { ...base, jobs: [{ type: "SUIVI_LEAD", runAt: quebec("2026-12-06T10:00"), payload: { canal: "texto" } }], taches: [{ titre: "✍️ Obtenir une décision", echeance: quebec("2026-12-03T09:00") }] },
      MAINTENANT,
    );
    expect(p).toMatchObject({ niveau: "retard", libelle: "À toi : Obtenir une décision · en retard de 2 j" });
  });
  it("tâche d'aujourd'hui (ou sans échéance) → rose, avant les messages", () => {
    const p = choisirProchainPas({ ...base, jobs: [{ type: "SUIVI_LEAD", runAt: quebec("2026-12-05T18:00"), payload: { canal: "texto" } }], taches: [{ titre: "📞 Rappeler", echeance: null }] }, MAINTENANT);
    expect(p).toMatchObject({ niveau: "aujourdhui", libelle: "À toi : Rappeler · aujourd'hui" });
  });
  it("tâche à venir avant le message → gris, avec la date sans heure", () => {
    const p = choisirProchainPas(
      { ...base, stage: "PLUS_TARD", jobs: [], taches: [{ titre: "📞 Recontacter Guy", echeance: quebec("2027-04-15T09:00") }] },
      MAINTENANT,
    );
    expect(p).toMatchObject({ niveau: "plusTard", genre: "tache", libelle: "À toi : Recontacter Guy · 15 avr. 2027" });
  });
  it("RDV à venir compte comme prochain pas", () => {
    const p = choisirProchainPas({ ...base, stage: "RDV_BOOKE", rdv: quebec("2026-12-08T14:00") }, MAINTENANT);
    expect(p).toMatchObject({ niveau: "plusTard", genre: "rdv", libelle: "RDV · mar. 8 déc., 14 h" });
  });
  it("RDV passé ne compte pas", () => {
    expect(choisirProchainPas({ ...base, rdv: quebec("2026-12-04T14:00") }, MAINTENANT)?.niveau).toBe("aucun");
  });
});
