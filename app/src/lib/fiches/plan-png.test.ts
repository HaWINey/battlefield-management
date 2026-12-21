import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { CUISINE } from "./exemples";
import { rendrePlanSvg } from "./plan-svg";
import { elargirPourImage, planPng, taillePlan } from "./plan-png";

// Node ≥ 20 seulement (sharp 0.35) : exclu sur l'hôte en Node 18 par vitest.config.ts.
describe("plan → PNG (serveur)", () => {
  const svg = rendrePlanSvg(CUISINE, { unite: "cm" });

  it("taille demandée, proportions du plan gardées", async () => {
    const png = await planPng(svg, 1600);
    const m = await sharp(png).metadata();
    expect(m.format).toBe("png");
    expect(m.width).toBe(1600);
    expect(m.height).toBe(taillePlan(elargirPourImage(svg), 1600).hauteur);
  });

  it("le TEXTE est bien dessiné (sinon une police manque) : l'image change si on retire les <text>", async () => {
    const sansTexte = svg.replace(/<text[^>]*>[^<]*<\/text>/g, "");
    const [a, b] = await Promise.all([planPng(svg, 800), planPng(sansTexte, 800)]);
    const [pa, pb] = await Promise.all([sharp(a).raw().toBuffer(), sharp(b).raw().toBuffer()]);
    let differents = 0;
    for (let i = 0; i < pa.length; i++) if (pa[i] !== pb[i]) differents++;
    expect(differents).toBeGreaterThan(1000);
  });

  it("le SVG d'origine n'est pas modifié", async () => {
    const avant = svg;
    await planPng(svg, 400);
    expect(svg).toBe(avant);
    expect(svg).toContain('width="100%"');
  });
});
