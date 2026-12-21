import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { construireBoites, caissePrincipale } from "./build";
import { appliquerOperations, ErreurOperation } from "./scene/operations";
import { choixParDefaut, completerChoix, configSceneSchema, type ConfigScene } from "./scene/schema";
import { validerScene } from "./scene/valider";
import { armoiresAmenageables, corrigerChoix, problemesChoix, raisonAmenagement, valeursInterdites } from "./scene/regles";
import { normaliserAmenagements, retireTiroirHaut, avecAmenagement, sansAmenagement, amenagementsOfferts, CLES_AMENAGEMENTS } from "./scene/amenagements";
import { optionsAmenagement, texteChoix, verifierChoixClient } from "./scene/client";
import { calculerMetre } from "./metre";
import { csvCaissons, listeCaissons } from "./caissons-ebeniste";
import { devisParSpecialite } from "./devis-specialites";
import { clesBoites, facadesDe, ouvrantsSimples, mouvement } from "./rendu/ouvrants";
import { caviteDe, piecesAmenagements, positionSuiveur } from "./rendu/amenagements";
import { appliquerReglagesOptions, reglagesOptionsValides, REGLAGES_VIDES } from "./reglages-options";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import type { Boite } from "./build";

const copie = (): ConfigScene => JSON.parse(JSON.stringify(demoCuisine));
const offerte = (): ConfigScene => ({ ...copie(), amenagements: {} });

/** Caisse principale et sa clé (comme le moteur) d'un module de la scène. */
function caisse(scene: ConfigScene, choix: Parameters<typeof construireBoites>[1], module: string): { b: Boite; cle: string } {
  const bs = construireBoites(scene, choix);
  const b = caissePrincipale(bs.filter((x) => x.module === module))!;
  return { b, cle: clesBoites(bs).get(b)! };
}

/** Toutes les pièces sont dans l'emprise de la caisse (fermée), à 0,01 po près. */
function dansLaCaisse(b: Boite, ps: { x: number; y: number; z: number; w: number; d: number; h: number }[]) {
  for (const p of ps) {
    expect(p.x).toBeGreaterThanOrEqual(b.x - 0.01);
    expect(p.x + p.w).toBeLessThanOrEqual(b.x + b.w + 0.01);
    expect(p.y).toBeGreaterThanOrEqual(b.y - 0.01);
    expect(p.y + p.d).toBeLessThanOrEqual(b.y + b.d + 0.01);
    expect(p.z).toBeGreaterThanOrEqual(b.z - 0.01);
    expect(p.z + p.h).toBeLessThanOrEqual(b.z + b.h + 0.01);
  }
}

describe("registre des aménagements", () => {
  it("un seul par emplacement (le dernier gagne), clés inconnues retirées", () => {
    expect(normaliserAmenagements(["poubelle2", "casseroles", "eclairage", "inconnu"])).toEqual(["casseroles", "eclairage"]);
    expect(normaliserAmenagements(["ustensiles", "couteaux"])).toEqual(["couteaux"]);
    expect(avecAmenagement(["poubelle2", "ustensiles"], "poubelle3")).toEqual(["poubelle3", "ustensiles"]);
    expect(sansAmenagement(["poubelle2", "ustensiles"], "ustensiles")).toEqual(["poubelle2"]);
  });
  it("mélangeur et range-épices retirent le tiroir du haut (et ce qui s'y range)", () => {
    expect(normaliserAmenagements(["ustensiles", "mixerLift"])).toEqual(["mixerLift"]);
    expect(normaliserAmenagements(["rangeEpices", "couteaux"])).toEqual(["rangeEpices"]);
    expect(retireTiroirHaut(["mixerLift"])).toBe(true);
    expect(retireTiroirHaut(["poubelle2"])).toBe(false);
  });
  it("offerts : absent = rien, {} = tous, liste = la liste", () => {
    expect(amenagementsOfferts(copie())).toBeNull();
    expect(amenagementsOfferts({ amenagements: {} })).toEqual([...CLES_AMENAGEMENTS]);
    expect(amenagementsOfferts({ amenagements: { offerts: ["eclairage", "poubelle2"] } })).toEqual(["poubelle2", "eclairage"]);
  });
});

