import { describe, expect, it } from "vitest";
import {
  choixDuBrouillon,
  economieForfait,
  erreurForfait,
  lignesDevis,
  modeSignature,
  taxesSur,
  totauxDevis,
  validerChoixSignature,
  type LigneDevis,
} from "./soumission-choix";

// Chiffres de la soumission de référence « Sainte-Croix » (Luc).
const sainteCroix = {
  acomptePct: 20,
  options: [
    { numero: 1, titre: "Escalier", ht: 3845 },
    { numero: 2, titre: "Salle de bain", ht: 17900 },
  ],
  forfait: { titre: "Les deux projets", options: [1, 2], ht: 20723.33 },
};

describe("taxes — règle unique de la signature", () => {
  it("projet 1 seul", () => expect(taxesSur(3845)).toEqual({ ht: 3845, tps: 192.25, tvq: 383.54, ttc: 4420.79 }));
  it("projet 2 seul", () => expect(taxesSur(17900)).toEqual({ ht: 17900, tps: 895, tvq: 1785.53, ttc: 20580.53 }));
  it("forfait", () => expect(taxesSur(20723.33)).toEqual({ ht: 20723.33, tps: 1036.17, tvq: 2067.15, ttc: 23826.65 }));
});

describe("forfait de Sainte-Croix", () => {
  it("total 23 826,65 $ et acompte 4 765,33 $", () => {
    const t = totauxDevis(sainteCroix);
    expect(t.ttc).toBe(23826.65);
    expect(t.acompte).toBe(4765.33);
    expect(t.solde).toBe(19061.32);
  });
  it("économie 1 174,67 $ taxes incluses", () => expect(economieForfait(sainteCroix)).toBe(1174.67));
  it("ligne négative du forfait = −1 021,67 $ avant taxes", () => {
    const l = lignesDevis(sainteCroix);
    expect(l).toHaveLength(3);
    expect(l[2]).toEqual({ description: "Forfait (options 1, 2) — Les deux projets : économie", montant: -1021.67, role: null, groupe: null, requiert: [], parDefaut: false });
  });
  it("choix offerts : chaque projet seul puis le forfait", () => {
    const c = choixDuBrouillon(sainteCroix);
    expect(c.map((x) => [x.libelle, x.montants.ttc])).toEqual([
      ["Projet 1 seul · Escalier", 4420.79],
      ["Projet 2 seul · Salle de bain", 20580.53],
      ["Forfait · Les deux projets", 23826.65],
    ]);
  });
  it("forfait refusé s'il ne coûte pas moins que les projets séparés", () => {
    expect(erreurForfait({ ...sainteCroix, forfait: { ...sainteCroix.forfait, ht: 21745 } })).toBe(
      "Forfait : le prix (21\u00a0745,00\u00a0$ avant taxes) doit être plus bas que les options faites séparément (21\u00a0745,00\u00a0$).",
    );
    expect(erreurForfait({ ...sainteCroix, forfait: { ...sainteCroix.forfait, options: [1] } })).toMatch(/deux options/);
    expect(erreurForfait(sainteCroix)).toBeNull();
  });
});

describe("sans forfait — comportement d'avant", () => {
  const d = { acomptePct: 20, options: [{ numero: 1, titre: "A", ht: 3845 }, { numero: 2, titre: "B", ht: 17900 }] };
  it("totaux = toutes les options, taxes calculées une fois", () => {
    const t = totauxDevis(d);
    expect(t.ht).toBe(21745);
    expect(t.ttc).toBe(taxesSur(21745).ttc);
  });
  it("lignes = une par option", () => expect(lignesDevis(d).map((l) => l.description)).toEqual(["Option 1 — A", "Option 2 — B"]));
});

