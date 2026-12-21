import { describe, it, expect } from "vitest";
import type { ElementSaisie, FicheSaisie, Mesure, MurSaisie } from "../types";
import { NON_MESUREE } from "../types";
import { appliquerProposition, poserSurMur, raisonDeRejet, validerProposition, type Proposition } from "./proposition";

// ── Une cuisine déjà mesurée : 4 murs CONFIRMÉS (comme celle de Gaston) + 2 éléments existants ──
const C = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });
const mur = (ref: string, direction: MurSaisie["direction"], mm: number | null): MurSaisie =>
  ({ ref, direction, longueur: mm === null ? NON_MESUREE : C(mm), nom: null, note: null });
const el = (p: Partial<ElementSaisie> & Pick<ElementSaisie, "ref" | "type">): ElementSaisie => ({
  nom: null, murRef: null, position: NON_MESUREE, coin: null, relation: null, referenceRef: null,
  largeur: NON_MESUREE, profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE, note: null, ...p,
});
const fiche = (): FicheSaisie => ({
  type: "CUISINE", nom: "Cuisine", hauteurPlafond: C(2440), notes: null,
  murs: [mur("m1", "E", 3210), mur("m2", "S", 3970), mur("m3", "O", 3210), mur("m4", "N", 3970)],
  elements: [
    el({ ref: "x1", type: "FENETRE", murRef: "m2", position: C(1400), largeur: C(1130), hauteurSol: C(1000) }),
    el({ ref: "x2", type: "REFRIGERATEUR", murRef: "m4", position: C(0), largeur: C(760) }),
  ],
});
const ficheVide = (): FicheSaisie => ({ ...fiche(), murs: [], elements: [] });
let n = 0;
const ref = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const brut = (elements: unknown[], extra: Record<string, unknown> = {}) => ({ elements, notes: [], ...extra });
const ARM_B = { type: "ARMOIRE_BASSE", mur: 2, position_mm: 0, largeur_mm: 900, profondeur_mm: 610, hauteur_mm: 870 };

/** Toutes les mesures CONFIRMÉES d'une saisie, avec leur chemin. */
function confirmees(f: FicheSaisie): Record<string, number | null> {
  const r: Record<string, number | null> = {};
  if (f.hauteurPlafond.etat === "CONFIRMEE") r.plafond = f.hauteurPlafond.mm;
  for (const m of f.murs) if (m.longueur.etat === "CONFIRMEE") r[`mur:${m.ref}`] = m.longueur.mm;
  for (const e of f.elements) {
    for (const k of ["position", "largeur", "profondeur", "hauteur", "hauteurSol"] as const) {
      if (e[k].etat === "CONFIRMEE") r[`${e.ref}.${k}`] = e[k].mm;
    }
  }
  return r;
}
const appliquerTout = (f: FicheSaisie, p: Proposition) => appliquerProposition(f, { murs: p.murs, elements: p.elements, longueurs: p.longueursMurs });
const E = (mm: number): Mesure => ({ mm, etat: "ESTIMEE" });
/** Fiche NEUVE : 4 murs sans aucune mesure (comme creerFiche). */
const ficheNeuve = (): FicheSaisie => ({ ...fiche(), murs: [mur("n1", "E", null), mur("n2", "S", null), mur("n3", "O", null), mur("n4", "N", null)], elements: [] });
const PLAN_DIDIER = { murs_lus_sur_le_plan: [{ numero: 1, longueur_mm: 3210 }, { numero: 2, longueur_mm: 3970 }, { numero: 3, longueur_mm: 3210 }, { numero: 4, longueur_mm: 3970 }] };

