/**
 * Fini du carreau (C4), évier et robinet, fini des électroménagers (lot 3, « finis ») : défauts = rendu d'avant, cuve
 * découpée, armoire de l'évier abaissée, panneau intégré, règles, menu du client, récapitulatif, métré, devis.
 */
import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { construireBoites, modulesActifs, type Boite } from "./build";
import { geometrieEvier } from "./build/evier";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { cleMotif, detailsCeramique, motifResolu } from "./materials/ceramique";
import { calculerMetre } from "./metre";
import { devisParSpecialite } from "./devis-specialites";
import { decorAuto, blocRemplace } from "./rendu/modeles";
import { equipementsClient, stylesClient, texteChoix, verifierChoixClient } from "./scene/client";
import { ceramiqueClient, menuClient, sectionDuFlash } from "./scene/menu-client";
import { corrigerChoix, valeursInterdites } from "./scene/regles";
import { appliquerOperations } from "./scene/operations";
import { completerChoix, configSceneSchema, type Choix, type ConfigScene } from "./scene/schema";
import { CLES_STYLES, groupeStyle, ROLE_DU_STYLE, STYLES, type CleStyle } from "./scene/styles";
import { GABARITS_INTEGRES } from "./gabarits";

const BASE = configSceneSchema.parse(demoCuisine);
const NOUVEAUX: CleStyle[] = ["finiCarreauDosseret", "finiCarreauPlancher", "typeEvier", "poseEvier", "couleurEvier", "styleRobinet", "finiRobinet", "finiElectros"];
const offrir = (scene: ConfigScene, cles: CleStyle[]): ConfigScene =>
  configSceneSchema.parse(appliquerOperations(scene, cles.map((k) => ({ op: "style.offrir", style: k, defaut: STYLES[k].defaut }))).scene);
const demoFinis = () => offrir(BASE, NOUVEAUX);
const boitesDe = (s: ConfigScene, c: Partial<Choix> | null, module: string) => construireBoites(s, c).filter((b) => b.module === module);
const c = (styles: Partial<Record<CleStyle, string>>): Partial<Choix> => ({ styles });

describe("registre", () => {
  it("8 styles, défauts = rendu d'avant, groupes et cadrage", () => {
    for (const k of NOUVEAUX) { expect(CLES_STYLES).toContain(k); expect(ROLE_DU_STYLE[k]).toBeTruthy(); }
    expect(STYLES.finiCarreauDosseret.valeurs.map((v) => v.cle)).toEqual(["origine", "lustre", "satine", "mat", "zellige"]);
    expect(STYLES.typeEvier.valeurs.map((v) => v.cle)).toEqual(["simple", "double", "tablier"]);
    expect(STYLES.styleRobinet.valeurs.map((v) => v.cle)).toEqual(["colDeCygne", "pont", "minimaliste", "commercial"]);
    expect(STYLES.finiElectros.valeurs.map((v) => v.cle)).toEqual(["inox", "noir", "blanc", "panneauIntegre"]);
    expect(groupeStyle("finiCarreauDosseret")).toMatchObject({ groupe: "ceramique", surface: "dosseret" });
    expect(groupeStyle("typeEvier")).toMatchObject({ groupe: "equipements", surface: "evier" });
    expect(groupeStyle("finiElectros")).toMatchObject({ groupe: "equipements", surface: "electros" });
  });

  it("gabarits : offerts d'office avec leurs défauts, sans problème de règles", () => {
    for (const g of GABARITS_INTEGRES.filter((x) => x.piece !== "salle de bain")) for (const k of NOUVEAUX) expect(g.scene().styles?.[k]?.defaut, `${g.id}/${k}`).toBe(STYLES[k].defaut);
  });
});

describe("scène d'Annie (rien d'offert) : rendu identique", () => {
  it("boîtes identiques, choix envoyés ignorés, aucune section ni ligne", () => {
    const avant = construireBoites(BASE, null);
    expect(construireBoites(BASE, c({ typeEvier: "tablier", finiElectros: "noir", styleRobinet: "commercial", finiCarreauDosseret: "zellige" }))).toEqual(avant);
    expect(equipementsClient(BASE, null)).toEqual([]);
    const ids = menuClient(BASE, CATALOGUE_PILOTE, completerChoix(BASE, null)).map((x) => x.id);
    expect(ids).not.toContain("evier");
    expect(ids).not.toContain("electros");
    expect(texteChoix(BASE, CATALOGUE_PILOTE, completerChoix(BASE, null)).join("\n")).not.toMatch(/Évier|Robinet|Électroménagers/);
    // robinet d'avant : blocs au fini des poignées
    expect(boitesDe(BASE, null, "evier").filter((b) => b.m === "poignees" && b.robinet)).toHaveLength(4);
    // bonde (QA 2026-12-05) : au fini du robinet, donc des poignées ici
    expect(boitesDe(BASE, null, "evier").filter((b) => b.m === "poignees" && !b.robinet && b.forme === "cylindre").length).toBeGreaterThan(0);
  });
});

