import { describe, it, expect } from "vitest";
import { CUISINE } from "./exemples";
import { calculerPlan } from "./geometrie";
import { rendrePlanCalculeSvg } from "./plan-svg";
import { construireScene3d } from "./scene-3d";
import { impactRetrait, messageImpact, nomParDefaut, vueVariante, type VarianteSaisie } from "./variantes";

const V = (p: Partial<VarianteSaisie>): VarianteSaisie => ({
  id: "v1", nom: "Option A", ordre: 1, partirDeZero: false, finiArmoires: null, finiComptoir: null, finiPlancher: null,
  notes: null, mursRetires: [], elementsRetires: [], elements: [], ...p,
});

describe("variantes — la vue se recalcule depuis la pièce, jamais une mesure copiée", () => {
  it("variante vide = pièce identique", () => {
    const v = vueVariante(CUISINE, V({}));
    expect(v.saisie).toEqual(CUISINE);
    expect(v.mursRetires.size).toBe(0);
  });

  it("un mur retiré reste dans la saisie (sa cote est celle de la pièce) et est marqué", () => {
    const v = vueVariante(CUISINE, V({ mursRetires: ["m2"] }));
    expect(v.saisie.murs).toEqual(CUISINE.murs);
    expect([...v.mursRetires]).toEqual(["m2"]);
  });

  it("une marque vers un mur qui n'existe plus dans la pièce est ignorée", () => {
    expect(vueVariante(CUISINE, V({ mursRetires: ["disparu"] })).mursRetires.size).toBe(0);
  });

  it("une mesure corrigée dans la pièce est vue telle quelle par la variante", () => {
    const corrigee = { ...CUISINE, murs: CUISINE.murs.map((m, i) => (i === 0 ? { ...m, longueur: { mm: 1234, etat: "CONFIRMEE" as const } } : m)) };
    expect(vueVariante(corrigee, V({ mursRetires: ["m2"] })).saisie.murs[0].longueur.mm).toBe(1234);
  });

  it("élément retiré : masqué ; partir de zéro : l'aménagement part, l'architecture reste", () => {
    const r = vueVariante(CUISINE, V({ elementsRetires: ["e2"] }));
    expect(r.masques.get("e2")).toBe("retire");
    expect(r.saisie.elements.some((e) => e.ref === "e2")).toBe(false);
    const z = vueVariante(CUISINE, V({ partirDeZero: true }));
    const restants = z.saisie.elements.map((e) => e.type).sort();
    expect(restants).toEqual(["FENETRE", "OUVERTURE", "PORTE", "PORTE", "RADIATEUR"]);
  });

  it("finis : enregistrés si connus, défaut sinon", () => {
    expect(vueVariante(CUISINE, V({ finiArmoires: "inconnu" })).finis.armoires).toBe("blanc");
  });
});

describe("variantes — confirmation de retrait dans la Pièce", () => {
  const vs = [V({ id: "a", nom: "Option A" }), V({ id: "b", nom: "Option B", mursRetires: ["m2"], elementsRetires: ["e2"] })];

  it("aucune variante concernée → aucun message (donc aucune fenêtre)", () => {
    expect(messageImpact("Le mur 1", impactRetrait(vs, { mur: "m1" }))).toBeNull();
    expect(messageImpact("x", impactRetrait([], { mur: "m2" }))).toBeNull();
  });

  it("nomme la variante qui marquait le mur retiré", () => {
    expect(messageImpact("Le mur 2", impactRetrait(vs, { mur: "m2" }))).toBe("Le mur 2 est retiré dans « Option B ».");
    expect(messageImpact("Évier", impactRetrait(vs, { element: "e2" }))).toBe("Évier est retiré dans « Option B ».");
  });

  it("nomme les éléments de variante qui deviendraient non placés (lot 2)", () => {
    const m = messageImpact("Le mur 2", impactRetrait(vs, { mur: "m2" }, [{ varianteId: "a", murRef: "m2" }, { varianteId: "a", murRef: "m2" }]));
    expect(m).toBe("Le mur 2 est retiré dans « Option B » et porte 2 éléments de « Option A », qui deviendront non placés.");
  });

  it("noms par défaut", () => {
    expect(nomParDefaut([])).toBe("Option A");
    expect(nomParDefaut(["Option A", "Option C"])).toBe("Option B");
  });
});

describe("variantes — plan 2D et 3D", () => {
  const plan = calculerPlan(CUISINE);
  it("sans option, le plan est octet pour octet celui d'avant", () => {
    expect(rendrePlanCalculeSvg(plan, { unite: "cm" })).toBe(rendrePlanCalculeSvg(plan, { unite: "cm", mursRetires: new Set() }));
  });
  it("mur retiré : pointillé rouge + mention « retiré »", () => {
    const svg = rendrePlanCalculeSvg(plan, { unite: "cm", mursRetires: new Set(["m2"]) });
    expect(svg).toContain('stroke="#dc2626"');
    expect(svg).toContain("stroke-dasharray");
    expect(svg).toContain(">retiré<");
  });
  it("la 3D omet le mur retiré et le dit dans les suppositions", () => {
    const s = construireScene3d(CUISINE, plan, "cm", { mursRetires: new Set(["m2"]) });
    expect(s.boites.some((b) => b.murRef === "m2")).toBe(false);
    expect(construireScene3d(CUISINE, plan).boites.some((b) => b.murRef === "m2")).toBe(true);
    expect(s.suppositions.some((x) => x.includes("retiré dans cette variante"))).toBe(true);
  });
});

