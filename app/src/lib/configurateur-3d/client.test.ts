import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { catalogueClient, rolesClient, sceneClient, texteChoix, verifierChoixClient, zonesClient } from "./scene/client";
import { choixParDefaut, configSceneSchema } from "./scene/schema";
import { GABARITS_DEFAUT, pieceDe, prenomDe, remplir } from "./serveur/messages";
import { sceneDepuisFiche } from "./depuis-fiche";
import { planSvg } from "./plan-svg";
import { validerScene } from "./scene/valider";
import { contientUnPrix } from "@/lib/marketing/publication";
import type { FicheSaisie } from "@/lib/fiches/types";

const scene = configSceneSchema.parse(demoCuisine);

describe("vue du client", () => {
  it("zones visibles dans l'ordre, finis offerts", () => {
    expect(zonesClient(scene).map((z) => z.id)).toEqual(["mur-frigo", "dessus-comptoir", "cuisson", "buffet"]);
    const r = rolesClient(scene, CATALOGUE_PILOTE);
    expect(r.map((x) => [x.role, x.finis.length])).toEqual([["armoiresHaut", 23], ["armoiresBas", 23], ["comptoir", 10], ["dosseret", 14], ["poignees", 6], ["plancher", 10], ["murs", 25]]);
  });

  it("scène publique : zones cachées réduites à leur défaut, vues internes retirées", () => {
    const s = { ...scene, zones: [...scene.zones, { id: "cachee", titre: "Cachée", visibleClient: false, variantes: [{ id: "a", titre: "A", modules: [] }, { id: "b", titre: "B", modules: [] }], defaut: "b" }] };
    const pub = sceneClient(s);
    expect(pub.zones.find((z) => z.id === "cachee")!.variantes!.map((v) => v.id)).toEqual(["b"]);
    expect(pub.vues.map((v) => v.id)).toEqual(["cuisine", "frigo", "sam", "ensemble"]);
  });

  it("catalogue public : sans lien produit ni gamme", () => {
    const c = catalogueClient(scene, CATALOGUE_PILOTE.map((f) => ({ ...f, materialId: "secret", gamme: "haut-de-gamme" }) as typeof f));
    expect(JSON.stringify(c)).not.toMatch(/secret|haut-de-gamme/);
  });

  it("choix du client vérifiés : refuse une variante ou un fini non offert", () => {
    expect(verifierChoixClient(scene, CATALOGUE_PILOTE, { variantes: { "mur-frigo": "vin" }, finis: { comptoir: "quartz-noir" } })?.variantes["mur-frigo"]).toBe("vin");
    expect(verifierChoixClient(scene, CATALOGUE_PILOTE, { variantes: { "mur-frigo": "piscine" } })).toBeNull();
    expect(verifierChoixClient(scene, CATALOGUE_PILOTE, { finis: { comptoir: "or-massif" } })).toBeNull();
    expect(verifierChoixClient(scene, CATALOGUE_PILOTE, { variantes: { inconnue: "x" } })).toBeNull();
  });

  it("texte des choix lisible", () => {
    const t = texteChoix(scene, CATALOGUE_PILOTE, choixParDefaut(scene));
    expect(t).toContain("Mur du frigo : Armoire de coin + armoire jusqu'au comptoir");
    expect(t).toContain("Armoires du bas et îlot : Noir");
  });
});