describe("rétrocompatibilité", () => {
  it("scène d'avant (Démo) : mêmes boîtes, aucun interdit d'aménagement, mêmes textes", () => {
    const s = copie();
    expect(construireBoites(s, null).some((b) => b.amenagements)).toBe(false);
    expect(valeursInterdites(s, null).some((i) => i.cible === "amenagement")).toBe(false);
    expect(texteChoix(s, CATALOGUE_PILOTE, choixParDefaut(s)).some((l) => l.startsWith("Aménagement"))).toBe(false);
    expect(optionsAmenagement(s, null, "bas-104")).toBeNull();
    expect(choixParDefaut(s).amenagements).toBeUndefined();
  });
  it("réglages vides : scène inchangée ; à la création : tous offerts", () => {
    const s = copie();
    expect(appliquerReglagesOptions(s, REGLAGES_VIDES).scene).toEqual(s);
    expect(appliquerReglagesOptions(s, REGLAGES_VIDES, { amenagements: true }).scene.amenagements).toEqual({});
    const r = reglagesOptionsValides({ amenagements: { offerts: ["poubelle2", "bidon", "eclairage"], visibleClient: false } });
    expect(r.amenagements).toEqual({ offerts: ["poubelle2", "eclairage"], visibleClient: false });
    expect(appliquerReglagesOptions(s, r, { amenagements: true }).scene.amenagements).toEqual({ offerts: ["poubelle2", "eclairage"], visibleClient: false });
    expect(appliquerReglagesOptions({ ...s, amenagements: {} }, reglagesOptionsValides({ amenagements: { offerts: [] } }), { amenagements: true }).scene.amenagements).toBeUndefined();
  });
  it("le schéma accepte les nouveaux champs", () => {
    const s = offerte();
    (s.elementsFixes.find((m) => m.id === "bas-104") as { amenagements?: string[] }).amenagements = ["poubelle2"];
    expect(configSceneSchema.safeParse(s).success).toBe(true);
  });
});

describe("compatibilité avec l'armoire (règles)", () => {
  it("armoires de la cuisine Démo et leurs mesures", () => {
    const a = new Map(armoiresAmenageables(offerte(), null).map((x) => [x.module, x]));
    expect(a.get("bas-104")).toMatchObject({ genre: "bas", largeur: 15, tiroirHaut: true });
    expect(a.get("bas-119")).toMatchObject({ genre: "bas", largeur: 12 });
    expect(a.get("bas-164")).toMatchObject({ genre: "bas", largeur: 24 });
    expect(a.has("ilot")).toBe(false);
  });
  it("raisons sans identifiant, avec les mesures", () => {
    const a = new Map(armoiresAmenageables(offerte(), null).map((x) => [x.module, x]));
    expect(raisonAmenagement(a.get("bas-104")!, "poubelle2")).toBeNull();
    expect(raisonAmenagement(a.get("bas-104")!, "poubelle3")).toMatch(/18 à 24 po de large \(celle-ci fait 15 po\)/);
    expect(raisonAmenagement(a.get("bas-119")!, "rangeEpices")).toBeNull();
    expect(raisonAmenagement(a.get("bas-119")!, "gardeManger")).toMatch(/colonne/);
    expect(raisonAmenagement(a.get("bas-164")!, "casseroles")).toBeNull();
    const interdits = valeursInterdites(offerte(), null).filter((i) => i.cible === "amenagement" && i.cle === "bas-119");
    expect(interdits.some((i) => i.valeur === "poubelle2")).toBe(true);
    expect(interdits.every((i) => !/bas-119/.test(i.client))).toBe(true);
  });
  it("choix impossible corrigé à la réception ; posé dans le plan = erreur de validation", () => {
    const s = offerte();
    const { choix, corrections } = corrigerChoix(s, { amenagements: { "bas-119": ["poubelle2"], "bas-104": ["poubelle2"] } });
    expect(choix.amenagements).toEqual({ "bas-119": [], "bas-104": ["poubelle2"] });
    expect(corrections.join(" ")).toMatch(/Poubelle/);
    const r = appliquerOperations(s, [{ op: "amenagement.poser", module: "bas-119", amenagement: "poubelle2" }]);
    const v = validerScene(r.scene);
    expect(v.ok).toBe(false);
    expect(v.erreurs.join(" ")).toMatch(/bas-119.*impossible/);
    expect(problemesChoix(s, null).some((p) => p.regle === "amenagement-armoire")).toBe(false);
  });
});

