import { describe, expect, it } from "vitest";
import { instantQuebec } from "@/lib/fuseau-quebec";
import { finDeSerie, occurrences } from "./recurrence";
import { niveauVisibilite, peutModifier } from "./visibilite";

const q = (a: number, m: number, j: number, h = 0, mi = 0) => instantQuebec(a, m, j, h, mi);

describe("occurrences (plan 27)", () => {
  it("événement simple : lui-même s'il chevauche", () => {
    const s = { debut: q(2026, 12, 15, 9), fin: q(2026, 12, 15, 10), recFreq: null, recJours: [], recFin: null, exceptions: [] };
    expect(occurrences(s, q(2026, 12, 14), q(2026, 12, 21))).toHaveLength(1);
    expect(occurrences(s, q(2026, 12, 16), q(2026, 12, 21))).toHaveLength(0);
  });

  it("chaque semaine lundi et mercredi 8 h, même heure après le changement d'heure", () => {
    const s = { debut: q(2027, 3, 1, 8), fin: q(2027, 3, 1, 9), recFreq: "SEMAINE", recJours: [1, 3], recFin: null, exceptions: [] };
    const occ = occurrences(s, q(2027, 3, 8), q(2027, 3, 22));
    expect(occ.map((o) => o.debut.getTime())).toEqual([q(2027, 3, 8, 8), q(2027, 3, 10, 8), q(2027, 3, 15, 8), q(2027, 3, 17, 8)].map((d) => d.getTime()));
  });

  it("exceptions et fin de série respectées", () => {
    const s = { debut: q(2026, 12, 14, 13), fin: q(2026, 12, 14, 17), recFreq: "JOUR", recJours: [], recFin: finDeSerie("2026-12-17"), exceptions: [q(2026, 12, 15, 13)] };
    const occ = occurrences(s, q(2026, 12, 1), q(2027, 1, 1));
    expect(occ.map((o) => o.debut.getTime())).toEqual([q(2026, 12, 14, 13), q(2026, 12, 16, 13), q(2026, 12, 17, 13)].map((d) => d.getTime()));
  });

  it("chaque mois le même jour", () => {
    const s = { debut: q(2026, 12, 5, 10), fin: q(2026, 12, 5, 11), recFreq: "MOIS", recJours: [], recFin: null, exceptions: [] };
    expect(occurrences(s, q(2027, 1, 1), q(2027, 3, 1))).toHaveLength(2);
  });

  it("chaque mois le 31 : dernier jour des mois plus courts (L2A-24)", () => {
    const s = { debut: q(2027, 1, 31, 9), fin: q(2027, 1, 31, 10), recFreq: "MOIS", recJours: [], recFin: null, exceptions: [] };
    const occ = occurrences(s, q(2027, 2, 1), q(2027, 5, 1));
    expect(occ.map((o) => o.debut.getTime())).toEqual([q(2027, 2, 28, 9), q(2027, 3, 31, 9), q(2027, 4, 30, 9)].map((d) => d.getTime()));
    const bissextile = { ...s, debut: q(2028, 1, 31, 9), fin: q(2028, 1, 31, 10) };
    expect(occurrences(bissextile, q(2028, 2, 1), q(2028, 3, 1))[0].debut.getTime()).toBe(q(2028, 2, 29, 9).getTime());
  });

  it("journée entière le jour du changement d'heure : de minuit à minuit (L2A-24)", () => {
    const s = { debut: q(2027, 3, 13), fin: q(2027, 3, 14), recFreq: "JOUR", recJours: [], recFin: null, exceptions: [], journeeEntiere: true };
    const occ = occurrences(s, q(2027, 3, 14), q(2027, 3, 16));
    expect(occ.map((o) => [o.debut.getTime(), o.fin.getTime()])).toEqual([
      [q(2027, 3, 14).getTime(), q(2027, 3, 15).getTime()],
      [q(2027, 3, 15).getTime(), q(2027, 3, 16).getTime()],
    ]);
  });

  it("occurrence commencée avant la période mais qui la chevauche", () => {
    const s = { debut: q(2026, 12, 1, 0), fin: q(2026, 12, 3, 0), recFreq: "SEMAINE", recJours: [], recFin: null, exceptions: [] };
    expect(occurrences(s, q(2026, 12, 9, 12), q(2026, 12, 9, 13))).toHaveLength(1);
  });
});

describe("visibilité (plan 27)", () => {
  const ev = { visibilite: "PRIVE", createurId: "a", participantIds: ["b"] };
  it("privé : participants et créateur voient tout, les autres « Occupé »", () => {
    expect(niveauVisibilite(ev, { id: "b", role: "FIELD" })).toBe("details");
    expect(niveauVisibilite(ev, { id: "c", role: "SUPERADMIN" })).toBe("occupe");
  });
  it("bureau seulement : invisible aux comptes terrain", () => {
    const b = { ...ev, visibilite: "BUREAU" };
    expect(niveauVisibilite(b, { id: "c", role: "FIELD" })).toBe("rien");
    expect(niveauVisibilite(b, { id: "c", role: "OFFICE" })).toBe("details");
  });
  it("modifier : gestionnaire, créateur ou participant", () => {
    expect(peutModifier(ev, { id: "c", role: "FIELD" })).toBe(false);
    expect(peutModifier(ev, { id: "c", role: "OFFICE" })).toBe(true);
    expect(peutModifier(ev, { id: "b", role: "FIELD" })).toBe(true);
  });
});