describe("fini du carreau (C4)", () => {
  it("motif : fini ajouté seulement hors « origine », jamais pour le bois ; clé de cache distincte", () => {
    expect(motifResolu("subway", { fini: "origine" })).toEqual({});
    expect(motifResolu("subway", { fini: "zellige" })).toEqual({ fini: "zellige" });
    expect(motifResolu("planks", { fini: "lustre" })).toEqual({});
    expect(cleMotif({ fini: "mat" })).not.toBe(cleMotif({}));
    expect(cleMotif({})).toBe("||||"); // inchangée sans fini (cache d'origine)
    expect(detailsCeramique("subway", { fini: "lustre" })).toEqual(["fini lustré"]);
    expect(detailsCeramique("subway", { fini: "zellige" })).toEqual(["fini zellige ondulé"]);
  });

  it("page client : dans la section du dosseret (céramique), pas pour un plancher de bois", () => {
    const s = demoFinis();
    const ch = completerChoix(s, null);
    const dos = ceramiqueClient(s, CATALOGUE_PILOTE, ch, "dosseret").map((x) => x.cle);
    const tex = CATALOGUE_PILOTE.find((f) => f.famille === "dosserets" && f.cle === ch.finis.dosseret)?.texture;
    if (tex && tex !== "aucune" && ["zellige", "subway", "herring", "square", "largetile"].includes(tex)) expect(dos).toContain("finiCarreauDosseret");
    const tx = texteChoix(s, CATALOGUE_PILOTE, completerChoix(s, c({ finiCarreauDosseret: "lustre" }))).join("\n");
    if (dos.includes("finiCarreauDosseret")) expect(tx).toMatch(/fini lustré/);
  });
});

