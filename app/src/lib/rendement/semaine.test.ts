import { describe, expect, it } from "vitest";
import {
  CIBLES_DEPART,
  INDICATEURS_SEMAINE,
  cibleAtteinte,
  cinqSemaines,
  cleSemaine,
  estCleSemaine,
  formater,
  fusionnerCibles,
  libelleSemaine,
  ligneSemaine,
  lireCibles,
  lireDecalage,
  moyenneSemaines,
  tendance,
  texteCible,
  validerCibles,
} from "./semaine";

const def = (cle: string) => INDICATEURS_SEMAINE.find((d) => d.cle === cle)!;

describe("Rendement — onglet Semaine (L7-05)", () => {
  it("semaine lundi 0 h → lundi suivant 0 h, heure de Québec ; défaut = semaine précédente complète", () => {
    // Dimanche 13 déc. 2026, 23 h 30 à Québec (lundi 4 h 30 UTC) : la semaine en cours est celle du 7 déc.
    const m = new Date("2026-12-14T04:30:00Z");
    const [choisie, ...avant] = cinqSemaines(m, -1);
    expect(choisie.jourDebut).toBe("2026-11-30");
    expect(choisie.jourFin).toBe("2026-12-06");
    expect(choisie.debut.toISOString()).toBe("2026-11-30T05:00:00.000Z");
    expect(choisie.fin.toISOString()).toBe("2026-12-07T05:00:00.000Z");
    expect(avant.map((p) => p.jourDebut)).toEqual(["2026-11-23", "2026-11-16", "2026-11-09", "2026-11-02"]);
    expect(cinqSemaines(m, 0)[0].jourDebut).toBe("2026-12-07");
    // Les 5 semaines se suivent sans trou ni chevauchement.
    const s = cinqSemaines(m, -1);
    for (let i = 0; i < 4; i++) expect(s[i + 1].fin).toEqual(s[i].debut);
  });

  it("semaine à cheval sur le retour à l'heure normale (1er nov. 2026)", () => {
    const [p] = cinqSemaines(new Date("2026-11-04T15:00:00Z"), -1);
    expect(p.jourDebut).toBe("2026-10-26");
    expect(p.debut.toISOString()).toBe("2026-10-26T04:00:00.000Z"); // 0 h HAE
    expect(p.fin.toISOString()).toBe("2026-11-02T05:00:00.000Z"); // 0 h HNE
  });

  it("clé ISO de la semaine (année du jeudi)", () => {
    expect(cleSemaine("2026-12-07")).toBe("2026-W50");
    expect(cleSemaine("2026-12-28")).toBe("2026-W53");
    expect(cleSemaine("2027-01-04")).toBe("2027-W01");
    expect(cleSemaine("2024-12-30")).toBe("2025-W01");
    expect(estCleSemaine("2026-W50")).toBe(true);
    expect(estCleSemaine("2026-W54")).toBe(false);
    expect(libelleSemaine({ jourDebut: "2026-12-07" })).toMatch(/^Semaine du 7 déc/);
  });

  it("décalage de l'URL : entier ≤ 0, défaut -1, borné à 2 ans", () => {
    expect(lireDecalage(undefined)).toBe(-1);
    expect(lireDecalage("abc")).toBe(-1);
    expect(lireDecalage("-3")).toBe(-3);
    expect(lireDecalage("2")).toBe(0);
    expect(lireDecalage(["-2"])).toBe(-2);
    expect(lireDecalage("-999")).toBe(-104);
  });

  it("moyenne sur 4 semaines avec des trous : une semaine sans donnée n'entre pas dans la moyenne", () => {
    expect(moyenneSemaines([10, null, 20, null])).toBe(15);
    expect(moyenneSemaines([0, 0, 3, 3])).toBe(1.5); // 0 est une valeur, pas un trou
    expect(moyenneSemaines([null, null, null, null])).toBeNull();
    expect(moyenneSemaines([])).toBeNull();
  });

  it("tendance selon le sens de l'indicateur", () => {
    expect(tendance(12, 10, "haut")).toBe("mieux");
    expect(tendance(8, 10, "haut")).toBe("moins bien");
    expect(tendance(4, 10, "bas")).toBe("mieux"); // délai plus court
    expect(tendance(15, 10, "bas")).toBe("moins bien");
    expect(tendance(10.1, 10, "haut")).toBe("pareil");
    expect(tendance(null, 10, "haut")).toBeNull();
    expect(tendance(10, null, "haut")).toBeNull();
    expect(cibleAtteinte(4, 5, "bas")).toBe(true);
    expect(cibleAtteinte(60, 70, "haut")).toBe(false);
    expect(cibleAtteinte(null, 70, "haut")).toBeNull();
  });

  it("cibles : départ marquées, réglées par-dessus, null retire la cible", () => {
    const depart = lireCibles(null);
    expect(depart.tauxRdv).toEqual({ valeur: 70, depart: true });
    expect(depart.delaiAppel).toEqual({ valeur: 5, depart: true });
    expect(depart.leadsValides).toEqual({ valeur: null, depart: false });
    const reglees = lireCibles(JSON.stringify({ tauxRdv: 60, deuxOptions: null, leadsValides: 25 }));
    expect(reglees.tauxRdv).toEqual({ valeur: 60, depart: false });
    expect(reglees.deuxOptions).toEqual({ valeur: null, depart: false });
    expect(reglees.leadsValides).toEqual({ valeur: 25, depart: false });
    expect(reglees.delaiAppel).toEqual({ valeur: CIBLES_DEPART.delaiAppel, depart: true });
    expect(lireCibles("pas du json").tauxRdv.depart).toBe(true);
  });

  it("validation et fusion des cibles", () => {
    expect(validerCibles({ tauxRdv: "65,5", carnetSemaines: 7 })).toEqual({ ok: true, cibles: { tauxRdv: 65.5, carnetSemaines: 7 } });
    expect(validerCibles({ inconnu: 3 }).ok).toBe(false);
    expect(validerCibles({ tauxRdv: 150 }).ok).toBe(false);
    expect(validerCibles({ delaiAppel: -1 }).ok).toBe(false);
    expect(validerCibles({ deuxOptions: null })).toEqual({ ok: true, cibles: { deuxOptions: null } });
    expect(JSON.parse(fusionnerCibles(JSON.stringify({ tauxRdv: 60 }), { delaiAppel: 4 }))).toEqual({ tauxRdv: 60, delaiAppel: 4 });
  });

  it("mise en forme", () => {
    expect(formater(null, "pct")).toBe("—");
    expect(formater(4.5, "minutes")).toBe("4,5 min");
    expect(formater(66.7, "pct")).toBe("66,7 %");
    expect(formater(12345.4, "argent").replace(/\s/g, " ")).toBe("12 345 $");
    expect(texteCible(70, def("tauxRdv"))).toBe("≥ 70 %");
    expect(texteCible(5, def("delaiAppel"))).toBe("≤ 5 min");
  });

  it("ligne : moyenne des 4 semaines d'avant, tendance ; instantané sans moyenne", () => {
    const c = (v: number | null) => ({ valeur: v, texte: String(v) });
    const l = ligneSemaine(def("tauxRdv"), [c(80), c(60), c(null), c(70), c(null)], { valeur: 70, depart: true });
    expect(l.precedentes).toEqual([60, null, 70, null]);
    expect(l.moyenne.valeur).toBe(65);
    expect(l.tendance).toBe("mieux");
    expect(l.atteinte).toBe(true);
    expect(l.cible.texte).toBe("≥ 70 %");
    const i = ligneSemaine(def("carnet"), [c(50000)], { valeur: null, depart: false });
    expect(i.instantane).toBe(true);
    expect(i.moyenne.valeur).toBeNull();
    expect(i.tendance).toBeNull();
  });
});
