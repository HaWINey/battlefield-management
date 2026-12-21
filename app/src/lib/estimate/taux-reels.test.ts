import { describe, it, expect } from "vitest";
import { calculerTauxReels, heuresAvecTauxReel, motifTauxReel, PREFIXE_MOTIF_REEL, tauxReelDe, tonTauxReel, type ObservationReelle } from "./taux-reels";

const MAINTENANT = "2026-12-18T12:00:00.000Z";
const obs = (taux: number, projet: string, date = "2026-10-01T15:00:00.000Z", heures = 10, code = "EXC_MINI"): ObservationReelle =>
  ({ workTaskCode: code, projectId: projet, tauxNormalise: taux, heuresPersonne: heures, date });

describe("Taux réels des chantiers (L9-01)", () => {
  it("2 observations → pas de taux, peu de données", () => {
    const r = tauxReelDe("EXC_MINI", [obs(30, "p1"), obs(28, "p2")], MAINTENANT);
    expect(r).toEqual({ code: "EXC_MINI", tauxReel: null, observations: 2, projets: 2, derniere: "2026-10-01", peuDeDonnees: true });
  });

  it("5 observations sur 5 chantiers → taux pondéré par les heures, même chiffre que la calibration", () => {
    const liste = [obs(30, "p1", "2026-09-01T12:00:00.000Z", 10), obs(26, "p2", "2026-11-20T12:00:00.000Z", 20), obs(28, "p3"), obs(29, "p4"), obs(27, "p5")];
    const r = tauxReelDe("EXC_MINI", liste, MAINTENANT);
    expect(r.tauxReel).toBeCloseTo((30 * 10 + 26 * 20 + 28 * 10 + 29 * 10 + 27 * 10) / 60, 2);
    expect(r.observations).toBe(5);
    expect(r.projets).toBe(5);
    expect(r.derniere).toBe("2026-11-20");
    expect(r.peuDeDonnees).toBe(false);
  });

  it("3 observations sur 2 chantiers seulement → taux donné mais « peu de données »", () => {
    const r = tauxReelDe("EXC_MINI", [obs(30, "p1"), obs(28, "p1"), obs(29, "p2")], MAINTENANT);
    expect(r.tauxReel).not.toBeNull();
    expect(r.projets).toBe(2);
    expect(r.peuDeDonnees).toBe(true);
  });

  it("observations de plus de 12 mois, sans heures ou d'une autre tâche : ignorées", () => {
    const r = tauxReelDe("EXC_MINI", [obs(30, "p1", "2025-06-01T12:00:00.000Z"), obs(28, "p2", undefined, 0), obs(20, "p3", undefined, 10, "PAVE")], MAINTENANT);
    expect(r.observations).toBe(0);
    expect(r.derniere).toBeNull();
  });

  it("calculerTauxReels groupe par code", () => {
    const t = calculerTauxReels([obs(30, "p1"), obs(12, "p2", undefined, 10, "PAVE")], MAINTENANT);
    expect(Object.keys(t).sort()).toEqual(["EXC_MINI", "PAVE"]);
    expect(t.PAVE.observations).toBe(1);
  });

  it("ton de la pastille : gris sans données, vert si le réel va au moins aussi vite, orange sinon", () => {
    expect(tonTauxReel({ tauxReel: null, peuDeDonnees: true }, 35)).toBe("gris");
    expect(tonTauxReel({ tauxReel: 40, peuDeDonnees: true }, 35)).toBe("gris");
    expect(tonTauxReel({ tauxReel: 35, peuDeDonnees: false }, 35)).toBe("vert");
    expect(tonTauxReel({ tauxReel: 28, peuDeDonnees: false }, 35)).toBe("orange");
  });

  it("heures avec le taux réel : heures × taux utilisé ÷ taux réel", () => {
    expect(heuresAvecTauxReel(10, 35, 28)).toBe(12.5);
    expect(heuresAvecTauxReel(10, 35, 0)).toBeNull();
    expect(heuresAvecTauxReel(10, 0, 28)).toBeNull();
  });

  it("motif reconnaissable", () => {
    expect(motifTauxReel(28, "vg³", 6)).toBe(`${PREFIXE_MOTIF_REEL} : 28 vg³/h (6 chantiers)`);
    expect(motifTauxReel(28.5, "pi²", 1).startsWith(PREFIXE_MOTIF_REEL)).toBe(true);
  });
});