describe("opérations", () => {
  it("poser / retirer sur un module, offrir au client", () => {
    let s = appliquerOperations(copie(), [
      { op: "amenagement.poser", module: "bas-104", amenagement: "poubelle2" },
      { op: "amenagement.poser", module: "bas-164", amenagement: "tiroirsAnglaise" },
      { op: "amenagement.poser", module: "bas-164", amenagement: "ustensiles" },
      { op: "amenagements.offrir", offerts: ["poubelle2", "tiroirsAnglaise"] },
    ]).scene as ConfigScene;
    expect(s.elementsFixes.find((m) => m.id === "bas-164")).toMatchObject({ amenagements: ["tiroirsAnglaise", "ustensiles"] });
    expect(s.amenagements).toEqual({ offerts: ["poubelle2", "tiroirsAnglaise"] });
    expect(validerScene(s).ok).toBe(true);
    s = appliquerOperations(s, [{ op: "amenagement.retirer", module: "bas-164", amenagement: "ustensiles" }, { op: "amenagement.retirer", module: "bas-104" }, { op: "amenagements.retirer" }]).scene as ConfigScene;
    expect(s.elementsFixes.find((m) => m.id === "bas-164")).toMatchObject({ amenagements: ["tiroirsAnglaise"] });
    expect((s.elementsFixes.find((m) => m.id === "bas-104") as { amenagements?: unknown }).amenagements).toBeUndefined();
    expect(s.amenagements).toBeUndefined();
  });
  it("refus : module introuvable ou pas une armoire", () => {
    expect(() => appliquerOperations(copie(), [{ op: "amenagement.poser", module: "nulle-part", amenagement: "eclairage" }])).toThrow(ErreurOperation);
    expect(() => appliquerOperations(copie(), [{ op: "amenagement.poser", module: "ilot", amenagement: "eclairage" }])).toThrow(/ne reçoit pas/);
  });
});

