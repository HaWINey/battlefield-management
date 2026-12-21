import { describe, expect, it } from "vitest";
import { NON_MESUREE, type ElementSaisie, type FicheSaisie, type Mesure, type MurSaisie } from "../types";
import { sacsAutonivelant, SEUILS_GEOMETRIE, verifierGeometrie } from "./geometrie-piece";

const c = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });
const mur = (ref: string, direction: MurSaisie["direction"], mm: number | null, o: Partial<MurSaisie> = {}): MurSaisie =>
  ({ ref, direction, longueur: mm === null ? NON_MESUREE : c(mm), ...o });
const el = (p: Partial<ElementSaisie> & Pick<ElementSaisie, "ref" | "type">): ElementSaisie => ({
  murRef: null, position: NON_MESUREE, largeur: NON_MESUREE, profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE, ...p,
});
/** Cuisine 4 000 × 3 000 mm, armoires du bas sur les murs 1 et 2. */
const cuisine = (o: Partial<FicheSaisie> = {}): FicheSaisie => ({
  type: "CUISINE", nom: "Cuisine", hauteurPlafond: c(2440),
  murs: [mur("m1", "E", 4000), mur("m2", "S", 3000), mur("m3", "O", 4000), mur("m4", "N", 3000)],
  elements: [
    el({ ref: "a1", type: "ARMOIRE_BASSE", murRef: "m1", position: c(0), largeur: c(2400), profondeur: c(610), hauteur: c(876) }),
    el({ ref: "a2", type: "ARMOIRE_BASSE", murRef: "m2", position: c(0), largeur: c(1200), profondeur: c(610), hauteur: c(876) }),
  ],
  ...o,
});
const diag = (mm: number) => [{ ref: "d1", deMurRef: "m1", aMurRef: "m3", longueur: c(mm) }];

