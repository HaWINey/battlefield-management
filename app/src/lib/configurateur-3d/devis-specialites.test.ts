/**
 * H2 : devis technique par spécialité tiré de la 3D (scène Démo, choix par défaut, pertes par défaut).
 */
import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { configSceneSchema, completerChoix } from "./scene/schema";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { calculerMetre } from "./metre";
import { detail3dPour, devisParSpecialite, SECTION_DE_SPECIALITE } from "./devis-specialites";
import { devisTechnique, infosClientTrouvees } from "@/lib/sous-traitants/travaux-specialites";
import { SPECIALITES } from "@/lib/sous-traitants/specialites";

const SCENE = configSceneSchema.parse(demoCuisine);
const sections = () => {
  const choix = completerChoix(SCENE, null);
  return devisParSpecialite(SCENE, choix, CATALOGUE_PILOTE, calculerMetre(SCENE, choix, CATALOGUE_PILOTE));
};
const INFOS = { noms: ["Annie Exemple"], telephones: ["418 555-1234"], courriels: ["annie@exemple.ca"], adresses: ["123 rue des Érables, Lévis"] };

describe("devis par spécialité tiré de la 3D", () => {
  it("une section par spécialité de la cuisine Démo", () => {
    const s = sections();
    expect(Object.keys(s).sort()).toEqual(["armoires", "ceramique", "comptoirs", "electricite", "peinture", "plancher", "plomberie"].sort());
    const cer = s.ceramique!.join("\n");
    expect(cer).toMatch(/^- Dosseret : .+ ; [\d,]+ pi² net, [\d,]+ pi² à commander \(\+ 10 % de perte\)/);
    expect(cer).toContain("découpe autour de 1 fenêtre");
    expect(cer).toMatch(/Prises et interrupteurs à contourner : environ \d+/);
    const arm = s.armoires!.join("\n");
    expect(arm).toMatch(/- Haut : .+/);
    expect(arm).toMatch(/× bas [\d,]+ × [\d,]+ × [\d,]+ po \(L × H × P\)/);
    expect(arm).toMatch(/- Façades : \d+ porte\(s\).*\d+ tiroir\(s\)/);
    expect(arm).toMatch(/- Poignées : .+, forme .+ ; \d+/);
    expect(arm).toMatch(/- Moulures : .+ pi lin\. net/);
    expect(s.plomberie!.join("\n")).toMatch(/- Évier : le mur de 17 pi 8 po, centré à 12 pi 4 po du coin gauche, 2 pi 9 po de large/);
    const ele = s.electricite!.join("\n");
    expect(ele).toMatch(/- Îlot : élément libre/);
    expect(ele).toMatch(/- DEL sous les armoires du haut : environ [\d,]+ pi lin\./);
    expect(ele).toMatch(/- Suspensions : 2, dont 2 au-dessus de l'îlot/);
    expect(ele).toMatch(/- Hotte cheminée inox : le mur de 17 pi 8 po/);
    expect(ele).toMatch(/- Plaque de cuisson et four encastré : .+ ; circuit 240 V/);
    expect(s.peinture!.join("\n")).toMatch(/Peinture des murs : .+ ; [\d,]+ pi² net/);
    expect(s.plancher!.join("\n")).toMatch(/^- Plancher : .+ pi² net/);
  });

  it("aucune info du client ni nom de mur ou de zone (désignations neutres)", () => {
    const tout = Object.values(sections()).flat().join("\n");
    expect(infosClientTrouvees(tout, INFOS)).toEqual([]);
    expect(tout).not.toMatch(/Démo|Annie|m-evier|m-frigo|Mur du frigo/);
  });

  it("spécialités reliées et devis : rien pour une spécialité sans section, en-tête avec la version", () => {
    for (const sp of Object.keys(SECTION_DE_SPECIALITE)) expect(SPECIALITES).toContain(sp);
    const s = sections();
    expect(detail3dPour(s, "Plombier", 4)[0]).toBe("Détail tiré de la conception 3D (version 4, mesures à confirmer sur place) :");
    expect(detail3dPour(s, "Gypse / tirage de joints", 4)).toEqual([]);
    const g = { specialite: "Plombier" as const, travaux: [{ assemblyCode: "PLOMBERIE_CUISINE", libelle: "Plomberie de cuisine", details: [], materiaux: [], options: [1] }] };
    const avec = devisTechnique(g, { entreprise: "Exemple", detail3d: detail3dPour(s, "Plombier", 4) });
    expect(avec).toContain("- Évier : le mur de 17 pi 8 po");
    expect(devisTechnique(g, { entreprise: "Exemple" })).toBe(devisTechnique(g, { entreprise: "Exemple", detail3d: [] }));
    expect(devisTechnique(g, { entreprise: "Exemple" })).not.toContain("conception 3D");
  });
});