import { uniteDepuisMemoire } from "./unites";
describe("unité mémorisée", () => {
  it("po mémorisé → po ; rien ou invalide → cm (comme avant)", () => {
    expect(uniteDepuisMemoire("po")).toBe("po");
    expect(uniteDepuisMemoire("cm")).toBe("cm");
    expect(uniteDepuisMemoire(null)).toBe("cm");
    expect(uniteDepuisMemoire("pouces")).toBe("cm");
    expect(uniteDepuisMemoire("")).toBe("cm");
  });
});

describe("lot 2 — éléments proposés", () => {
  const ilot = { ref: "p1", type: "ARMOIRE_BASSE" as const, nom: "Armoire proposée", murRef: "m2", position: { mm: 300, etat: "ESTIMEE" as const }, coin: null, relation: null, referenceRef: null,
    largeur: { mm: 900, etat: "ESTIMEE" as const }, profondeur: { mm: 600, etat: "ESTIMEE" as const }, hauteur: { mm: 900, etat: "ESTIMEE" as const }, hauteurSol: { mm: 0, etat: "ESTIMEE" as const }, note: null };

  it("la vue ajoute les éléments proposés, marqués, sans toucher aux éléments de la pièce", () => {
    const v = vueVariante(CUISINE, V({}), [ilot]);
    expect(v.saisie.elements.length).toBe(CUISINE.elements.length + 1);
    expect([...v.proposes]).toEqual(["p1"]);
    expect(v.saisie.elements.slice(0, CUISINE.elements.length)).toEqual(CUISINE.elements);
  });

  it("mur disparu de la pièce → l'élément proposé devient non placé ; repère masqué → lien retiré", () => {
    expect(vueVariante(CUISINE, V({}), [{ ...ilot, murRef: "disparu" }]).saisie.elements.at(-1)!.murRef).toBeNull();
    const relatif = { ...ilot, relation: "A_DROITE_DE" as const, referenceRef: "e2" };
    expect(vueVariante(CUISINE, V({ elementsRetires: ["e2"] }), [relatif]).saisie.elements.at(-1)!.referenceRef).toBeNull();
    expect(vueVariante(CUISINE, V({}), [relatif]).saisie.elements.at(-1)!.referenceRef).toBe("e2");
  });

  it("confirmation : un élément de la pièce servant de repère est nommé", () => {
    const vs = [V({ id: "a", nom: "Option A", elements: [{ ...ilot, relation: "A_DROITE_DE", referenceRef: "e2" }] })];
    expect(messageImpact("Évier", impactRetrait(vs, { element: "e2" }), "element")).toBe("Évier sert de repère à 1 élément de « Option A », qui deviendra non placé.");
    expect(messageImpact("Le mur 2", impactRetrait(vs, { mur: "m2" }))).toBe("Le mur 2 porte 1 élément de « Option A », qui deviendra non placé.");
    expect(messageImpact("Le mur 1", impactRetrait(vs, { mur: "m1" }))).toBeNull();
  });

  it("plan : style proposé (fuchsia + légende), et sans option rien ne change", () => {
    const v = vueVariante(CUISINE, V({}), [ilot]);
    const p = calculerPlan(v.saisie);
    const avec = rendrePlanCalculeSvg(p, { unite: "cm", elementsProposes: v.proposes });
    expect(avec).toContain("#c026d3");
    expect(avec).toContain(">proposé<");
    expect(rendrePlanCalculeSvg(calculerPlan(CUISINE), { unite: "cm" })).toBe(rendrePlanCalculeSvg(calculerPlan(CUISINE), { unite: "cm", elementsProposes: new Set() }));
    expect(rendrePlanCalculeSvg(calculerPlan(CUISINE), { unite: "cm" })).not.toContain("#c026d3");
  });

  it("3D : boîtes de l'élément proposé marquées, listé à part (pas « dimensions types »)", () => {
    const v = vueVariante(CUISINE, V({}), [ilot]);
    const s = construireScene3d(v.saisie, calculerPlan(v.saisie), "cm", { elementsProposes: v.proposes });
    expect(s.boites.filter((b) => b.propose).map((b) => b.id)).toEqual(["el-p1", "comptoir-p1"]);
    expect(s.suppositions.some((x) => x.startsWith("1 élément proposé"))).toBe(true);
    expect(construireScene3d(CUISINE).boites.some((b) => b.propose)).toBe(false);
  });
});