describe("façades et géométrie", () => {
  it("poubelle : la porte devient un tiroir qui glisse, bacs dans la caisse", () => {
    const { b, cle } = caisse(offerte(), { amenagements: { "bas-104": ["poubelle2"] } }, "bas-104");
    expect(b.amenagements).toEqual(["poubelle2"]);
    const f = facadesDe(b, cle);
    expect(f.map((o) => o.genre)).toEqual(["tiroir", "tiroir"]);
    const p0 = f.find((o) => o.id.endsWith(":p0"))!;
    expect(p0.z0).toBeLessThan(10);
    expect(mouvement(b, p0).course.some((c) => Math.abs(c) > 10)).toBe(true);
    expect(ouvrantsSimples(b, cle).every((o) => o.genre === "tiroir")).toBe(true);
    const am = piecesAmenagements(b, f);
    expect(am.remplace.has(p0.id)).toBe(true);
    const ps = am.tiroirs.get(p0.id)!;
    expect(ps.filter((p) => p.role === "recyclage").length).toBeGreaterThan(4);
    expect(ps.filter((p) => p.role === "plastique").length).toBeGreaterThan(4);
    dansLaCaisse(b, ps);
    expect(am.sansTablettes).toBe(true);
  });
  it("range-épices : une seule façade-tiroir pleine hauteur, étagères et pots", () => {
    const { b, cle } = caisse(offerte(), { amenagements: { "bas-119": ["rangeEpices"] } }, "bas-119");
    const f = facadesDe(b, cle);
    expect(f).toHaveLength(1);
    expect(f[0].genre).toBe("tiroir");
    const ps = piecesAmenagements(b, f).tiroirs.get(f[0].id)!;
    expect(ps.filter((p) => p.role === "verreClair").length).toBeGreaterThan(6);
    dansLaCaisse(b, ps);
  });
  it("tiroirs à l'anglaise : derrière la porte, sortent après son ouverture", () => {
    const { b, cle } = caisse(offerte(), { amenagements: { "bas-164": ["tiroirsAnglaise", "ustensiles"] } }, "bas-164");
    const f = facadesDe(b, cle);
    expect(f.some((o) => o.genre === "porte")).toBe(true);
    const am = piecesAmenagements(b, f);
    expect(am.suiveurs).toHaveLength(3);
    for (const sv of am.suiveurs) { expect(sv.ouvrants.every((id) => id.includes(":p"))).toBe(true); dansLaCaisse(b, sv.pieces); }
    expect(positionSuiveur(am.suiveurs[0], 0.3)).toEqual([0, 0, 0]);
    const [dx, dy] = positionSuiveur(am.suiveurs[2], 1);
    expect(Math.hypot(dx, dy)).toBeGreaterThan(8);
    // organisateur dans le tiroir du haut (en plus de la boîte du tiroir)
    const t0 = f.find((o) => o.id.endsWith(":t0"))!;
    expect(am.tiroirs.get(t0.id)?.length).toBeGreaterThan(5);
    expect(am.remplace.has(t0.id)).toBe(false);
  });
  it("mélangeur : sort puis monte jusqu'au comptoir ; plus de tiroir du haut", () => {
    const { b, cle } = caisse(offerte(), { amenagements: { "bas-104": ["mixerLift"] } }, "bas-104");
    const f = facadesDe(b, cle);
    expect(f.map((o) => o.genre)).toEqual(["porte"]);
    const sv = piecesAmenagements(b, f).suiveurs[0];
    expect(sv.monte).toBeGreaterThan(10);
    expect(positionSuiveur(sv, 0.75)[2]).toBe(0); // sort d'abord
    expect(positionSuiveur(sv, 1)[2]).toBeCloseTo(sv.monte);
    const plateau = sv.pieces[0];
    expect(plateau.z + plateau.h + sv.monte).toBeGreaterThan(b.z + b.h);
  });
  it("éclairage et séparateurs : pièces fixes dans la cavité", () => {
    const s = offerte();
    const { b, cle } = caisse(s, { amenagements: { "bas-164": ["separateurs"] } }, "bas-164");
    const am = piecesAmenagements(b, facadesDe(b, cle));
    expect(am.fixes.length).toBeGreaterThan(3);
    dansLaCaisse(b, am.fixes);
    expect(caviteDe(b).z1).toBeLessThan(b.z + b.h);
  });
});

