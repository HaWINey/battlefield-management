/** Plan 18 T2.2, T2.8, T2.10, T4.2 — règles pures du cognage (état de la porte, horloge, plages, position). */
import { describe, expect, it } from "vitest";
import { corrigerHorloge, nouvelEtatPorte, plageDe, porteBloquee, prochaineAutrePlage, validerEntree, type EtatPorte } from "./cognage";
import { controlerPosition, distanceM, pointDansPolygone, polygoneValide } from "./position";
import { grosBoutons, STATUTS_DEPART } from "./statuts";
import { instantQuebec } from "@/lib/fuseau-quebec";

const vide: EtatPorte = { statutId: null, tentatives: 0, derniereVisite: null, prochaineVisite: null, bloqueeJusqua: null, bloqueeSansFin: false, dernierVendeurId: null, accrocheLaisse: false };
const st = (code: string) => {
  const s = STATUTS_DEPART.find((x) => x.code === code)!;
  return { id: `s-${code}`, type: s.type, blocageJours: s.blocageJours };
};
const JOUR = 86_400_000;
const mardi10 = instantQuebec(2026, 11, 24, 10);

describe("statuts de départ (plan §5)", () => {
  it("11 statuts, codes uniques, 3 gros boutons : Pas là, Pas intéressé, Revenir ; un pictogramme pour chacun", () => {
    expect(STATUTS_DEPART).toHaveLength(11);
    expect(new Set(STATUTS_DEPART.map((s) => s.code)).size).toBe(11);
    expect(grosBoutons([...STATUTS_DEPART]).map((s) => s.libelle)).toEqual(["Pas là", "Pas intéressé", "Revenir"]);
    for (const s of STATUTS_DEPART) {
      expect(s.icone, s.code).toBeTruthy();
      expect(s.couleur, s.code).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(STATUTS_DEPART.filter((s) => s.automatique).map((s) => s.code)).toEqual(["VENDU", "DEJA_CLIENT"]);
    expect(STATUTS_DEPART.some((s) => /autre/i.test(s.libelle))).toBe(false);
  });
});

describe("état de la porte après un cognage", () => {
  it("Pas là : tentatives +1, revisite à une autre plage ; au 3e, plus proposée 60 jours", () => {
    const e1 = nouvelEtatPorte(vide, st("PAS_LA"), { faitLe: mardi10, vendeurId: "v1" })!;
    expect(e1.tentatives).toBe(1);
    expect(e1.prochaineVisite?.toISOString()).toBe(instantQuebec(2026, 11, 24, 17).toISOString());
    const e2 = nouvelEtatPorte(e1, st("PAS_LA"), { faitLe: instantQuebec(2026, 11, 24, 18), vendeurId: "v1" })!;
    expect(e2.tentatives).toBe(2);
    expect(e2.prochaineVisite?.toISOString()).toBe(instantQuebec(2026, 11, 28, 10).toISOString()); // samedi
    const t3 = instantQuebec(2026, 11, 28, 11);
    const e3 = nouvelEtatPorte(e2, st("PAS_LA_ACCROCHE"), { faitLe: t3, vendeurId: "v2" })!;
    expect(e3.tentatives).toBe(3);
    expect(e3.accrocheLaisse).toBe(true);
    expect(e3.prochaineVisite).toBeNull();
    expect(e3.bloqueeJusqua?.getTime()).toBe(t3.getTime() + 60 * JOUR);
    expect(e3.dernierVendeurId).toBe("v2");
  });
  it("Pas intéressé et Affiche : bloquée 12 mois ; Ne pas cogner : sans fin", () => {
    const r = nouvelEtatPorte(vide, st("PAS_INTERESSE"), { faitLe: mardi10, vendeurId: "v1" })!;
    expect(r.bloqueeJusqua?.getTime()).toBe(mardi10.getTime() + 365 * JOUR);
    expect(porteBloquee(r, new Date(mardi10.getTime() + 364 * JOUR))).toBe(true);
    expect(porteBloquee(r, new Date(mardi10.getTime() + 366 * JOUR))).toBe(false);
    const n = nouvelEtatPorte(vide, st("NE_PAS_COGNER"), { faitLe: mardi10, vendeurId: "v1" })!;
    expect(n.bloqueeSansFin).toBe(true);
    expect(porteBloquee(n, new Date(mardi10.getTime() + 3650 * JOUR))).toBe(true);
    expect(nouvelEtatPorte(vide, st("AFFICHE"), { faitLe: mardi10, vendeurId: "v1" })!.bloqueeJusqua).not.toBeNull();
  });
  it("Revenir : la date donnée devient la prochaine visite", () => {
    const le = instantQuebec(2026, 12, 2, 18);
    expect(nouvelEtatPorte({ ...vide, tentatives: 2 }, st("REVENIR"), { faitLe: mardi10, vendeurId: "v1", revenirLe: le })).toMatchObject({ prochaineVisite: le, tentatives: 0 });
  });
  it("RDV pris : plus de revisite", () => {
    expect(nouvelEtatPorte({ ...vide, prochaineVisite: mardi10 }, st("RDV_PRIS"), { faitLe: mardi10, vendeurId: "v1" })!.prochaineVisite).toBeNull();
  });
  it("conflit (T4.2) : un cognage plus ancien que la dernière visite ne change pas l'état", () => {
    const avant = { ...vide, statutId: "s-RDV_PRIS", derniereVisite: mardi10 };
    expect(nouvelEtatPorte(avant, st("PAS_LA"), { faitLe: new Date(mardi10.getTime() - 60_000), vendeurId: "v2" })).toBeNull();
  });
  it("l'état ne contient que des champs d'état (jamais id ni organisation)", () => {
    const e = nouvelEtatPorte({ ...vide, id: "p1", organizationId: "org" } as EtatPorte, st("PAS_LA"), { faitLe: mardi10, vendeurId: "v" })!;
    expect(Object.keys(e).sort()).toEqual(["accrocheLaisse", "bloqueeJusqua", "bloqueeSansFin", "dernierVendeurId", "derniereVisite", "prochaineVisite", "statutId", "tentatives"]);
  });
});

describe("plages et revisites (heure de Québec)", () => {
  it("jour / soir / fin de semaine", () => {
    expect(plageDe(mardi10)).toBe("jour");
    expect(plageDe(instantQuebec(2026, 11, 24, 17))).toBe("soir");
    expect(plageDe(instantQuebec(2026, 11, 29, 14))).toBe("finSemaine");
  });
  it("jour tard (≥ 15 h) → le soir du lendemain ; vendredi soir → samedi ; samedi → lundi soir", () => {
    expect(prochaineAutrePlage(instantQuebec(2026, 11, 24, 16)).toISOString()).toBe(instantQuebec(2026, 11, 25, 17).toISOString());
    expect(prochaineAutrePlage(instantQuebec(2026, 11, 27, 16)).toISOString()).toBe(instantQuebec(2026, 11, 30, 17).toISOString());
    expect(prochaineAutrePlage(instantQuebec(2026, 11, 27, 18)).toISOString()).toBe(instantQuebec(2026, 11, 28, 10).toISOString());
    expect(prochaineAutrePlage(instantQuebec(2026, 11, 28, 11)).toISOString()).toBe(instantQuebec(2026, 11, 30, 17).toISOString());
  });
});

describe("horloge du téléphone et validation", () => {
  const recu = new Date("2026-11-24T15:00:00.000Z");
  it("écart du téléphone corrigé ; jamais dans le futur", () => {
    // Téléphone en retard de 5 min : envoyé à 14:55 (son heure) = 15:00 serveur.
    expect(corrigerHorloge(new Date("2026-11-24T14:40:00.000Z"), new Date("2026-11-24T14:55:00.000Z"), recu).toISOString()).toBe("2026-11-24T14:45:00.000Z");
    expect(corrigerHorloge(new Date("2026-11-24T16:00:00.000Z"), null, recu).toISOString()).toBe(recu.toISOString());
  });
  it("entrées invalides refusées", () => {
    const ok = { idClient: "3f2b1c4d-0000-4000-8000-000000000001", statutCode: "PAS_LA", porteId: "p1", faitLe: "2026-11-24T14:00:00.000Z" };
    expect(validerEntree(ok, recu)).toBeNull();
    expect(validerEntree({ ...ok, idClient: "x" }, recu)).toMatch(/idClient/);
    expect(validerEntree({ ...ok, porteId: undefined }, recu)).toMatch(/Porte/);
    expect(validerEntree({ ...ok, faitLe: "2026-10-01T00:00:00.000Z" }, recu)).toMatch(/14 jours/);
    expect(validerEntree({ ...ok, note: "x".repeat(141) }, recu)).toMatch(/140/);
  });
});

describe("position (T2.8)", () => {
  const porte = { lat: 46.8566, lng: -71.2486 };
  it("distance et « à distance » : > 75 m ou précision > 100 m, ou aucune position", () => {
    expect(distanceM(porte, { lat: 46.8576, lng: -71.2486 })).toBeCloseTo(111.2, 0);
    expect(controlerPosition(porte, { lat: 46.8569, lng: -71.2486, precisionM: 10 })).toEqual({ distanceM: 33.4, aDistance: false });
    expect(controlerPosition(porte, { lat: 46.8576, lng: -71.2486, precisionM: 10 }).aDistance).toBe(true);
    expect(controlerPosition(porte, { lat: 46.8566, lng: -71.2486, precisionM: 150 }).aDistance).toBe(true);
    expect(controlerPosition(porte, {})).toEqual({ distanceM: null, aDistance: true });
  });
  it("polygones : validité et point dedans", () => {
    const carre = { type: "Polygon" as const, coordinates: [[[-71.3, 46.8], [-71.2, 46.8], [-71.2, 46.9], [-71.3, 46.9], [-71.3, 46.8]]] };
    expect(polygoneValide(carre)).toBe(true);
    expect(polygoneValide({ type: "Polygon", coordinates: [[[-71.3, 46.8], [-71.2, 46.8], [-71.3, 46.8]]] })).toBe(false);
    expect(pointDansPolygone(-71.25, 46.85, carre)).toBe(true);
    expect(pointDansPolygone(-71.35, 46.85, carre)).toBe(false);
  });
});
