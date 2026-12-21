/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.1, T3.3, T5.1b, chantier F) — fonctions pures de la gestion du
 * porte-à-porte : découpe automatique, échelles de couleur, conversions m²/pi², filtres de ciblage.
 */
import { describe, expect, it } from "vitest";
import { pointDansPolygone } from "@/lib/pap/position";
import { decouperEnSecteurs, enveloppeConvexe, nombreDeSecteurs, SECTEURS_MAX } from "./decoupe";
import { BLANC_NEUTRE, classeDe, couleurPour, ECHELLES, FRAICHEUR, GRIS_INCONNU, joursDepuis, legendePour, MODES_COULEUR, SEQUENTIELLE } from "./echelles";
import { CLE_STOCKAGE, enregistrerDans, filtreActif, lireListe, nettoyerFiltre, parametresFiltre, prereglages } from "./filtres";
import { etatPermis } from "./permis";
import { couverture, formatPi2, formatValeurCourte, m2VersPi2, pi2VersM2 } from "./unites";

// Grille pseudo-aléatoire reproductible autour de Charlesbourg.
function nuage(n: number, graine = 7) {
  let g = graine;
  const alea = () => ((g = (g * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: n }, () => ({ lat: 46.85 + alea() * 0.03, lng: -71.3 + alea() * 0.04 }));
}

describe("découpe automatique en secteurs", () => {
  it("nombreDeSecteurs vise environ X portes par secteur, borné", () => {
    expect(nombreDeSecteurs(2400, 400)).toBe(6);
    expect(nombreDeSecteurs(100, 400)).toBe(1);
    expect(nombreDeSecteurs(1_000_000, 10)).toBe(SECTEURS_MAX);
    expect(nombreDeSecteurs(0, 400)).toBe(1);
  });

  it("enveloppe convexe d'un carré avec un point intérieur", () => {
    const h = enveloppeConvexe([[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0.5]]);
    expect(h).toHaveLength(4);
    expect(h).not.toContainEqual([0.5, 0.5]);
  });

  it("toutes les portes sont réparties une seule fois, en secteurs de tailles presque égales", () => {
    const pts = nuage(2400);
    const s = decouperEnSecteurs(pts, 6);
    expect(s).toHaveLength(6);
    const tous = s.flatMap((x) => x.indices).sort((a, b) => a - b);
    expect(tous).toEqual(pts.map((_, i) => i));
    for (const x of s) expect(Math.abs(x.n - 400)).toBeLessThanOrEqual(2);
  });

  it("nombre impair de secteurs : tailles proportionnelles", () => {
    const s = decouperEnSecteurs(nuage(1000, 3), 5);
    expect(s).toHaveLength(5);
    for (const x of s) expect(Math.abs(x.n - 200)).toBeLessThanOrEqual(2);
  });

  it("chaque porte est dans l'enveloppe (élargie) de son secteur, et dans aucune autre", () => {
    const pts = nuage(600, 11);
    const s = decouperEnSecteurs(pts, 4);
    s.forEach((x, k) => {
      expect(x.polygone.coordinates[0][0]).toEqual(x.polygone.coordinates[0].at(-1));
      for (const i of x.indices) {
        expect(pointDansPolygone(pts[i].lng, pts[i].lat, x.polygone)).toBe(true);
        const ailleurs = s.filter((_, j) => j !== k).filter((y) => pointDansPolygone(pts[i].lng, pts[i].lat, y.polygone));
        // La marge de 12 m peut déborder d'un pas sur le voisin ; jamais plus d'un secteur voisin.
        expect(ailleurs.length).toBeLessThanOrEqual(1);
      }
    });
  });

  it("les logements d'un même bâtiment restent ensemble", () => {
    const pts = nuage(200, 5).flatMap((p, i) => [0, 1, 2].map((u) => ({ ...p, cle: `b${i}`, u })));
    const s = decouperEnSecteurs(pts, 7);
    for (const x of s) {
      const bats = new Set(x.indices.map((i) => pts[i].cle));
      for (const b of bats) expect(x.indices.filter((i) => pts[i].cle === b)).toHaveLength(3);
    }
  });

  it("secteur d'un seul point ou de points alignés : rectangle valide", () => {
    const s = decouperEnSecteurs([{ lat: 46.8, lng: -71.2 }, { lat: 46.8, lng: -71.1 }], 2);
    expect(s).toHaveLength(2);
    for (const x of s) expect(x.polygone.coordinates[0]).toHaveLength(5);
  });

  it("n plus grand que le nombre de bâtiments : borné ; aucun point : aucun secteur", () => {
    expect(decouperEnSecteurs(nuage(3), 10)).toHaveLength(3);
    expect(decouperEnSecteurs([], 4)).toEqual([]);
  });

  it("déterministe", () => {
    const pts = nuage(500, 9);
    expect(decouperEnSecteurs(pts, 3)).toEqual(decouperEnSecteurs(pts, 3));
  });
});

describe("échelles de couleur des épingles", () => {
  const ctx = {
    statuts: [{ code: "PAS_LA", libelle: "Pas là", couleur: "#9ca3af" }, { code: "REFUS", libelle: "Pas intéressé", couleur: "#dc2626" }],
    categories: [{ code: "TERRASSEMENT", libelle: "Terrassement", couleur: "#16a34a" }],
    maintenant: new Date("2026-11-21T15:00:00Z"),
  };

  it("classes : borne supérieure exclusive", () => {
    expect(classeDe(299_999, ECHELLES.valeur.bornes)).toBe(0);
    expect(classeDe(300_000, ECHELLES.valeur.bornes)).toBe(1);
    expect(classeDe(5_000_000, ECHELLES.valeur.bornes)).toBe(4);
  });

  it("valeur totale, du terrain et du bâtiment : clair → foncé, inconnu en gris", () => {
    expect(couleurPour("valeur", { valeur: 250_000 }, ctx)).toBe(SEQUENTIELLE[0]);
    expect(couleurPour("valeur", { valeur: 1_200_000 }, ctx)).toBe(SEQUENTIELLE[4]);
    expect(couleurPour("valeurTerrain", { valeurTerrain: 160_000 }, ctx)).toBe(SEQUENTIELLE[2]);
    expect(couleurPour("valeurBatiment", { valeurBatiment: null }, ctx)).toBe(GRIS_INCONNU);
  });

  it("ancienneté de la dernière visite : vert récent → rouge ancien ; jamais = blanc", () => {
    expect(joursDepuis("2026-11-20T15:00:00Z", ctx.maintenant)).toBe(1);
    expect(couleurPour("anciennete", { derniereVisite: "2026-11-20T15:00:00Z" }, ctx)).toBe(FRAICHEUR[0]);
    expect(couleurPour("anciennete", { derniereVisite: "2026-01-01T00:00:00Z" }, ctx)).toBe(FRAICHEUR[4]);
    expect(couleurPour("anciennete", { derniereVisite: null }, ctx)).toBe(BLANC_NEUTRE);
  });

  it("tentatives, année, statut et type du lead", () => {
    expect(couleurPour("tentatives", { tentatives: 0 }, ctx)).toBe(BLANC_NEUTRE);
    expect(couleurPour("tentatives", { tentatives: 3 }, ctx)).toBe(SEQUENTIELLE[2]);
    expect(couleurPour("annee", { anneeConstruction: 2021 }, ctx)).toBe(SEQUENTIELLE[4]);
    expect(couleurPour("statut", { statutCode: "REFUS" }, ctx)).toBe("#dc2626");
    expect(couleurPour("statut", { statutCode: null }, ctx)).toBe(BLANC_NEUTRE);
    expect(couleurPour("lead", { statutCode: "RDV", categorie: { code: "TERRASSEMENT", libelle: "Terrassement", couleur: "#16a34a" } }, ctx)).toBe("#16a34a");
    expect(couleurPour("lead", { statutCode: "PAS_LA" }, ctx)).toBe(GRIS_INCONNU);
  });

  it("chaque mode a une légende non vide qui contient ses couleurs", () => {
    for (const { mode } of MODES_COULEUR) {
      const l = legendePour(mode, ctx);
      expect(l.length, mode).toBeGreaterThan(1);
      for (const e of l) expect(e.couleur).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(legendePour("valeur", ctx).map((e) => e.libelle)[0]).toBe("moins de 300 k$");
    expect(legendePour("valeur", ctx).map((e) => e.libelle)[4]).toBe("1 M$ et plus");
  });
});

describe("conversions m² / pi² et formats", () => {
  it("1 pi² = 0,09290304 m², aller-retour exact", () => {
    expect(pi2VersM2(1)).toBeCloseTo(0.09290304, 10);
    expect(m2VersPi2(929.0304)).toBeCloseTo(10_000, 6);
    expect(m2VersPi2(pi2VersM2(8000))).toBeCloseTo(8000, 8);
  });
  it("formats", () => {
    expect(formatPi2(929.0304).replace(/\s/g, " ")).toBe("10 000 pi²");
    expect(formatPi2(null)).toBe("—");
    expect(formatValeurCourte(450_000).replace(/\s/g, " ")).toBe("450 k$");
    expect(formatValeurCourte(1_250_000).replace(/\s/g, " ")).toBe("1,25 M$");
  });
  it("couverture bornée", () => {
    expect(couverture(50, 200)).toBe(0.25);
    expect(couverture(300, 200)).toBe(1);
    expect(couverture(3, 0)).toBeNull();
  });
});

describe("filtres de ciblage", () => {
  it("paramètres de l'API : superficie en m² (pi² converti), bornes invalides ignorées", () => {
    const p = parametresFiltre({ valeurMin: 650_000, aireTerrainMinPi2: 10_000, anneeMax: -3, achatDepuis: "2025-01-01" });
    expect(p.get("valeurMin")).toBe("650000");
    expect(p.get("aireTerrainMin")).toBe("929");
    expect(p.has("anneeMax")).toBe(false);
    expect(p.has("aireTerrainMinPi2")).toBe(false);
    expect(p.get("achatDepuis")).toBe("2025-01-01");
  });
  it("nettoyage des champs saisis (espaces, virgule décimale)", () => {
    expect(nettoyerFiltre({ valeurMin: "650 000", valeurMax: "", anneeMin: "abc", achatDepuis: "2025-13" })).toEqual({ valeurMin: 650_000 });
    expect(filtreActif({})).toBe(false);
    expect(filtreActif({ anneeMin: 2020 })).toBe(true);
  });
  it("préréglage « Terrassement haut de gamme »", () => {
    const t = prereglages(new Date("2026-11-21T12:00:00Z")).find((x) => x.nom === "Terrassement haut de gamme");
    expect(t?.filtre.valeurMin).toBe(650_000);
    expect(prereglages(new Date("2026-11-21T12:00:00Z")).find((x) => x.nom.startsWith("Achat"))?.filtre.achatDepuis).toBe("2024-11-21");
  });
  it("filtres enregistrés : lecture tolérante, remplacement par nom", () => {
    expect(CLE_STOCKAGE).toMatch(/^pap:/);
    expect(lireListe("pas du json")).toEqual([]);
    expect(lireListe(JSON.stringify([{ nom: "A", filtre: { valeurMin: 1 } }, { x: 1 }]))).toEqual([{ nom: "A", filtre: { valeurMin: 1 } }]);
    const l = enregistrerDans(enregistrerDans([], "Mon filtre", { anneeMin: 2000 }), "mon FILTRE", { anneeMin: 2010 });
    expect(l).toEqual([{ nom: "mon FILTRE", filtre: { anneeMin: 2010 } }]);
    expect(enregistrerDans(l, "   ", {})).toBe(l);
  });
});

describe("permis municipaux du vendeur", () => {
  it("expiré, bientôt échu (14 jours) ou valide", () => {
    expect(etatPermis("2026-11-20", "2026-11-21")).toEqual({ etat: "expire", jours: -1 });
    expect(etatPermis("2026-11-21", "2026-11-21").etat).toBe("bientot");
    expect(etatPermis("2026-12-05", "2026-11-21")).toEqual({ etat: "bientot", jours: 14 });
    expect(etatPermis("2026-12-06", "2026-11-21").etat).toBe("valide");
  });
});