describe("signature — choix exclusifs déduits des LIGNES", () => {
  const lignes: LigneDevis[] = lignesDevis(sainteCroix).map((l, i) => ({ id: `l${i}`, ...l }));
  it("mode exclusif : forfait, projet 1 seul, projet 2 seul", () => {
    const m = modeSignature(lignes);
    expect(m.mode).toBe("exclusif");
    if (m.mode !== "exclusif") return;
    expect(m.choix.map((c) => [c.cle, c.ids, c.montants.ttc])).toEqual([
      ["forfait", ["l0", "l1", "l2"], 23826.65],
      ["option-1", ["l0"], 4420.79],
      ["option-2", ["l1"], 20580.53],
    ]);
    expect(m.choix.map((c) => c.libelle)).toEqual(["Forfait · Les deux projets", "Projet 1 seul · Escalier", "Projet 2 seul · Salle de bain"]);
  });
  it("accepte exactement un choix offert", () => {
    expect(validerChoixSignature(lignes, ["l2", "l0", "l1"])).toEqual({ ids: ["l0", "l1", "l2"] });
    expect(validerChoixSignature(lignes, ["l1"])).toEqual({ ids: ["l1"] });
  });
  it("refuse les deux projets SANS le rabais, le rabais seul, ou un mélange", () => {
    for (const ids of [["l0", "l1"], ["l2"], ["l0", "l2"], [], ["zz"]]) {
      expect(validerChoixSignature(lignes, ids)).toHaveProperty("erreur");
    }
  });
  it("devis d'avant (options seules) : cases libres, inchangé", () => {
    const anciennes: LigneDevis[] = [
      { id: "a", description: "Option 1 — Pavé", montant: 5000 },
      { id: "b", description: "Option 2 — Muret", montant: 3000 },
    ];
    expect(modeSignature(anciennes).mode).toBe("libre");
    expect(validerChoixSignature(anciennes, ["a", "b"])).toEqual({ ids: ["a", "b"] });
    expect(validerChoixSignature(anciennes, ["b"])).toEqual({ ids: ["b"] });
  });
  it("devis simple : aucune sélection", () => {
    expect(modeSignature([{ id: "a", description: "Pavé uni", montant: 5000 }]).mode).toBe("aucun");
  });
});

describe("3 gammes — options au choix", () => {
  const lignes = [
    { id: "a", description: "Option 1 — Patio 400 pi² — Économique", montant: 9000 },
    { id: "b", description: "Option 2 — Patio 400 pi² — Standard", montant: 10000 },
    { id: "c", description: "Option 3 — Patio 400 pi² — Haut de gamme", montant: 14000 },
  ];
  it("signature : UN seul choix parmi les gammes, chacune à son prix", () => {
    const m = modeSignature(lignes);
    expect(m.mode).toBe("exclusif");
    if (m.mode !== "exclusif") return;
    expect(m.choix.map((c) => [c.libelle, c.ids, c.montants.ht])).toEqual([
      ["Patio 400 pi² — Économique", ["a"], 9000], ["Patio 400 pi² — Standard", ["b"], 10000], ["Patio 400 pi² — Haut de gamme", ["c"], 14000],
    ]);
  });
  it("refuse deux gammes à la fois ; accepte une seule", () => {
    expect(validerChoixSignature(lignes, ["a", "b"])).toHaveProperty("erreur");
    expect(validerChoixSignature(lignes, ["c"])).toEqual({ ids: ["c"] });
  });
  it("deux gammes envoyées sur trois : encore un seul choix", () => {
    expect(modeSignature(lignes.slice(1)).mode).toBe("exclusif");
  });
  it("options ordinaires (sans gamme) ou gamme en double : cases libres, comme avant", () => {
    expect(modeSignature([{ id: "a", description: "Option 1 — A", montant: 1 }, { id: "b", description: "Option 2 — B — Standard", montant: 2 }]).mode).toBe("libre");
    expect(modeSignature([{ id: "a", description: "Option 1 — A — Standard", montant: 1 }, { id: "b", description: "Option 2 — B — Standard", montant: 2 }]).mode).toBe("libre");
  });
  it("totaux du devis : le prix du milieu (Standard), jamais la somme des gammes", () => {
    const d = { options: [{ numero: 1, titre: "x — Économique", ht: 9000 }, { numero: 2, titre: "x — Standard", ht: 10000 }, { numero: 3, titre: "x — Haut de gamme", ht: 14000 }], structure: "EXCLUSIVES", acomptePct: 20 };
    expect(totauxDevis(d).ht).toBe(10000);
    expect(totauxDevis({ ...d, structure: "A_LA_CARTE" }).ht).toBe(33000);
  });
});