describe("évier", () => {
  it("géométrie : simple ≤ 30 po, double en deux cuves, tablier qui dépasse l'armoire", () => {
    expect(geometrieEvier(36, 26, { type: "simple" }).cuves).toEqual([{ s0: 3, s1: 33 }]);
    expect(geometrieEvier(36, 26, { type: "double" }).cuves).toHaveLength(2);
    const t = geometrieEvier(33, 26, { type: "tablier" });
    expect(t.avant).toBeGreaterThan(26);
    expect(t.zCaisse).toBeLessThan(26);
  });

  it("offert (défauts) : vraie cuve, comptoir découpé, caisse de l'armoire abaissée, hauteur réelle gardée", () => {
    const s = demoFinis();
    const avant = construireBoites(BASE, null), apres = construireBoites(s, null);
    const cuve = apres.filter((b) => b.module === "evier" && b.m === "inox");
    expect(cuve.length).toBeGreaterThan(4);
    expect(Math.min(...cuve.map((b) => b.z))).toBeLessThan(28);
    const caisse = (bs: Boite[]) => bs.find((b) => b.module === "bas-evier" && b.k === "caisson")!;
    // l'évier est toujours une vraie cuve : sans style offert aussi, la caisse est abaissée
    expect(caisse(avant).h).toBeLessThan(27);
    expect(caisse(apres).h).toBeLessThan(27);
    expect(caisse(apres).hauteurCaisse).toBeCloseTo(34.5);
    expect(caisse(apres).tiroir).toBe(false);
    // comptoir de l'armoire de l'évier : en morceaux autour de la découpe
    expect(apres.filter((b) => b.module === "bas-evier" && b.k === "comptoir").length).toBeGreaterThan(1);
    // le métré des caissons garde la vraie hauteur de l'armoire
    const m = calculerMetre(s, null, CATALOGUE_PILOTE);
    expect(m.caissons.some((x) => x.hauteur === 34.5 && x.largeur === 33)).toBe(true);
  });

  it("tablier granit noir : façade devant les portes, pas de fausse façade ; noir dans les boîtes", () => {
    const s = demoFinis();
    const bs = construireBoites(s, c({ typeEvier: "tablier", couleurEvier: "granitNoir" }));
    const cuve = bs.filter((b) => b.module === "evier" && b.m === "granitNoir");
    expect(cuve.length).toBe(5);
    // côtés, fond et montants pleins ferment l'armoire ; rien devant la façade du tablier
    const x0 = Math.min(...cuve.map((b) => b.x)), x1 = Math.max(...cuve.map((b) => b.x + b.w)), y0 = Math.min(...cuve.map((b) => b.y)), y1 = Math.max(...cuve.map((b) => b.y + b.d));
    const pleins = bs.filter((b) => b.module === "bas-evier" && b.k === "boite");
    expect(pleins.length).toBeGreaterThan(0);
    expect(pleins.filter((b) => b.x < x1 - 0.1 && b.x + b.w > x0 + 0.1 && b.y < y1 - 0.1 && b.y + b.d > y0 + 0.1 && b.z + b.h > 26)).toHaveLength(0);
    expect(bs.filter((b) => b.module === "bas-evier" && b.k === "caisson")[0].h).toBeCloseTo(25.5);
  });

  it("règles : tablier 33-36 po, double ≥ 30 po, tablier pas à rebord", () => {
    const s = demoFinis(); // armoire d'évier de 33 po
    const r = valeursInterdites(s, null);
    expect(r.find((i) => i.cle === "typeEvier" && i.valeur === "tablier")).toBeUndefined();
    expect(valeursInterdites(s, c({ typeEvier: "tablier" })).some((i) => i.cle === "poseEvier" && i.valeur === "rebord")).toBe(true);
    const etroit = configSceneSchema.parse(appliquerOperations(s, [{ op: "element.modifier", id: "evier", changements: { a: 157 } }]).scene);
    const r2 = valeursInterdites(etroit, null);
    expect(r2.some((i) => i.cle === "typeEvier" && i.valeur === "tablier")).toBe(true);
    expect(r2.some((i) => i.cle === "typeEvier" && i.valeur === "double")).toBe(true);
    expect(corrigerChoix(etroit, c({ typeEvier: "tablier" })).choix.styles?.typeEvier).toBe("simple");
  });

  it("menu du client : section « Évier et robinet », pose cachée pour le tablier, toucher → section", () => {
    const s = demoFinis();
    const ids = menuClient(s, CATALOGUE_PILOTE, completerChoix(s, null)).map((x) => x.id);
    expect(ids).toContain("evier");
    expect(ids).toContain("electros");
    // poignées avec les armoires (2026-12-05), évier et robinet plus loin
    expect(ids.indexOf("poignees")).toBeLessThan(ids.indexOf("evier"));
    const evier = equipementsClient(s, c({ typeEvier: "tablier" })).find((g) => g.surface === "evier")!;
    expect(evier.styles.map((x) => x.cle)).toEqual(["typeEvier", "couleurEvier"]);
    expect(sectionDuFlash("equipement:robinet")).toBe("evier");
    expect(sectionDuFlash("equipement:electros")).toBe("electros");
    expect(verifierChoixClient(s, CATALOGUE_PILOTE, { styles: { typeEvier: "tablier", couleurEvier: "granitNoir" } })?.styles?.typeEvier).toBe("tablier");
    expect(verifierChoixClient(s, CATALOGUE_PILOTE, { styles: { typeEvier: "baignoire" } })).toBeNull();
  });
});

describe("robinet", () => {
  it("fini choisi dans les blocs (marqués robinet) ; le réaliste pose le style choisi et cache ces blocs", () => {
    const s = demoFinis();
    const ch = c({ styleRobinet: "commercial", finiRobinet: "noir" });
    const bs = construireBoites(s, ch);
    const rb = bs.filter((b) => b.module === "evier" && b.robinet);
    expect(rb).toHaveLength(4);
    expect(rb.every((b) => b.m === "noirMat")).toBe(true);
    const pose = decorAuto(s, bs, ch).find((p) => p.nom === "robinet")!;
    expect(pose.style).toBe("commercial");
    expect(blocRemplace({ module: "evier", m: "noirMat", robinet: true }, [pose])).toBe(true);
    expect(blocRemplace({ module: "evier", m: "noirMat" }, [pose])).toBe(false); // la cuve reste
    // col de cygne d'origine : aucun style passé (fabriquerRobinet)
    expect(decorAuto(s, construireBoites(s, null), null).find((p) => p.nom === "robinet")!.style).toBeUndefined();
  });

  it("dégagement : commercial interdit sous une armoire du haut au-dessus de l'évier", () => {
    const s = demoFinis();
    expect(valeursInterdites(s, null).some((i) => i.cle === "styleRobinet")).toBe(false); // fenêtre au-dessus
    const sous = configSceneSchema.parse(appliquerOperations(s, [{ op: "element.ajouter", element: { type: "armoireHaut", id: "haut-evier", mur: "m-evier", de: 131, a: 164 } }]).scene);
    const r = valeursInterdites(sous, null).filter((i) => i.cle === "styleRobinet").map((i) => i.valeur);
    expect(r).toEqual(["commercial"]);
  });
});

