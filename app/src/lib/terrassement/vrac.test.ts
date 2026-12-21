import { describe, expect, it } from "vitest";
import {
  CAMIONS_VRAC, M3_PAR_PI3, M3_PAR_VG3, MATERIAUX_VRAC, calculerVrac, depuisM3, texteVrac, versM2, versM3, versMetres,
  type IssueVrac, type ResultatVrac,
} from "./vrac";

const ok = (r: IssueVrac): ResultatVrac => {
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe("conversions exactes", () => {
  it("longueurs, surfaces, volumes", () => {
    expect(versMetres(1, "pi")).toBe(0.3048);
    expect(versMetres(12, "po")).toBeCloseTo(0.3048, 12);
    expect(versMetres(30, "cm")).toBeCloseTo(0.3, 12);
    expect(versMetres(150, "mm")).toBeCloseTo(0.15, 12);
    expect(versM2(1, "pi2")).toBeCloseTo(0.09290304, 12);
    expect(versM2(1, "vg2")).toBeCloseTo(0.83612736, 12);
    expect(M3_PAR_VG3).toBeCloseTo(0.764554857984, 12);
    expect(M3_PAR_PI3).toBeCloseTo(0.028316846592, 12);
    expect(versM3(27, "pi3")).toBeCloseTo(M3_PAR_VG3, 12); // 27 pi³ = 1 vg³
    expect(depuisM3(versM3(13, "vg3"), "vg3")).toBeCloseTo(13, 12);
  });
});

describe("tables par défaut", () => {
  it("codes uniques, valeurs positives", () => {
    expect(new Set(MATERIAUX_VRAC.map((m) => m.code)).size).toBe(MATERIAUX_VRAC.length);
    for (const m of MATERIAUX_VRAC) for (const v of [m.densiteTm3, m.foisonnement, m.compaction]) expect(v, m.code).toBeGreaterThan(0);
    expect(new Set(CAMIONS_VRAC.map((c) => c.code)).size).toBe(CAMIONS_VRAC.length);
  });
  it("le MG-20 reprend les constantes de l'estimateur (1,7 t/m³ foisonné, compaction 1,15)", () => {
    const mg = MATERIAUX_VRAC.find((m) => m.code === "MG20")!;
    expect([mg.densiteTm3, mg.compaction]).toEqual([1.7, 1.15]);
  });
});

describe("calculerVrac", () => {
  it("fondation : 100 m² × 0,3 m de MG-20 compacté → 34,5 m³ foisonnés, 58,65 t", () => {
    const r = ok(calculerVrac({ surface: { valeur: 100, unite: "m2" }, epaisseur: { valeur: 0.3, unite: "m" }, etat: "COMPACTE", materiau: "MG20" }));
    expect(r.volumeDonneM3).toBe(30);
    expect(r.m3.compacte).toBe(30);
    expect(r.m3.foisonne).toBe(34.5);
    expect(r.m3.enPlace).toBe(30); // granulat livré : en place = compacté
    expect(r.tonnes).toBe(58.65);
    expect(r.voyages).toBeNull();
    expect(r.avertissements.join(" ")).toMatch(/valeurs par défaut à valider/);
  });
  it("même calcul que la formule PIERRE_034 de l'estimateur (surface pi², épaisseur po)", () => {
    const r = ok(calculerVrac({ surface: { valeur: 500, unite: "pi2" }, epaisseur: { valeur: 8, unite: "po" }, etat: "COMPACTE", materiau: "mg20" }));
    const estimateur = (500 * 8) / 12 / 35.3147 * 1.7 * 1.15;
    expect(r.tonnes).toBeCloseTo(estimateur, 1);
  });
  it("excavation : 40 m³ en place de déblais → foisonné × 1,25, compacté ÷ 1,4, tonnes au foisonné", () => {
    const r = ok(calculerVrac({ volume: { valeur: 40, unite: "m3" }, etat: "EN_PLACE", materiau: "DEBLAIS" }));
    expect(r.m3.foisonne).toBe(50);
    expect(r.m3.compacte).toBeCloseTo(50 / 1.4, 3);
    expect(r.tonnes).toBe(72.5);
    expect(r.vg3.enPlace).toBeCloseTo(40 / M3_PAR_VG3, 3);
  });
  it("volume en vg³ et état foisonné", () => {
    const r = ok(calculerVrac({ volume: { valeur: 10, unite: "vg3" }, etat: "FOISONNE", materiau: "SABLE" }));
    expect(r.m3.foisonne).toBeCloseTo(7.646, 3);
    expect(r.vg3.foisonne).toBe(10);
  });
  it("facteurs propres : remplacent la table et sont signalés", () => {
    const r = ok(calculerVrac({ volume: { valeur: 10, unite: "m3" }, etat: "FOISONNE", materiau: "SABLE", facteurs: { densiteTm3: 2 } }));
    expect(r.tonnes).toBe(20);
    expect(r.materiau.modifie).toBe(true);
    expect(r.materiau.foisonnement).toBe(1.12);
    expect(ok(calculerVrac({ volume: { valeur: 10, unite: "m3" }, etat: "FOISONNE", materiau: "SABLE" })).materiau.modifie).toBe(false);
  });

  describe("voyages : la capacité la plus contraignante décide, arrondi au-dessus", () => {
    it("lourd : limité par le poids", () => {
      // 34,5 m³ foisonnés, 58,65 t ; 10 roues 12 t / 10 m³ → 5 au poids, 4 au volume.
      const r = ok(calculerVrac({ surface: { valeur: 100, unite: "m2" }, epaisseur: { valeur: 30, unite: "cm" }, etat: "COMPACTE", materiau: "MG20", camion: "DIX_ROUES" }));
      expect(r.voyages).toMatchObject({ nombre: 5, limitant: "TONNES", capaciteTonnes: 12, capaciteM3: 10, chargeTonnes: 11.73, chargeM3: 6.9 });
    });
    it("léger : limité par le volume", () => {
      // 50 m³ foisonnés de terre végétale (57,5 t), camion de 20 t et 13 vg³.
      const r = ok(calculerVrac({ volume: { valeur: 50, unite: "m3" }, etat: "FOISONNE", materiau: "TERRE_VEGETALE", camion: { capaciteTonnes: 20, capaciteVolume: { valeur: 13, unite: "vg3" } } }));
      // 13 vg³ = 9,939 m³ → 6 voyages au volume ; 57,5 / 20 → 3 au poids.
      expect(r.voyages).toMatchObject({ nombre: 6, limitant: "VOLUME" });
    });
    it("pas de voyage de trop pour une erreur d'arrondi", () => {
      const r = ok(calculerVrac({ volume: { valeur: 30, unite: "m3" }, etat: "FOISONNE", materiau: "SABLE", facteurs: { densiteTm3: 0.1 }, camion: { capaciteVolume: { valeur: 10, unite: "m3" } } }));
      expect(r.voyages!.nombre).toBe(3);
      expect(r.avertissements.join(" ")).toMatch(/tonnes inconnue/);
    });
    it("réduction de charge (dégel) : moins de tonnes par voyage, donc plus de voyages", () => {
      const base = { surface: { valeur: 100, unite: "m2" as const }, epaisseur: { valeur: 0.3, unite: "m" as const }, etat: "COMPACTE" as const, materiau: "MG20", camion: "DIX_ROUES" };
      const sans = ok(calculerVrac(base)).voyages!.nombre;
      const avec = ok(calculerVrac({ ...base, reductionChargePct: 20 }));
      expect(avec.voyages!.capaciteTonnes).toBe(9.6);
      expect(avec.voyages!.nombre).toBe(7); // 58,65 / 9,6 = 6,1 → 7
      expect(avec.voyages!.nombre).toBeGreaterThan(sans);
    });
  });

  it("refus clairs", () => {
    expect(calculerVrac({ volume: { valeur: 10, unite: "m3" }, etat: "FOISONNE", materiau: "INCONNU" })).toMatchObject({ ok: false });
    expect(calculerVrac({ volume: { valeur: -1, unite: "m3" }, etat: "FOISONNE", materiau: "SABLE" })).toMatchObject({ ok: false });
    expect(calculerVrac({ surface: { valeur: 10, unite: "m2" }, etat: "FOISONNE", materiau: "SABLE" })).toMatchObject({ ok: false });
    expect(calculerVrac({ volume: { valeur: 10, unite: "m3" }, etat: "AUTRE" as never, materiau: "SABLE" })).toMatchObject({ ok: false });
    expect(calculerVrac({ volume: { valeur: 10, unite: "m3" }, etat: "FOISONNE", materiau: "SABLE", camion: "FUSEE" })).toMatchObject({ ok: false });
    expect(calculerVrac({ volume: { valeur: 10, unite: "m3" }, etat: "FOISONNE", materiau: "SABLE", camion: {} })).toMatchObject({ ok: false });
    expect(calculerVrac({ volume: { valeur: 10, unite: "m3" }, etat: "FOISONNE", materiau: "SABLE", facteurs: { compaction: 0 } })).toMatchObject({ ok: false });
    expect(calculerVrac({ volume: { valeur: 10, unite: "m3" }, etat: "FOISONNE", materiau: "SABLE", camion: "DIX_ROUES", reductionChargePct: 100 })).toMatchObject({ ok: false });
  });

  it("résumé copiable : volumes, masse, voyages, aucun prix", () => {
    const t = texteVrac(ok(calculerVrac({ volume: { valeur: 40, unite: "m3" }, etat: "EN_PLACE", materiau: "DEBLAIS", camion: "DOUZE_ROUES" })));
    expect(t).toMatch(/Terre ordinaire/);
    expect(t).toMatch(/Foisonné \(transport\)/);
    expect(t).toMatch(/t métriques/);
    expect(t).toMatch(/Voyages : 5 × Camion 12 roues/); // 72,5 t / 17 = 4,3 → 5 ; 50 / 14 = 3,6 → 4
    expect(t).not.toMatch(/\$/);
  });
});
