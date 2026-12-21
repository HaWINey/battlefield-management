/**
 * Menu du client découpé (2026-12-05) : une section par zone d'armoires (haut, bas, îlot) quand la scène les règle
 * zone par zone, et « Éclairage et assises » en Luminaires / Éclairage des armoires / Tabourets et chaises.
 */
import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { CATALOGUE_PILOTE as cat } from "./materials/catalogue";
import { appliquerOperations } from "./scene/operations";
import { choixParDefaut, completerChoix, configSceneSchema, type ConfigScene } from "./scene/schema";
import { menuClient, reglageSections, sectionDuFlash, sectionMasquee } from "./scene/menu-client";
import { idSection, SECTIONS_MENU } from "./scene/sections";
import { validerScene } from "./scene/valider";

const base = (): ConfigScene => configSceneSchema.parse(JSON.parse(JSON.stringify(demoCuisine)));
const appliquer = (ops: unknown[], s: ConfigScene = base()) => configSceneSchema.parse(appliquerOperations(s, ops).scene);
/** Démo avec armoires réglées par zone, coin du bas, luminaires et tabourets offerts. */
const complete = () => appliquer([
  { op: "fini.role", role: "armoiresIlot", catalogue: "armoires", defaut: "vert-foret" },
  { op: "style.offrir", style: "styleArmoiresHaut", defaut: "shaker" },
  { op: "style.offrir", style: "styleArmoiresBas", defaut: "plat" },
  { op: "style.offrir", style: "styleArmoiresIlot", defaut: "traditionnel" },
  ...[["styleLuminaires", "cloche"], ["finiLuminaires", "laiton"], ["styleTabourets", "bois"], ["finiTabourets", "noyer"], ["styleChaises", "classique"]]
    .map(([style, defaut]) => ({ op: "style.offrir", style, defaut })),
]);
const ids = (s: ConfigScene) => menuClient(s, cat, choixParDefaut(s)).map((x) => x.id);

describe("armoires : une section par zone", () => {
  it("scène sans réglage par zone : une seule section « Armoires »", () => {
    const l = ids(base());
    expect(l).toContain("armoires");
    expect(l).not.toContain("armoiresHaut");
    expect(l).not.toContain("ilot");
  });

  it("armoires réglées par zone : Armoires du haut, du bas, Îlot, puis Poignées ; plus de section « Armoires » vide", () => {
    const s = complete();
    const menu = menuClient(s, cat, choixParDefaut(s));
    const l = menu.map((x) => x.id);
    expect(l).toEqual(expect.arrayContaining(["armoiresHaut", "armoiresBas", "ilot"]));
    expect(l).not.toContain("armoires");
    expect(l.indexOf("poignees")).toBe(l.indexOf("ilot") + 1);
    // résumé de chaque zone : sa couleur et ses portes
    expect(menu.find((x) => x.id === "armoiresBas")!.resume).toMatch(/plates/i);
    expect(menu.find((x) => x.id === "ilot")!.resume).toMatch(/Vert forêt/);
    expect(menu.find((x) => x.titre === "Armoires du haut")).toBeTruthy();
  });

  it("un toucher sur une armoire ouvre la section de SA zone", () => {
    expect(sectionDuFlash("role:armoiresHaut", false, true)).toBe("armoiresHaut");
    expect(sectionDuFlash("role:armoiresBas", false, true)).toBe("armoiresBas");
    expect(sectionDuFlash("role:armoiresIlot", false, true)).toBe("ilot");
    expect(sectionDuFlash("style:styleArmoiresBas", false, true)).toBe("armoiresBas");
    expect(sectionDuFlash("style:typeCoinHaut", false, true)).toBe("armoiresHaut");
    // sans réglage par zone : la section commune, comme avant
    expect(sectionDuFlash("role:armoiresBas")).toBe("armoires");
    expect(sectionDuFlash("style:typeCoinBas")).toBe("armoires");
  });
});

describe("éclairage et assises : découpés", () => {
  it("Luminaires et Tabourets et chaises sont des sections à part (sans section vide)", () => {
    const s = complete();
    const menu = menuClient(s, cat, choixParDefaut(s));
    const l = menu.map((x) => x.id);
    expect(l).toContain("luminaires");
    expect(l).toContain("assises");
    expect(l).not.toContain("eclairageArmoires"); // éclairage des armoires pas offert dans cette scène
    expect(menu.find((x) => x.id === "luminaires")!.resume).toMatch(/Cloche/);
    expect(menu.find((x) => x.id === "assises")!.resume).toMatch(/Bois/);
    expect(sectionDuFlash("mobilier:luminaires")).toBe("luminaires");
    expect(sectionDuFlash("mobilier:tabourets")).toBe("assises");
    expect(sectionDuFlash("mobilier:armoires")).toBe("eclairageArmoires");
    expect(sectionDuFlash("style:finiTabourets")).toBe("assises");
  });
});

describe("anciens ids et alias (MCP, scènes enregistrées)", () => {
  it("« eclairage » (ancien) = les trois sections ; « armoires » = toutes les sections d'armoires", () => {
    expect(idSection("eclairage")).toBe("eclairage");
    expect(idSection("mobilier")).toBe("eclairage");
    expect(idSection("tabourets")).toBe("assises");
    expect(idSection("haut")).toBe("armoiresHaut");
    expect(idSection("îlot")).toBe("ilot");
    const s = appliquer([{ op: "client.sections", sections: [{ id: "armoires", ouverte: true }, { id: "eclairage", masquee: true }] }], complete());
    expect(s.client.sections).toEqual([{ id: "armoires", ouverte: true }, { id: "eclairage", masquee: true }]);
    const r = reglageSections(s);
    expect(r.slice(0, 4).map((x) => x.id)).toEqual(["armoiresHaut", "armoiresBas", "ilot", "armoires"]);
    expect(r.slice(0, 4).every((x) => x.ouverte)).toBe(true);
    expect(sectionMasquee(s, "luminaires") && sectionMasquee(s, "assises")).toBe(true);
    const l = ids(s);
    expect(l.slice(0, 3)).toEqual(["armoiresHaut", "armoiresBas", "ilot"]);
    expect(l).not.toContain("luminaires");
    expect(new Set(r.map((x) => x.id)).size).toBe(SECTIONS_MENU.length);
  });

  it("une scène enregistrée avec l'ancien id « eclairage » reste valide", () => {
    const s = { ...complete(), client: { ...complete().client, sections: [{ id: "eclairage", ouverte: true }] } };
    expect(validerScene(s).ok).toBe(true);
    expect(ids(configSceneSchema.parse(s))[0]).toBe("luminaires");
  });

  it("apparence.appliquer accepte les nouveaux ids", () => {
    const s = appliquer([{ op: "apparence.appliquer", sections: [{ id: "ilot", ouverte: true }, "luminaires"] }], complete());
    expect(ids(s).slice(0, 2)).toEqual(["ilot", "luminaires"]);
    expect(menuClient(s, cat, completerChoix(s, null))[0].ouverte).toBe(true);
  });
});
