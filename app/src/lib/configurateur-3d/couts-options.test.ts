import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { configSceneSchema, choixParDefaut, type ConfigScene, type RoleFini } from "./scene/schema";
import { cleCible, coutSelection, coutsOptions, ecartEntre, texteEcartCout, type LiensPrix } from "./couts-options";

const scene: ConfigScene = configSceneSchema.parse(demoCuisine);
const lien = (nom: string, prix: number | null, unite = "pi²") => ({ materialId: `m-${nom}`, nom, unite, vendorId: "v1", vendorNom: "Fournisseur", prix });

/** Un prix pour chaque fini du catalogue pilote, selon la famille (comptoirs plus chers). */
function liensComplets(): LiensPrix {
  const out: LiensPrix = {};
  for (const f of CATALOGUE_PILOTE) {
    const base = f.famille === "comptoirs" ? 80 : f.famille === "armoires" ? 12 : f.famille === "dosserets" ? 20 : f.famille === "planchers" ? 6 : f.famille === "quincaillerie" ? 9 : 0.2;
    const unite = f.famille === "quincaillerie" ? "un." : f.famille === "armoires" ? "un." : "pi²";
    out[`${f.famille}/${f.cle}`] = lien(f.nom, base + (f.cle.length % 5), unite);
  }
  return out;
}

describe("coûts des options (G4)", () => {
  it("coût d'une sélection : quantité du métré × prix du produit relié, lignes sans prix listées", () => {
    const c = coutSelection(scene, null, CATALOGUE_PILOTE, null, liensComplets());
    expect(c.erreur).toBeUndefined();
    expect(c.lignes.length).toBeGreaterThan(3);
    expect(c.total).toBeGreaterThan(0);
    for (const l of c.lignes) if (l.cout != null) expect(l.cout).toBeCloseTo(l.quantite * l.prix!, 1);
    const sansLiens = coutSelection(scene, null, CATALOGUE_PILOTE, null, {});
    expect(sansLiens.total).toBe(0);
    expect(sansLiens.inconnues.length).toBe(sansLiens.lignes.length);
  });

  it("écart d'un fini : différence de prix × quantité ; même valeur que le défaut = 0", () => {
    const liens = liensComplets();
    const role = (Object.keys(scene.finis) as RoleFini[]).find((r) => r === "comptoir") ?? "comptoir";
    const defaut = choixParDefaut(scene).finis[role]!;
    const famille = scene.finis[role]!.catalogue;
    const autre = CATALOGUE_PILOTE.find((f) => f.famille === famille && f.cle !== defaut)!;
    liens[`${famille}/${defaut}`] = lien("défaut", 50);
    liens[`${famille}/${autre.cle}`] = lien("autre", 70);
    const r = coutsOptions(scene, null, CATALOGUE_PILOTE, null, liens, [
      { genre: "fini", cle: role, valeur: defaut }, { genre: "fini", cle: role, valeur: autre.cle },
    ]);
    expect(r.ecarts[cleCible({ genre: "fini", cle: role, valeur: defaut })]).toBe(0);
    const comptoir = r.selection.lignes.filter((l) => l.cle.startsWith("comptoir")).reduce((s, l) => s + l.quantite, 0);
    expect(r.ecarts[cleCible({ genre: "fini", cle: role, valeur: autre.cle })]).toBeCloseTo(20 * comptoir, 0);
  });

  it("prix inconnu dès qu'une ligne qui change n'a pas de prix ; écart total de la sélection", () => {
    const liens = liensComplets();
    const famille = scene.finis.comptoir!.catalogue;
    const autre = CATALOGUE_PILOTE.find((f) => f.famille === famille && f.cle !== choixParDefaut(scene).finis.comptoir)!;
    liens[`${famille}/${autre.cle}`] = null;
    const r = coutsOptions(scene, { finis: { comptoir: autre.cle } }, CATALOGUE_PILOTE, null, liens);
    expect(r.ecarts[cleCible({ genre: "fini", cle: "comptoir", valeur: autre.cle })]).toBeNull();
    expect(r.ecartSelection).toBeNull();
    expect(r.selection.inconnues.some((t) => t.includes("à préciser"))).toBe(true);
  });

  it("écart entre deux sélections identiques = 0 ; textes", () => {
    const c = coutSelection(scene, null, CATALOGUE_PILOTE, null, liensComplets());
    expect(ecartEntre(c, c)).toBe(0);
    expect(texteEcartCout(1240)).toBe("+ 1 240 $ coût");
    expect(texteEcartCout(-300.4)).toBe("− 300 $ coût");
    expect(texteEcartCout(0.2)).toBe("même coût");
    expect(texteEcartCout(null)).toBe("prix inconnu");
  });

  it("toutes les options de la scène Démo en un temps raisonnable (calcul en direct dans l'éditeur)", () => {
    const t0 = performance.now();
    const r = coutsOptions(scene, null, CATALOGUE_PILOTE, null, liensComplets());
    const ms = performance.now() - t0;
    expect(Object.keys(r.ecarts).length).toBeGreaterThan(5);
    expect(ms).toBeLessThan(3000);
  });
});