describe("messages d'envoi", () => {
  const vars = { prenom: "Annie", piece: "cuisine", lien: "https://exemple.ca/c/abc", contact_nom: "Jean", contact_tel: "418 555-0142", signature: "Exemple" };
  it("gabarits remplis : lien présent, aucun montant, texto court", () => {
    const courriel = remplir(GABARITS_DEFAUT.courriel, vars);
    const texto = remplir(GABARITS_DEFAUT.texto, vars);
    expect(courriel).toContain(vars.lien);
    expect(courriel).toMatch(/^Bonjour Annie,/);
    expect(courriel.trim().endsWith("Exemple")).toBe(true);
    expect(texto).toContain(vars.lien);
    expect(texto.length).toBeLessThanOrEqual(320);
    for (const t of [courriel, texto, remplir(GABARITS_DEFAUT.relance, vars), remplir(GABARITS_DEFAUT.relanceOuverte, vars)]) expect(contientUnPrix(t)).toBe(false);
    expect(courriel).not.toMatch(/\{\{/);
  });
  it("prénom et pièce", () => {
    expect(prenomDe("Annie Exemple")).toBe("Annie");
    expect(pieceDe("Cuisine d'Annie Exemple")).toBe("cuisine");
    expect(pieceDe("Salle de bain du haut")).toBe("salle de bain");
    expect(pieceDe("Projet X")).toBe("projet");
  });
});

describe("coquille depuis une fiche de mesures", () => {
  const m = (mm: number | null) => ({ mm, etat: mm == null ? "NON_MESUREE" : "CONFIRMEE" }) as const;
  const fiche: FicheSaisie = {
    type: "CUISINE", nom: "Cuisine", hauteurPlafond: m(2438), murs: [
      { ref: "a", direction: "E", longueur: m(3600) },
      { ref: "b", direction: "S", longueur: m(3000) },
      { ref: "c", direction: "O", longueur: { mm: 3600, etat: "ESTIMEE" } },
      { ref: "d", direction: "N", longueur: m(3000) },
    ],
    elements: [
      { ref: "f1", type: "FENETRE", murRef: "a", position: m(1200), largeur: m(1000), profondeur: m(null), hauteur: m(1100), hauteurSol: m(1000) },
      { ref: "p1", type: "PORTE", murRef: "c", position: m(400), largeur: m(810), profondeur: m(null), hauteur: m(2030), hauteurSol: m(0) },
      { ref: "ab", type: "ARMOIRE_BASSE", murRef: "b", position: m(0), largeur: m(1800), profondeur: m(610), hauteur: m(null), hauteurSol: m(null) },
    ],
  };
  it("murs en pouces, sens horaire, ouvertures, mesures à confirmer, valide", () => {
    const { scene: s } = sceneDepuisFiche(fiche);
    expect(s.plafond).toBe(96);
    expect(s.murs.map((x) => x.id)).toEqual(["m-a", "m-b", "m-c", "m-d"]);
    expect(s.murs[0]).toMatchObject({ de: [0, 0], a: [141.7, 0] });
    expect(s.murs[0].ouvertures).toEqual([{ type: "fenetre", debut: 47.2, largeur: 39.4, allege: 39.4, hauteur: 43.3 }]);
    expect(s.murs[2].aConfirmer).toBe(true);
    expect(s.elementsFixes).toEqual([]);
    expect(validerScene(s, { catalogue: CATALOGUE_PILOTE }).erreurs).toEqual([]);
  });
  it("avec l'aménagement : armoire du bas reprise sur son mur", () => {
    const { scene: s } = sceneDepuisFiche(fiche, { avecAmenagement: true });
    expect(s.elementsFixes).toEqual([{ type: "armoireBas", id: "exist-ab", mur: "m-b", de: 0, a: 70.9, profondeur: 24 }]);
    expect(validerScene(s).ok).toBe(true);
  });
});

describe("plan vu de haut", () => {
  it("SVG avec les murs, les zones et les notes", () => {
    const svg = planSvg(scene, null, { notes: [{ numero: 3, x: 100, y: 50 }] });
    expect(svg).toMatch(/^<svg /);
    expect(svg).toContain("m-evier · 212 po");
    expect(svg).toContain(">mur-frigo<");
    expect(svg).toContain(">3</text>");
  });
});

describe("gabarits intégrés", () => {
  it("chaque gabarit est une scène valide (toutes ses variantes)", async () => {
    const { GABARITS_INTEGRES } = await import("./gabarits");
    for (const g of GABARITS_INTEGRES) {
      const r = validerScene(g.scene(), { catalogue: CATALOGUE_PILOTE });
      expect({ gabarit: g.id, erreurs: r.erreurs }).toEqual({ gabarit: g.id, erreurs: [] });
    }
  });
});