describe("équerre", () => {
  it("sans diagonale, l'équerre n'est que supposée : mesure manquante, aucun constat d'équerre", () => {
    const r = verifierGeometrie(cuisine());
    expect(r.constats.some((x) => x.id.startsWith("equerre:"))).toBe(false);
    expect(r.manquantes.map((m) => m.message).join(" ")).toMatch(/Pas de diagonale/);
  });

  it("une pièce d'équerre (diagonale de 5 000 mm) donne 4 coins corrects", () => {
    const r = verifierGeometrie(cuisine({ controles: diag(5000) }));
    const coins = r.constats.filter((x) => x.id.startsWith("equerre:"));
    expect(coins).toHaveLength(4);
    expect(coins.every((x) => x.gravite === "ok")).toBe(true);
    expect(coins.every((x) => x.lignes.length === 0)).toBe(true);
  });

  it("une diagonale trop longue de 20 mm rend les coins hors d'équerre, avec chantournage et fileur proposés", () => {
    const r = verifierGeometrie(cuisine({ controles: diag(5020) }));
    const coins = r.constats.filter((x) => x.id.startsWith("equerre:"));
    expect(coins).toHaveLength(4);
    // ≈ 0,5° : environ 3/8 po sur 4 pi, au-delà du seuil de correction.
    for (const k of coins) {
      expect(k.gravite).toBe("corriger");
      expect(k.valeurMm!).toBeGreaterThan(SEUILS_GEOMETRIE.equerreCorrigerMm);
      expect(k.phrase).toMatch(/hors d'équerre de 0,\d°, soit .* po sur 4 pi/);
    }
    // Le coin 2 (entre les murs 1 et 2) porte des armoires des deux côtés.
    const coin2 = coins.find((k) => k.cible === "mur:m2")!;
    expect(coin2.lignes.map((l) => l.code)).toEqual(["CHANTOURNAGE_COMPTOIR", "MO_CHANTOURNAGE", "FILEUR_AJUSTEMENT"]);
    expect(coin2.lignes.every((l) => !("prix" in l))).toBe(true);
    // Le coin 4 (murs 3 et 4) n'a pas d'armoires : rien à proposer.
    expect(coins.find((k) => k.cible === "mur:m4")!.lignes).toEqual([]);
  });

  it("les seuils sont réglables", () => {
    const r = verifierGeometrie(cuisine({ controles: diag(5020) }), { seuils: { equerreOkMm: 50, equerreCorrigerMm: 60 } });
    expect(r.constats.filter((x) => x.id.startsWith("equerre:")).every((x) => x.gravite === "ok")).toBe(true);
  });

  it("un mur non mesuré empêche la vérification", () => {
    const r = verifierGeometrie(cuisine({ murs: [mur("m1", "E", 4000), mur("m2", "S", null), mur("m3", "O", 4000), mur("m4", "N", 3000)] }));
    expect(r.manquantes.some((m) => m.id === "equerre:murs")).toBe(true);
  });
});

describe("aplomb et ventre", () => {
  it("un mur hors d'aplomb de 12 mm avec armoires : cales et main-d'œuvre", () => {
    const f = cuisine();
    f.murs[0] = { ...f.murs[0], aplombMm: 12 };
    const r = verifierGeometrie(f);
    const k = r.constats.find((x) => x.id === "aplomb:m1")!;
    expect(k.gravite).toBe("corriger");
    expect(k.phrase).toMatch(/hors d'aplomb de 1\/2 po/);
    expect(k.lignes.find((l) => l.code === "CALES")!.quantite).toBe(4);
    expect(k.lignes.find((l) => l.code === "MO_AJUSTEMENT_ARMOIRES")!.quantite).toBe(1);
  });

  it("un mur d'aplomb est correct ; un mur à armoires non vérifié est signalé", () => {
    const f = cuisine();
    f.murs[0] = { ...f.murs[0], aplombMm: 3 };
    const r = verifierGeometrie(f);
    expect(r.constats.find((x) => x.id === "aplomb:m1")!.gravite).toBe("ok");
    expect(r.manquantes.some((m) => m.id === "aplomb:m2")).toBe(true);
    expect(r.manquantes.some((m) => m.id === "aplomb:m3")).toBe(false); // pas d'armoires sur ce mur
  });

  it("le ventre vient des options (ou d'un champ ventreMm du mur) ; au-delà de 1/4 po, ragréage", () => {
    const r = verifierGeometrie(cuisine(), { ventresMm: { m1: 8 } });
    const k = r.constats.find((x) => x.id === "ventre:m1")!;
    expect(k.gravite).toBe("corriger");
    expect(k.lignes.find((l) => l.code === "RAGREAGE_MUR")!.quantite).toBe(14); // 4 000 mm = 13,1 pi → 14 pi lin.
    const f = cuisine();
    f.murs[2] = { ...f.murs[2], ventreMm: 2 } as MurSaisie;
    expect(verifierGeometrie(f).constats.find((x) => x.id === "ventre:m3")!.gravite).toBe("ok");
  });
});

describe("niveau du plancher", () => {
  it("calcule les sacs d'autonivelant selon l'aire et l'écart", () => {
    // 12 m² × (7,5 + 3 mm) × 1,10 = 0,1386 m³ → 9,8 sacs → 10.
    expect(sacsAutonivelant(129.17, 15)).toBe(10);
    expect(sacsAutonivelant(1, 1)).toBe(1);
  });

  it("plancher hors niveau de 15 mm : autonivelant, apprêt, main-d'œuvre et cales des caissons", () => {
    const r = verifierGeometrie(cuisine({ plancherEcartMm: 15 }));
    const k = r.constats.find((x) => x.id === "niveau:plancher")!;
    expect(k.gravite).toBe("corriger");
    const codes = Object.fromEntries(k.lignes.map((l) => [l.code, l]));
    expect(codes.AUTONIVELANT_SAC.quantite).toBe(10);
    expect(codes.AUTONIVELANT_SAC.unite).toBe("sac");
    expect(codes.APPRET_AUTONIVELANT.quantite).toBe(1);
    expect(codes.MO_AUTONIVELANT.quantite).toBe(3.5);
    expect(codes.CALES.quantite).toBe(8);
  });

  it("écart léger : à surveiller sans autonivelant ; non vérifié en cuisine : manquant", () => {
    const r = verifierGeometrie(cuisine({ plancherEcartMm: 7 }));
    const k = r.constats.find((x) => x.id === "niveau:plancher")!;
    expect(k.gravite).toBe("surveiller");
    expect(k.lignes.some((l) => l.code === "AUTONIVELANT_SAC")).toBe(false);
    expect(verifierGeometrie(cuisine()).manquantes.some((m) => m.id === "niveau:plancher")).toBe(true);
    expect(verifierGeometrie(cuisine({ type: "CHAMBRE" })).manquantes.some((m) => m.id === "niveau:plancher")).toBe(false);
  });
});
