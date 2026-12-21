import { describe, it, expect } from "vitest";
import { CUISINE, SALLE_DE_BAIN } from "./exemples";
import { calculerPlan } from "./geometrie";
import { construireScene3d, PLAFOND_DEFAUT_MM } from "./scene-3d";

describe("scène 3D — même géométrie que le plan 2D", () => {
  const plan = calculerPlan(CUISINE);
  const scene = construireScene3d(CUISINE, plan);
  const boite = (id: string) => scene.boites.find((b) => b.id === id)!;

  it("plafond non mesuré : valeur par défaut, marquée supposée et listée", () => {
    expect(scene.plafond).toEqual({ mm: PLAFOND_DEFAUT_MM, suppose: true, etat: "SCHEMATIQUE" });
    expect(scene.suppositions[0]).toMatch(/^Hauteur de plafond : ~244 cm \(valeur par défaut, non mesurée\)/);
    // Les murs héritent de la supposition (arêtes en pointillé) même si leur longueur est confirmée.
    expect(scene.boites.filter((b) => b.materiau === "mur").every((b) => b.etat === "SCHEMATIQUE")).toBe(true);
  });

  it("un plafond mesuré et confirmé n'est plus une supposition", () => {
    const s = construireScene3d({ ...CUISINE, hauteurPlafond: { mm: 2500, etat: "CONFIRMEE" } });
    expect(s.plafond).toEqual({ mm: 2500, suppose: false, etat: "CONFIRMEE" });
    expect(s.suppositions.some((x) => x.startsWith("Hauteur de plafond"))).toBe(false);
  });

  it("les murs sont extrudés depuis calculerPlan, percés à la fenêtre et à l'ouverture", () => {
    // Mur de la fenêtre (m6) : plein avant, allège + linteau sous/au-dessus de la fenêtre, plein après.
    const m6 = scene.boites.filter((b) => b.murRef === "m6").map((b) => b.id);
    expect(m6).toEqual(["mur-m6-plein-0", "mur-m6-allege-0", "mur-m6-linteau-0", "mur-m6-plein-fin"]);
    expect(boite("mur-m6-plein-0").taille[0]).toBe(1860); // = position mesurée de la fenêtre
    expect(boite("mur-m6-allege-0").taille[0]).toBe(1130); // = largeur mesurée
    // Ouverture de 99 cm au bout de m5 : linteau seulement, pas d'allège.
    const m5 = scene.boites.filter((b) => b.murRef === "m5").map((b) => b.id);
    expect(m5).toContain("mur-m5-linteau-0");
    expect(m5.some((id) => id.startsWith("mur-m5-allege"))).toBe(false);
    expect(boite("mur-m5-plein-0").taille[0]).toBe(2220);
    // Vitre dans la fenêtre.
    expect(boite("vitre-e1").materiau).toBe("vitre");
  });

  it("chaque mur a sa normale vers l'extérieur (pour le masquer quand il cache la pièce)", () => {
    const n = (id: string) => boite(id).normaleExterieure!.map((v) => v + 0); // +0 : normalise -0
    expect(n("mur-m1-plein-fin")).toEqual([0, -1]); // mur du haut : extérieur au nord
    expect(n("mur-m6-plein-0")).toEqual([-1, 0]); // mur de la fenêtre : extérieur à l'ouest
  });

  it("meubles en blocs, comptoir sur l'évier et le lave-vaisselle, pas sur la cuisinière", () => {
    expect(boite("el-e2").materiau).toBe("armoire");
    expect(boite("comptoir-e2")).toBeTruthy();
    expect(boite("comptoir-e3")).toBeTruthy();
    expect(scene.boites.find((b) => b.id === "comptoir-e4")).toBeUndefined();
    expect(boite("cuve-e2").materiau).toBe("cuve");
    // Garde-manger : 97 cm confirmés, mais hauteur/profondeur types → supposé.
    expect(boite("el-e7").taille[0]).toBe(970);
    expect(boite("el-e7").etat).toBe("SCHEMATIQUE");
  });

  it("tout tient dans la pièce (± l'épaisseur des murs)", () => {
    for (const b of scene.boites) {
      expect(b.centre[0]).toBeGreaterThanOrEqual(-150);
      expect(b.centre[0]).toBeLessThanOrEqual(3210 + 150);
      expect(b.centre[2]).toBeGreaterThanOrEqual(-150);
      expect(b.centre[2]).toBeLessThanOrEqual(3970 + 150);
      expect(b.centre[1] + b.taille[1] / 2).toBeLessThanOrEqual(PLAFOND_DEFAUT_MM + 1);
    }
  });

  it("salle de bain sans mesures : tout est listé comme supposé", () => {
    const s = construireScene3d(SALLE_DE_BAIN);
    expect(s.suppositions.join(" | ")).toMatch(/Hauteur de plafond/);
    expect(s.suppositions.join(" | ")).toMatch(/4 murs non confirmés/);
    expect(s.boites.some((b) => b.materiau === "sanitaire")).toBe(true);
  });
});
