import { describe, expect, it } from "vitest";
import { acompteDeLaSoumission, optionsRetenues, phraseResume } from "./start";
import { option, resultat } from "./fabrique-test";

/** Module 16 — R2 options retenues (jamais de devinette) et R9 montant du dépôt. */
describe("R2 — optionsRetenues", () => {
  const deux = resultat([option(1), option(2)]);
  it("lignes signées « Option n — … » / « Forfait (options …) »", () => {
    expect(optionsRetenues({ signedOptions: [{ description: "Option 2 — Pavé" }], nbLignes: 2 }, deux)).toEqual([2]);
    expect(optionsRetenues({ signedOptions: [{ description: "Forfait (options 1, 2) — Les deux" }], nbLignes: 3 }, deux)).toEqual([1, 2]);
    // Option signée absente de l'estimation : ignorée.
    expect(optionsRetenues({ signedOptions: [{ description: "Option 7 — ?" }, { description: "Option 1 — Cour" }], nbLignes: 2 }, deux)).toEqual([1]);
  });
  it("signedOptions null + forfait → options du forfait", () => {
    const r = resultat([option(1), option(2), option(3)], { options: [1, 3], jours: 4, prixSepares: 1, prixForfait: 1, economie: 0, tps: 0, tvq: 0, total: 1 });
    expect(optionsRetenues({ signedOptions: null, nbLignes: 4 }, r)).toEqual([1, 3]);
  });
  it("signedOptions null + plusieurs options sans forfait → null (rien n'est deviné)", () => {
    expect(optionsRetenues({ signedOptions: null, nbLignes: 2 }, deux)).toBeNull();
  });
  it("une seule option → celle-là", () => {
    expect(optionsRetenues({ signedOptions: null, nbLignes: 1 }, resultat([option(4)]))).toEqual([4]);
  });
  it("toutes les lignes retenues, autant que d'options, pas de gammes → toutes ; gammes → null", () => {
    const signees = [{ description: "Cour avant" }, { description: "Cour arrière" }];
    expect(optionsRetenues({ signedOptions: signees, nbLignes: 2 }, deux)).toEqual([1, 2]);
    const gammes = resultat([option(1, { groupeGamme: "g" }), option(2, { groupeGamme: "g" })]);
    expect(optionsRetenues({ signedOptions: signees, nbLignes: 2 }, gammes)).toBeNull();
    expect(optionsRetenues({ signedOptions: [signees[0]], nbLignes: 2 }, deux)).toBeNull();
  });
});

describe("R9 — acompteDeLaSoumission", () => {
  it("25 % de 4 599,00 $ = 1 149,75 $ (versements [25, 75])", () => {
    expect(acompteDeLaSoumission({ total: 4599, aiDraft: { draft: { versements: [25, 75] } } })).toBe(1149.75);
  });
  it("ancien brouillon : acomptePct seul", () => {
    expect(acompteDeLaSoumission({ total: 4599, aiDraft: { draft: { acomptePct: 30 } } })).toBe(1379.7);
  });
  it("aucune modalité → null (jamais inventé)", () => {
    expect(acompteDeLaSoumission({ total: 4599, aiDraft: null })).toBeNull();
    expect(acompteDeLaSoumission({ total: 4599, aiDraft: { draft: {} } })).toBeNull();
    expect(acompteDeLaSoumission({ total: 0, aiDraft: { draft: { versements: [25, 75] } } })).toBeNull();
  });
});

describe("phraseResume", () => {
  it("accords", () => {
    expect(phraseResume({ taches: 1, jalons: 2, achats: 0, equipements: 0, locations: 2, todos: 3, avertissements: [] })).toBe("Plan généré : 1 tâche, 0 article, 2 locations, 3 tâches administratives");
  });
});