describe("électroménagers", () => {
  it("inox par défaut : frigo identique à avant ; noir mat et blanc changent le corps", () => {
    const s = demoFinis();
    expect(boitesDe(s, null, "frigo")).toEqual(boitesDe(BASE, null, "frigo"));
    expect(boitesDe(s, c({ finiElectros: "noir" }), "frigo").find((b) => b.k === "electro")!.m).toBe("noirMat");
    expect(boitesDe(s, c({ finiElectros: "blanc" }), "frigo").find((b) => b.k === "electro")!.m).toBe("blanc");
  });

  it("panneau intégré : frigo aux couleurs des armoires du haut, cadre shaker, tirettes au fini des poignées", () => {
    const s = demoFinis();
    const f = boitesDe(s, c({ finiElectros: "panneauIntegre" }), "frigo");
    expect(f.find((b) => b.k === "electro")!.m).toBe("armoiresHaut");
    expect(f.filter((b) => b.m === "inox")).toHaveLength(0);
    expect(f.filter((b) => b.m === "poignees").length).toBeGreaterThan(0);
    expect(f.filter((b) => b.m === "armoiresHaut" && b.pieceElectro).length).toBe(12); // 3 cadres de 4 montants
    // portes plates : pas de cadre
    expect(boitesDe(offrir(BASE, [...NOUVEAUX, "styleArmoires"]), c({ finiElectros: "panneauIntegre", styleArmoires: "plat" }), "frigo").filter((b) => b.m === "armoiresHaut" && b.pieceElectro)).toHaveLength(0);
  });

  it("lave-vaisselle d'un gabarit : façade d'appareil au fini choisi, habillé par le panneau intégré", () => {
    const g = GABARITS_INTEGRES.map((x) => x.scene()).find((sc) => construireBoites(sc, null).some((b) => b.k === "lv"));
    if (!g) return;
    const lv = (ch: Partial<Choix> | null) => construireBoites(g, ch).find((b) => b.k === "lv")!;
    expect(lv(null)).toMatchObject({ m: "inox", facadeElectro: true });
    expect(lv(c({ finiElectros: "noir" }))).toMatchObject({ m: "noirMat", facadeElectro: true });
    expect(lv(c({ finiElectros: "panneauIntegre" })).facadeElectro).toBeUndefined();
    expect(lv(c({ finiElectros: "panneauIntegre" })).m).toBe("armoiresBas");
  });

  it("règle : panneau intégré seulement avec un frigo encastré ou un lave-vaisselle", () => {
    const s = demoFinis();
    expect(valeursInterdites(s, null).some((i) => i.cle === "finiElectros")).toBe(false);
    const sans = configSceneSchema.parse(appliquerOperations(s, [{ op: "element.retirer", id: "frigo" }]).scene);
    if (!modulesActifs(sans, completerChoix(sans, null)).some((a) => a.module.type === "frigoEncastre" || a.module.type === "laveVaisselle")) {
      expect(valeursInterdites(sans, null).some((i) => i.cle === "finiElectros" && i.valeur === "panneauIntegre")).toBe(true);
    }
  });
});

describe("récapitulatif, métré, devis", () => {
  it("lignes Évier / Robinet / Électroménagers ; plombier et ébéniste", () => {
    const s = demoFinis();
    const ch = completerChoix(s, c({ typeEvier: "tablier", couleurEvier: "granitNoir", styleRobinet: "commercial", finiRobinet: "noir", finiElectros: "panneauIntegre" }));
    const tx = texteChoix(s, CATALOGUE_PILOTE, ch);
    expect(tx).toContain("Évier : à tablier (façade apparente), granit noir");
    expect(tx).toContain("Robinet : commercial à ressort, noir mat");
    expect(tx).toContain("Électroménagers : panneau intégré (comme les armoires)");
    expect(tx.join("\n")).not.toMatch(/Type d'évier|Fini du robinet/); // pas répété en styles séparés
    const m = calculerMetre(s, ch, CATALOGUE_PILOTE);
    expect(m.lignes.find((l) => l.cle === "equipement:evier")?.fini?.nom).toBe("à tablier (façade apparente), granit noir");
    const d = devisParSpecialite(s, ch, CATALOGUE_PILOTE, m);
    expect(d.plomberie?.join("\n")).toMatch(/évier à tablier.*granit noir ; robinet commercial à ressort fini noir mat/);
    expect(d.armoires?.join("\n")).toMatch(/Panneaux intégrés : frigo/);
    expect(stylesClient(s).map((x) => x.cle)).toEqual(expect.arrayContaining(NOUVEAUX.filter((k) => k !== "finiCarreauPlancher" || true)));
  });
});