describe("client, métré, ébéniste", () => {
  it("carte « Aménagement » : seulement offerts, possibles marqués", () => {
    const s = { ...copie(), amenagements: { offerts: ["poubelle2", "poubelle3", "eclairage", "ustensiles"] } } as ConfigScene;
    const a = optionsAmenagement(s, null, "bas-104")!;
    expect(a.titre).toBe("Armoire du bas de 15 po");
    const corps = a.groupes.find((g) => g.emplacement === "corps")!;
    expect(corps.options.map((o) => [o.cle, o.possible])).toEqual([["poubelle2", true], ["poubelle3", false]]);
    expect(a.groupes.find((g) => g.emplacement === "lumiere")!.options[0].possible).toBe(false); // éclairage : haut ou colonne
    expect(optionsAmenagement({ ...s, amenagements: { visibleClient: false } }, null, "bas-104")).toBeNull();
    expect(optionsAmenagement({ ...s, amenagements: { visibleClient: false } }, null, "bas-104", { equipe: true })?.groupes.length).toBe(3);
  });
  it("choix reçus du client : vérifiés, corrigés, en texte", () => {
    const s = { ...copie(), amenagements: { offerts: ["poubelle2", "casseroles"] } } as ConfigScene;
    const def = choixParDefaut(s);
    const ok = verifierChoixClient(s, CATALOGUE_PILOTE, { ...def, amenagements: { "bas-104": ["poubelle2"], "bas-164": ["casseroles"] } });
    expect(ok?.amenagements).toEqual({ "bas-104": ["poubelle2"], "bas-164": ["casseroles"] });
    expect(verifierChoixClient(s, CATALOGUE_PILOTE, { ...def, amenagements: { "bas-104": ["eclairage"] } })).toBeNull(); // pas offert
    expect(verifierChoixClient(s, CATALOGUE_PILOTE, { ...def, amenagements: { inconnu: ["poubelle2"] } })).toBeNull();
    const lignes = texteChoix(s, CATALOGUE_PILOTE, ok!);
    expect(lignes).toContain("Aménagement, armoire du bas de 15 po : poubelle et recyclage sur glissière (2 bacs)");
    expect(lignes.join(" ")).not.toMatch(/bas-104/);
  });
  it("métré : tiroirs au lieu de portes, une ligne par aménagement ; ébéniste et devis", () => {
    const s = offerte();
    const avant = calculerMetre(s, null, CATALOGUE_PILOTE);
    const choix = completerChoix(s, { amenagements: { "bas-104": ["poubelle2"], "bas-164": ["casseroles", "couteaux"] } });
    const m = calculerMetre(s, choix, CATALOGUE_PILOTE);
    expect(m.facades.tiroirs).toBe(avant.facades.tiroirs + 2);
    expect(m.facades.portes).toBe(avant.facades.portes - 2);
    expect(m.lignes.find((l) => l.cle === "amenagement:poubelle2")).toMatchObject({ quantiteNette: 1, unite: "un.", pourEstimation: false });
    expect(m.amenagements?.map((a) => a.cle)).toEqual(["couteaux", "casseroles", "poubelle2"].sort((x, y) => CLES_AMENAGEMENTS.indexOf(x as never) - CLES_AMENAGEMENTS.indexOf(y as never)));
    expect(m.caissons.some((c) => c.amenagements?.includes("Poubelle et recyclage sur glissière (2 bacs)"))).toBe(true);
    const l = listeCaissons(s, choix, CATALOGUE_PILOTE);
    expect(l.totaux.tiroirs).toBe(m.facades.tiroirs);
    expect(l.amenagements.length).toBe(2);
    const csv = csvCaissons(l);
    expect(csv).toContain(";Aménagement");
    expect(csv).toMatch(/Poubelle et recyclage sur glissière \(2 bacs\)/);
    expect(csv).toMatch(/Aménagements intérieurs \(quincaillerie à prévoir\)/);
    const devis = devisParSpecialite(s, choix, CATALOGUE_PILOTE, m);
    expect(devis.armoires?.join("\n")).toMatch(/aménagement : organisateur de tiroir à couteaux, tiroir à casseroles profond/);
    expect(devis.armoires?.join("\n")).toMatch(/Aménagement : 1 × poubelle/);
    // sans aménagement : métré identique à celui d'avant
    expect(calculerMetre(copie(), null, CATALOGUE_PILOTE)).toEqual(avant);
  });
});
