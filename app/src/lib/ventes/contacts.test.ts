import { describe, expect, it } from "vitest";
import { STATUTS_PAR_TYPE, clesCompactes, lireClesCompactes, etapeDe, filtrerContacts, resumer, selectionPourCampagne, statutPourAction, trierContacts, type ContactAffaires } from "./contacts";

const maintenant = new Date("2026-11-03T15:00:00Z");
const c = (o: Partial<ContactAffaires>): ContactAffaires => ({
  cle: `${o.type ?? "partenaire"}:${o.id ?? "x"}`, type: "partenaire", id: "x", nom: "Nom", detail: null, telephone: null, courriel: null,
  ville: null, statut: "NOUVEAU", etape: "nouveau", score: null, relanceAt: null, dernierContactAt: null,
  depuis: "2026-10-01T00:00:00Z", campagnable: false, href: null, carte: null, suivi: null, notes: null, ...o,
});

describe("étapes communes", () => {
  it("chaque statut propre a une étape, et une action de lot existe pour chaque sorte", () => {
    expect(etapeDe("partenaire", "INTERESSE")).toBe("discussion");
    expect(etapeDe("permis", "LEAD")).toBe("actif");
    expect(etapeDe("rbq", "REJECTED")).toBe("ecarte");
    expect(etapeDe("soustraitant", "RENCONTRE")).toBe("discussion");
    for (const [type, statuts] of Object.entries(STATUTS_PAR_TYPE)) {
      const vals = statuts.map((s) => s.valeur);
      for (const a of ["a_contacter", "contacte", "ecarte"] as const) {
        const st = statutPourAction(type as never, a);
        if (st !== null) expect(vals).toContain(st);
      }
    }
    expect(statutPourAction("soustraitant", "contacte")).toBeNull();
  });
});

describe("filtrer / trier / résumer", () => {
  const liste = [
    c({ id: "a", nom: "Sophie Gagné", type: "partenaire", relanceAt: "2026-11-01T00:00:00Z", courriel: "s@x.ca", campagnable: true }),
    c({ id: "b", nom: "Pavage Côté", type: "rbq", statut: "QUALIFIED", etape: "a_contacter", score: 95, ville: "Lévis", campagnable: true }),
    c({ id: "c", nom: "12 rue des Érables", type: "permis", score: 90, depuis: "2026-11-01T00:00:00Z" }),
    c({ id: "d", nom: "Céramique Roy", type: "soustraitant", statut: "INACTIF", etape: "ecarte", relanceAt: "2026-10-01T00:00:00Z" }),
    c({ id: "e", nom: "Courtier Intéressé", statut: "INTERESSE", etape: "discussion" }),
  ];
  it("recherche sans accents, par type, étape, relance due, courriel utilisable", () => {
    expect(filtrerContacts(liste, { q: "erables" }).map((x) => x.id)).toEqual(["c"]);
    expect(filtrerContacts(liste, { q: "pavage levis" }).map((x) => x.id)).toEqual(["b"]);
    expect(filtrerContacts(liste, { type: "rbq" }).map((x) => x.id)).toEqual(["b"]);
    expect(filtrerContacts(liste, { etape: "discussion" }).map((x) => x.id)).toEqual(["e"]);
    expect(filtrerContacts(liste, { vue: "relance" }, maintenant).map((x) => x.id)).toEqual(["a", "d"]);
    expect(filtrerContacts(liste, { vue: "campagnable" }).map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("ordre de travail : relance due, discussion, à contacter, nouveaux par score, écartés à la fin", () => {
    expect(trierContacts(liste, maintenant).map((x) => x.id)).toEqual(["a", "e", "b", "c", "d"]);
  });
  it("résumé : relance due d'un écarté non comptée ; nouveaux de la semaine", () => {
    const r = resumer(liste, maintenant);
    expect(r.relancesDues).toBe(1);
    expect(r.nouveaux7j).toBe(1);
    expect(r.parType).toEqual({ rbq: 1, permis: 1, partenaire: 2, soustraitant: 1, fournisseur: 0 });
    expect(r.campagnables).toBe(2);
  });
  it("une campagne ne reçoit jamais de permis ni de contact sans courriel utilisable", () => {
    expect(selectionPourCampagne([...liste, c({ id: "p", type: "permis", campagnable: true })])).toEqual([
      { type: "partenaire", id: "a" }, { type: "rbq", id: "b" },
    ]);
  });
});

describe("clés compactes (« Tout sélectionner »)", () => {
  it("aller-retour : clé, type, id, campagnable", () => {
    const l = [
      { cle: "partenaire:cma1", campagnable: true },
      { cle: "soustraitant:cmb2", campagnable: false },
      { cle: "fournisseur:cmc3", campagnable: false },
    ];
    expect(lireClesCompactes(clesCompactes(l))).toEqual([
      { cle: "partenaire:cma1", campagnable: true, type: "partenaire", id: "cma1" },
      { cle: "soustraitant:cmb2", campagnable: false, type: "soustraitant", id: "cmb2" },
      { cle: "fournisseur:cmc3", campagnable: false, type: "fournisseur", id: "cmc3" },
    ]);
  });
  it("liste vide", () => {
    expect(clesCompactes([])).toBe("");
    expect(lireClesCompactes("")).toEqual([]);
  });
});
