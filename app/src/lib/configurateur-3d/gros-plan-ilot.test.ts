/**
 * Gros plan sur une vraie cuisine (cas signalé : îlot de 60 po en face de l'évier, tabourets, suspensions, comptoir
 * devant les armoires du bas) : la cible est VUE en entier, rien entre la caméra et elle, la caméra dans la pièce.
 * Scène copiée de la prod (textes du client retirés) : fixtures/cuisine-ilot-face-evier.json.
 */
import { describe, expect, it } from "vitest";
import scene from "./fixtures/cuisine-ilot-face-evier.json";
import { construireBoites, modulesActifs, type Boite } from "./build";
import { grosPlan, vueDegagee, type Detail } from "./rendu/gros-plan";
import { completerChoix, configSceneSchema } from "./scene/schema";

const s = configSceneSchema.parse(scene);
const c = completerChoix(s, null);
const boites = construireBoites(s, c);
const types = new Map(modulesActifs(s, c).map((a) => [a.module.id ?? "", a.module.type as string]));
const ECRANS = { ordinateur: { aspect: 880 / 704, libre: 640 / 704 }, cellulaire: { aspect: 390 / 639, libre: 0.64 } };

/** Point visé (l'objet) : la cible ramenée au centre de la zone libre (inverse du décalage de placer). */
const cameraDe = (g: { cible: number[]; distance: number; theta: number; phi: number }) => {
  const sp = Math.sin(g.phi);
  return [g.cible[0] + g.distance * sp * Math.sin(g.theta), g.cible[1] + g.distance * sp * Math.cos(g.theta), g.cible[2] + g.distance * Math.cos(g.phi)];
};
const dans = (p: number[], b: Boite) => p[0] > b.x && p[0] < b.x + b.w && p[1] > b.y && p[1] < b.y + b.d && p[2] > b.z && p[2] < b.z + b.h;

describe("gros plan : cuisine avec îlot face à l'évier", () => {
  for (const [nom, ecran] of Object.entries(ECRANS)) {
    for (const d of ["porteBas", "poignee", "porteIlot", "porteHaut", "evier"] as Detail[]) {
      it(`${d} (${nom}) : caméra dans la pièce, hors des meubles, rien entre elle et l'objet`, () => {
        const r = grosPlan(boites, d, types, 0.5, ecran);
        expect(r, d).not.toBeNull();
        expect(r!.degage, `${d} : un point de vue dégagé existe`).toBe(true);
        const cam = cameraDe(r!.cadrage);
        // jamais à l'intérieur d'un îlot, d'une suspension, d'un tabouret, d'une armoire
        expect(boites.filter((b) => !b.estMur && b.k !== "dalle" && !b.sousPlancher && dans(cam, b)).map((b) => `${b.k}:${b.module}`), d).toEqual([]);
        // rien entre la caméra et l'objet (poignée, coins de la façade…)
        expect(vueDegagee(r!.cadrage, r!.points, boites, r!.propres), d).toBe(true);
        expect(r!.cadrage.distance).toBeLessThan(120);
      });
    }
  }

  it("porte du bas : une armoire du bas (pas de l'îlot), vue entière", () => {
    for (const ecran of Object.values(ECRANS)) {
      const r = grosPlan(boites, "porteBas", types, 0.5, ecran)!;
      expect(r.propres[0].k).toBe("caisson");
      expect(r.propres[0].ilot).toBeFalsy();
      expect(vueDegagee(r.cadrage, r.points, boites, r.propres)).toBe(true);
    }
  });

  it("poignée : centrée sur une poignée de façade d'armoire (pas un îlot, pas un luminaire)", () => {
    for (const ecran of Object.values(ECRANS)) {
      const r = grosPlan(boites, "poignee", types, 0.5, ecran)!;
      expect(r.propres.length).toBe(1);
      expect(["caisson", "haut", "colonne"]).toContain(r.propres[0].k);
      expect(r.propres[0].ilot).toBeFalsy();
      expect(vueDegagee(r.cadrage, r.points, boites, r.propres)).toBe(true);
    }
  });
});