describe("INTERDICTIONS — garanties par les tests", () => {
  it("aucun MUR existant modifié ni supprimé (même si le modèle « propose » des murs)", () => {
    const f = fiche();
    const avant = structuredClone(f.murs);
    const p = validerProposition(brut([ARM_B], { murs_proposes: [{ direction: "E", longueur_mm: 9999 }, { direction: "S", longueur_mm: 1 }] }), f, ref);
    const { saisie } = appliquerTout(f, p);
    expect(saisie.murs).toBe(f.murs); // le tableau d'origine lui-même, pas une copie retouchée
    expect(saisie.murs).toEqual(avant);
    // Et si le navigateur forçait des murs dans la demande d'ajout : ignorés.
    const force = appliquerProposition(f, { murs: [mur("pirate", "E", 1)], elements: [] });
    expect(force.saisie.murs).toEqual(avant);
    expect(force.ignores.join(" ")).toMatch(/Murs proposés ignorés/);
  });

  it("aucun ÉLÉMENT existant modifié ni supprimé (même avec un identifiant volé)", () => {
    const f = fiche();
    const avant = structuredClone(f.elements);
    const p = validerProposition(brut([ARM_B]), f, ref);
    const { saisie } = appliquerTout(f, p);
    expect(saisie.elements.slice(0, avant.length)).toEqual(avant);
    expect(saisie.elements).toHaveLength(avant.length + 1);
    // Une proposition qui réutiliserait la ref d'un existant (ex. pour l'écraser) est ignorée.
    const vol = appliquerProposition(f, { murs: [], elements: [el({ ref: "x2", type: "REFRIGERATEUR", murRef: "m4", position: C(100), largeur: C(900) })] });
    expect(vol.saisie.elements).toEqual(avant);
    expect(vol.ajoutes).toBe(0);
  });

  it("aucune valeur CONFIRMÉE écrasée", () => {
    const f = fiche();
    const avant = confirmees(f);
    const p = validerProposition(brut([ARM_B, { type: "ARMOIRE_HAUTE", mur: 2, position_mm: 0, largeur_mm: 900, hauteur_sol_mm: 1400 }],
      { murs_lus_sur_le_plan: [{ numero: 1, longueur_mm: 3000 }] }), f, ref);
    const apres = confirmees(appliquerTout(f, p).saisie);
    expect(apres).toEqual(avant); // les ajouts sont ESTIMÉS : ils n'ajoutent aucune valeur confirmée
  });

  it("la fiche a des murs : le plan ne sert qu'à LIRE — aucun mur proposé, un désaccord devient une NOTE", () => {
    const f = fiche();
    const p = validerProposition(brut([], {
      murs_lus_sur_le_plan: [{ numero: 1, longueur_mm: 3050 }, { numero: 2, longueur_mm: 3975 }],
      murs_proposes: [{ direction: "E", longueur_mm: 3050 }],
    }), f, ref);
    expect(p.murs).toEqual([]);
    expect(p.notes.join("\n")).toMatch(/Mur 1 : le plan indique 3[\s ]050 mm, la fiche dit 3[\s ]210 mm \(confirmée\)\. Rien n'a été modifié\./);
    expect(p.notes.join("\n")).not.toMatch(/Mur 2/); // 5 mm d'écart : sous la tolérance
    expect(f.murs[0].longueur).toEqual(C(3210));
  });

  it("des murs ne sont proposés QUE si la fiche n'en a aucun (et seulement s'ils forment une pièce fermée)", () => {
    const contour = { murs_proposes: [{ direction: "E", longueur_mm: 3210 }, { direction: "S", longueur_mm: 3970 }, { direction: "O", longueur_mm: 3210 }, { direction: "N", longueur_mm: 3970 }] };
    const vide = validerProposition(brut([{ ...ARM_B, mur: 1 }], contour), ficheVide(), ref);
    expect(vide.murs).toHaveLength(4);
    expect(vide.murs.every((m) => m.longueur.etat === "ESTIMEE")).toBe(true);
    expect(vide.elements).toHaveLength(1);
    expect(validerProposition(brut([], contour), fiche(), ref).murs).toEqual([]);
    // Contour qui ne se referme pas : murs refusés avec la raison, les éléments qui s'y rattachaient aussi.
    const ouvert = validerProposition(brut([{ ...ARM_B, mur: 1 }], { murs_proposes: contour.murs_proposes.slice(0, 3) }), ficheVide(), ref);
    expect(ouvert.murs).toEqual([]);
    expect(ouvert.rejetes.map((r) => r.raison).join(" ")).toMatch(/Murs refusés/);
    expect(ouvert.rejetes.map((r) => r.raison).join(" ")).toMatch(/Mur 1 inexistant/);
    // À l'application : murs ajoutés seulement si la fiche est TOUJOURS sans mur.
    expect(appliquerTout(ficheVide(), vide).saisie.murs).toHaveLength(4);
    expect(appliquerTout(fiche(), vide).saisie.murs).toEqual(fiche().murs);
  });
});

describe("rejets durs, avec la raison", () => {
  const raisons = (elements: unknown[]) => validerProposition(brut(elements), fiche(), ref).rejetes.map((r) => r.raison);
  it("type inconnu", () => expect(raisons([{ ...ARM_B, type: "COMPTOIR_MAGIQUE" }])).toEqual(["Type inconnu : « COMPTOIR_MAGIQUE »."]));
  it("type d'une autre pièce (bain dans une cuisine)", () => expect(raisons([{ ...ARM_B, type: "BAIN" }])[0]).toMatch(/non prévu pour une cuisine/));
  it("dépasse la longueur de son mur", () => expect(raisons([{ ...ARM_B, position_mm: 3500, largeur_mm: 900 }])[0]).toMatch(/^Dépasse le mur 2 : 3[\s ]500 \+ 900 = 4[\s ]400 mm > 3[\s ]970 mm\.$/));
  it("position négative", () => expect(raisons([{ ...ARM_B, position_mm: -50 }])[0]).toMatch(/Dépasse le mur 2 : position négative/));
  it("largeur nulle ou négative", () => {
    expect(raisons([{ ...ARM_B, largeur_mm: 0 }])[0]).toBe("Largeur nulle ou négative (0 mm).");
    expect(raisons([{ ...ARM_B, largeur_mm: -600 }])[0]).toMatch(/^Largeur nulle ou négative/);
  });
  it("mur inexistant", () => expect(raisons([{ ...ARM_B, mur: 7 }])).toEqual(["Mur 7 inexistant (la fiche a 4 murs)."]));
  it("chaque rejet est MONTRÉ (ce que proposait le modèle + la raison), jamais avalé", () => {
    const p = validerProposition(brut([{ ...ARM_B, mur: 7 }, ARM_B]), fiche(), ref);
    expect(p.rejetes).toEqual([{ quoi: "Armoire basse — mur 7 — 900 mm", raison: "Mur 7 inexistant (la fiche a 4 murs)." }]);
    expect(p.elements).toHaveLength(1);
  });
});

describe("chevauchements : AVERTISSEMENTS, jamais des rejets", () => {
  it("armoire HAUTE au-dessus d'une armoire BASSE : avertissement (superposition), les deux restent proposées", () => {
    const p = validerProposition(brut([{ ...ARM_B, mur: 1 }, { type: "ARMOIRE_HAUTE", mur: 1, position_mm: 0, largeur_mm: 900, hauteur_sol_mm: 1400 }]), fiche(), ref);
    expect(p.rejetes).toEqual([]);
    expect(p.elements.map((e) => e.type)).toEqual(["ARMOIRE_BASSE", "ARMOIRE_HAUTE"]);
    expect(p.avertissements).toHaveLength(1);
    expect(p.avertissements[0].niveau).toBe("superposition");
  });
  it("deux armoires BASSES qui se chevauchent : avertissement « chevauchement », rien de rejeté", () => {
    // Mur 1 : libre (sur le mur 2, la fenêtre existante ajouterait une superposition légitime).
    const p = validerProposition(brut([{ ...ARM_B, mur: 1 }, { ...ARM_B, mur: 1, position_mm: 600 }]), fiche(), ref);
    expect(p.rejetes).toEqual([]);
    expect(p.elements).toHaveLength(2);
    expect(p.avertissements.map((a) => a.niveau)).toEqual(["chevauchement"]);
    expect(p.avertissements[0].message).toMatch(/chevauche .* sur 300 mm/);
  });
  it("avec un élément DÉJÀ dans la fiche (réfrigérateur confirmé) : avertissement", () => {
    const p = validerProposition(brut([{ ...ARM_B, mur: 4, position_mm: 500 }]), fiche(), ref);
    expect(p.avertissements[0]).toMatchObject({ niveau: "chevauchement" });
    expect(p.avertissements[0].message).toMatch(/déjà dans la fiche/);
  });
  it("bord à bord : pas un chevauchement", () => {
    expect(validerProposition(brut([{ ...ARM_B, mur: 1 }, { ...ARM_B, mur: 1, position_mm: 900 }]), fiche(), ref).avertissements).toEqual([]);
  });
});

describe("tout ce qui vient des photos est ESTIMÉ", () => {
  it("un état « confirmée » renvoyé par le modèle ressort en estimée", () => {
    const p = validerProposition(brut([{
      type: "ARMOIRE_BASSE", mur: 2, etat: "CONFIRMEE",
      position_mm: { mm: 0, etat: "CONFIRMEE" }, largeur_mm: { mm: 610, etat: "CONFIRMEE" }, profondeur_mm: "610", hauteur_mm: 870,
    }]), fiche(), ref);
    const e = p.elements[0];
    for (const k of ["position", "largeur", "profondeur", "hauteur"] as const) expect(e[k]).toEqual({ mm: k === "position" ? 0 : k === "hauteur" ? 870 : 610, etat: "ESTIMEE" });
    expect(e.hauteurSol).toEqual(NON_MESUREE);
    // Et à l'application, même si on lui donnait du « confirmé » directement.
    const { saisie } = appliquerProposition(fiche(), { murs: [], elements: [{ ...e, largeur: C(610) }] });
    expect(saisie.elements.at(-1)!.largeur).toEqual({ mm: 610, etat: "ESTIMEE" });
  });
  it("les identifiants viennent de NOUS, jamais du modèle", () => {
    const p = validerProposition(brut([{ ...ARM_B, ref: "x1", id: "m1" }]), fiche(), ref);
    expect(p.elements[0].ref).toMatch(/^00000000-0000-4000-8000-/);
  });
});

describe("LONGUEURS DE MURS lues sur le plan (décision du 2026-10-09)", () => {
  it("un mur qui porte une mesure — CONFIRMÉE ou ESTIMÉE — n'est JAMAIS modifié par une longueur lue", () => {
    const f = fiche();
    f.murs[1] = { ...f.murs[1], longueur: E(3900) }; // mur 2 : estimée
    f.murs[2] = { ...f.murs[2], longueur: NON_MESUREE }; // mur 3 : vide
    const avant = structuredClone(f.murs);
    const p = validerProposition(brut([], { murs_lus_sur_le_plan: [{ numero: 1, longueur_mm: 3000 }, { numero: 2, longueur_mm: 4100 }, { numero: 3, longueur_mm: 3200 }] }), f, ref);
    expect(p.longueursMurs.map((l) => l.numero)).toEqual([3]); // seulement le mur vide
    expect(p.notes.join("\n")).toMatch(/Mur 1 : le plan indique 3[\s ]000 mm, la fiche dit 3[\s ]210 mm \(confirmée\)/);
    expect(p.notes.join("\n")).toMatch(/Mur 2 : le plan indique 4[\s ]100 mm, la fiche dit 3[\s ]900 mm \(estimée\)/);
    // Même si le navigateur envoyait des longueurs pour les murs 1 et 2 : ignorées.
    const r = appliquerProposition(f, { murs: [], elements: [], longueurs: [{ murRef: "m1", longueur: E(3000) }, { murRef: "m2", longueur: C(4100) }, ...p.longueursMurs] });
    expect(r.saisie.murs[0]).toEqual(avant[0]);
    expect(r.saisie.murs[1]).toEqual(avant[1]);
    expect(r.saisie.murs[3]).toEqual(avant[3]);
    expect(r.ignores.filter((m) => /porte maintenant une mesure/.test(m))).toHaveLength(2);
  });

  it("un mur SANS mesure peut recevoir la longueur du plan, et elle entre en ESTIMÉE (même envoyée « confirmée »)", () => {
    const f = ficheNeuve();
    const p = validerProposition(brut([], PLAN_DIDIER), f, ref);
    expect(p.longueursMurs.map((l) => [l.numero, l.longueur])).toEqual([[1, E(3210)], [2, E(3970)], [3, E(3210)], [4, E(3970)]]);
    const r = appliquerProposition(f, { murs: [], elements: [], longueurs: p.longueursMurs.map((l) => ({ ...l, longueur: C(l.longueur.mm!) })) });
    expect(r.saisie.murs.map((m) => m.longueur)).toEqual([E(3210), E(3970), E(3210), E(3970)]);
    expect(r.saisie.murs.map((m) => [m.ref, m.direction])).toEqual(f.murs.map((m) => [m.ref, m.direction]));
  });

  it("une longueur décochée n'est pas appliquée ; un contour qui ne se referme pas est signalé en note", () => {
    const f = ficheNeuve();
    const p = validerProposition(brut([], PLAN_DIDIER), f, ref);
    const r = appliquerProposition(f, { murs: [], elements: [], longueurs: p.longueursMurs.slice(0, 2) });
    expect(r.saisie.murs.map((m) => m.longueur.mm)).toEqual([3210, 3970, null, null]);
    const faux = validerProposition(brut([], { murs_lus_sur_le_plan: [{ numero: 1, longueur_mm: 3210 }, { numero: 2, longueur_mm: 3970 }, { numero: 3, longueur_mm: 2500 }, { numero: 4, longueur_mm: 3970 }] }), f, ref);
    expect(faux.notes.join(" ")).toMatch(/Avec les longueurs lues sur le plan : .*ne se referme pas/);
  });

  it("les éléments se valident CONTRE les longueurs proposées (fiche neuve + plan)", () => {
    const p = validerProposition(brut([{ ...ARM_B, mur: 1, position_mm: 2800, largeur_mm: 900 }, { ...ARM_B, mur: 1, position_mm: 0 }], PLAN_DIDIER), ficheNeuve(), ref);
    expect(p.elements).toHaveLength(1);
    expect(p.rejetes[0].raison).toMatch(/^Dépasse le mur 1 : 2[\s ]800 \+ 900 = 3[\s ]700 mm > 3[\s ]210 mm\.$/);
  });
});

describe("AUCUN MUR N'EST JAMAIS SUPPRIMÉ", () => {
  const scenarios: [string, FicheSaisie, Parameters<typeof appliquerProposition>[1]][] = [
    ["rien à ajouter", fiche(), { murs: [], elements: [], longueurs: [] }],
    ["murs « proposés » alors que la fiche en a", fiche(), { murs: [mur("z1", "E", 1000)], elements: [], longueurs: [] }],
    ["longueurs pour des murs inconnus", fiche(), { murs: [], elements: [], longueurs: [{ murRef: "inconnu", longueur: E(1000) }] }],
    ["éléments sur un mur inconnu", fiche(), { murs: [], elements: [el({ ref: "e-x", type: "ARMOIRE_BASSE", murRef: "inconnu" })], longueurs: [] }],
    ["fiche neuve + longueurs", ficheNeuve(), { murs: [], elements: [], longueurs: [{ murRef: "n1", longueur: E(3210) }] }],
    ["fiche neuve + murs proposés (ignorés : elle a des murs)", ficheNeuve(), { murs: [mur("z1", "E", 1)], elements: [], longueurs: [] }],
  ];
  for (const [nom, f, choix] of scenarios) {
    it(nom, () => {
      const { saisie } = appliquerProposition(f, choix);
      expect(saisie.murs.map((m) => m.ref)).toEqual(f.murs.map((m) => m.ref)); // mêmes murs, même ordre, aucun en moins
      expect(saisie.elements.slice(0, f.elements.length)).toEqual(f.elements);
    });
  }
  it("à travers TOUTE la chaîne (réponse du modèle → validation → application), même en essayant", () => {
    const f = fiche();
    const p = validerProposition(brut([ARM_B], { murs_proposes: [], murs_lus_sur_le_plan: [{ numero: 9, longueur_mm: 0 }] }), f, ref);
    expect(appliquerTout(f, p).saisie.murs.map((m) => m.ref)).toEqual(["m1", "m2", "m3", "m4"]);
  });
});

describe("ÉCRAN DE RÉVISION : poser un élément NON PLACÉ sur un mur, sans relancer d'analyse", () => {
  const nonPlace = () => validerProposition(brut([{ type: "ARMOIRE_BASSE", mur: null, largeur_mm: 900 }]), fiche(), ref).elements[0];
  it("l'élément non placé se pose sur le mur choisi ; le résultat passe la validation et entre dans la fiche", () => {
    const f = fiche();
    const e = nonPlace();
    expect(e.murRef).toBeNull();
    const pose = poserSurMur(e, "m1", f.murs);
    expect(pose).toMatchObject({ murRef: "m1", numeroMur: 1, position: NON_MESUREE });
    expect(raisonDeRejet(pose, f.murs, "CUISINE")).toBeNull();
    const positionne = { ...pose, position: E(1200) };
    const r = appliquerProposition(f, { murs: [], elements: [positionne], longueurs: [] });
    expect(r.ajoutes).toBe(1);
    expect(r.saisie.elements.at(-1)).toMatchObject({ murRef: "m1", position: E(1200), largeur: E(900) });
  });
  it("…et la validation s'applique : un élément posé qui DÉPASSE le mur est refusé, à l'écran comme à l'ajout", () => {
    const f = fiche();
    const trop = { ...poserSurMur(nonPlace(), "m1", f.murs), position: E(2500) }; // 2500 + 900 > 3210
    expect(raisonDeRejet(trop, f.murs, "CUISINE")).toMatch(/^Dépasse le mur 1 : 2[\s ]500 \+ 900 = 3[\s ]400 mm > 3[\s ]210 mm\.$/);
    const large = { ...poserSurMur(nonPlace(), "m1", f.murs), largeur: E(4000) };
    expect(raisonDeRejet(large, f.murs, "CUISINE")).toMatch(/^Plus large \(4[\s ]000 mm\) que le mur 1/);
    const r = appliquerProposition(f, { murs: [], elements: [trop, large], longueurs: [] });
    expect(r.ajoutes).toBe(0);
    expect(r.ignores).toHaveLength(2);
  });
  it("changer de mur efface la position (elle se mesurait sur l'autre mur) ; revenir à « non placé » est possible", () => {
    const f = fiche();
    const sur1 = { ...poserSurMur(nonPlace(), "m1", f.murs), position: E(300) };
    expect(poserSurMur(sur1, "m3", f.murs)).toMatchObject({ murRef: "m3", numeroMur: 3, position: NON_MESUREE });
    expect(poserSurMur(sur1, null, f.murs)).toMatchObject({ murRef: null, numeroMur: null, position: NON_MESUREE });
    expect(poserSurMur(sur1, "inexistant", f.murs).murRef).toBeNull();
  });
});
