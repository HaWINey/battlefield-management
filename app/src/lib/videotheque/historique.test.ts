import { describe, expect, it } from "vitest";
import { VERSIONS_GARDEES, cleCase, empilerVersion, lireHistorique, memeCase, statsCase, typeExplique, type CaseVideo } from "./modele";

const c = (o: Partial<CaseVideo> = {}): CaseVideo => ({ documentId: "doc1", url: null, posterId: null, titre: "Avant vos travaux", actif: false, actifDepuis: null, ...o });

describe("historique de la vidéothèque (phase 2 VID)", () => {
  it("empile l'ancienne valeur, la plus récente d'abord, avec qui et quand", () => {
    const t0 = new Date("2026-12-01T12:00:00Z");
    let h = empilerVersion({}, "AVANT_TRAVAUX", "EXTERIEUR", null, c(), "L'admin", t0);
    h = empilerVersion(h, "AVANT_TRAVAUX", "EXTERIEUR", c(), c({ documentId: "doc2" }), "Claude", new Date("2026-12-01T13:00:00Z"));
    const v = h[cleCase("AVANT_TRAVAUX", "EXTERIEUR")]!;
    expect(v).toHaveLength(2);
    expect(v[0].par).toBe("Claude");
    expect(v[0].avant?.documentId).toBe("doc1");
    expect(v[1].avant).toBeNull();
    expect(v[0].id).not.toBe(v[1].id);
  });

  it("n'empile rien si la case n'a pas changé (actifDepuis ignoré)", () => {
    const h = empilerVersion({}, "APRES_TRAVAUX", "INTERIEUR", c({ actifDepuis: "2026-11-30T00:00:00Z" }), c(), "L'admin");
    expect(h).toEqual({});
    expect(memeCase(null, null)).toBe(true);
    expect(memeCase(c(), null)).toBe(false);
  });

  it(`garde au plus ${VERSIONS_GARDEES} versions par case`, () => {
    let h = {};
    for (let i = 0; i < VERSIONS_GARDEES + 5; i++) h = empilerVersion(h, "AVANT_RENCONTRE", "INTERIEUR", c({ titre: `v${i}` }), c({ titre: `v${i + 1}` }), "L'admin", new Date(1_800_000_000_000 + i));
    expect(lireHistorique(JSON.stringify(h))[cleCase("AVANT_RENCONTRE", "INTERIEUR")]).toHaveLength(VERSIONS_GARDEES);
  });

  it("relit un JSON abîmé sans planter et ignore les entrées invalides", () => {
    expect(lireHistorique("pas du json")).toEqual({});
    expect(lireHistorique(null)).toEqual({});
    const h = lireHistorique(JSON.stringify({ "AVANT_TRAVAUX:INTERIEUR": [{ id: "a", le: "2026-12-01T00:00:00Z", par: "L'admin", avant: { documentId: "d", url: "javascript:alert(1)", titre: "" } }, { pasbon: 1 }], "X:Y": [] }));
    const v = h[cleCase("AVANT_TRAVAUX", "INTERIEUR")]!;
    expect(v).toHaveLength(1);
    expect(v[0].avant?.url).toBeNull();
    expect(v[0].avant?.titre).toBe("Préparer le début de vos travaux");
  });
});

describe("statistiques d'une case", () => {
  it("compte les envois réussis, ceux vus, et le visionnement moyen", () => {
    expect(statsCase([])).toEqual({ envois: 0, vus: 0, progressionMoyenne: 0 });
    expect(
      statsCase([
        { statut: "ENVOYE", vues: 2, progression: 100 },
        { statut: "ENVOYE", vues: 0, progression: 0 },
        { statut: "ECHEC", vues: 0, progression: 0 },
        { statut: "ENVOYE", vues: 1, progression: 50 },
      ]),
    ).toEqual({ envois: 3, vus: 2, progressionMoyenne: 50 });
  });
});

describe("type expliqué", () => {
  it("donne la source qui a décidé, et le défaut quand il n'y en a aucune", () => {
    expect(typeExplique({ typeSoumission: "EXTERIEUR" })).toEqual({ type: "EXTERIEUR", raison: "type de la soumission (EXTERIEUR)" });
    expect(typeExplique({ categorieCode: "TERRASSEMENT" }).type).toBe("EXTERIEUR");
    expect(typeExplique({ secteur: "PAVAGE" }).raison).toContain("secteur");
    expect(typeExplique({})).toEqual({ type: null, raison: expect.stringContaining("INTERIEUR par défaut") });
  });
});
