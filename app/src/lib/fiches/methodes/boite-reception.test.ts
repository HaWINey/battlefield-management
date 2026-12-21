import { describe, expect, it } from "vitest";
import {
  ajouter, annuler, BOITE_VIDE, cleStockageBoite, depuisFrappe, deserialiser, ecarter, nettoyerMesure, placer, serialiser, suggestions, trier, viderFile, type MesureRecue,
} from "./boite-reception";

const m = (id: string, mm: number, s = 0, plus: Partial<MesureRecue> = {}): MesureRecue => ({ id, mm, source: "RUBAN", recueLe: new Date(Date.UTC(2026, 11, 14, 15, 0, s)).toISOString(), ...plus });

describe("boîte de réception : ajouter", () => {
  it("ajoute, refuse les doublons et les mesures mal formées", () => {
    const r = ajouter(BOITE_VIDE, [m("a", 1000), m("b", 2000, 10), m("a", 1000), { id: "x", mm: -3, source: "RUBAN", recueLe: "2026-12-14" }, "n'importe quoi"]);
    expect(r.ajoutees).toBe(2);
    expect(r.doublons).toBe(1);
    expect(r.refusees).toBe(2);
    expect(r.boite.file.map((x) => x.id)).toEqual(["a", "b"]);
    // Mémoire de l'outil relue deux fois (autres identifiants, mêmes prises) : pas de doublon.
    const memoire = [m("g1-A", 1500, 20, { source: "MEMOIRE", groupe: "1", lettre: "A" }), m("g1-B", 1600, 21, { source: "MEMOIRE", groupe: "1", lettre: "B" })];
    const r2 = ajouter(r.boite, memoire);
    const r3 = ajouter(r2.boite, memoire.map((x) => ({ ...x, id: `${x.id}-bis` })));
    expect(r2.ajoutees).toBe(2);
    expect(r3.ajoutees).toBe(0);
    expect(r3.doublons).toBe(2);
  });
  it("une mesure déjà placée n'est pas reprise une deuxième fois", () => {
    const b = ajouter(BOITE_VIDE, [m("a", 1000)]).boite;
    const p = placer(b, "a", "m1", null)!;
    expect(ajouter(p.boite, [m("a", 1000)]).ajoutees).toBe(0);
  });
  it("nettoyage : textes coupés, valeurs vides retirées", () => {
    expect(nettoyerMesure({ ...m("a", 1000), groupe: "  ", lettre: "B", texteBrut: "x".repeat(200) })).toMatchObject({ groupe: null, lettre: "B", texteBrut: "x".repeat(80) });
    expect(nettoyerMesure({ ...m("a", 10.5) })).toBeNull();
    expect(nettoyerMesure({ ...m("a", 1000), source: "PHOTO" })).toBeNull();
  });
});

describe("boîte de réception : placer, écarter, annuler", () => {
  const b0 = ajouter(BOITE_VIDE, [m("a", 1000), m("b", 2000, 1), m("c", 3000, 2)]).boite;
  it("placer retire la mesure et rend l'action à appliquer", () => {
    const p = placer(b0, "b", "m2", 1950)!;
    expect(p.action).toMatchObject({ cible: "m2", mm: 2000 });
    expect(p.boite.file.map((x) => x.id)).toEqual(["a", "c"]);
    expect(placer(p.boite, "b", "m2", null)).toBeNull();
    expect(placer(b0, "a", "", null)).toBeNull();
  });
  it("annuler un placement : la mesure revient à son rang, l'ancienne valeur de la cible est rendue", () => {
    const p = placer(b0, "b", "m2", 1950)!;
    const a = annuler(p.boite)!;
    expect(a.defaire).toMatchObject({ genre: "placee", cible: "m2", avantMm: 1950 });
    expect(a.boite.file.map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
  it("écarter puis annuler ; vider ; annuler un ajout ; rien à annuler", () => {
    const e = ecarter(b0, "a")!;
    expect(e.file).toHaveLength(2);
    expect(ecarter(e, "a")).toBeNull();
    expect(annuler(e)!.boite.file.map((x) => x.id)).toEqual(["a", "b", "c"]);
    const v = viderFile(b0);
    expect(v.file).toHaveLength(0);
    expect(annuler(v)!.boite.file).toHaveLength(1);
    const ajout = annuler(b0)!;
    expect(ajout.defaire).toEqual({ genre: "ajout", retirees: 3 });
    expect(ajout.boite.file).toHaveLength(0);
    expect(annuler(BOITE_VIDE)).toBeNull();
  });
});

describe("boîte de réception : tri et suggestions", () => {
  it("tri récent, ancien, par groupe et lettre", () => {
    const file = [m("1", 1, 5, { groupe: "2", lettre: "A" }), m("2", 2, 1, { groupe: "10", lettre: "A" }), m("3", 3, 9, { groupe: "2", lettre: "B" }), m("4", 4, 3)];
    expect(trier(file, "recent").map((x) => x.id)).toEqual(["3", "1", "4", "2"]);
    expect(trier(file, "ancien").map((x) => x.id)).toEqual(["2", "4", "1", "3"]);
    expect(trier(file, "groupe").map((x) => x.id)).toEqual(["1", "3", "2", "4"]);
    expect(file.map((x) => x.id)).toEqual(["1", "2", "3", "4"]);
  });
  it("suggère la cible estimée la plus proche, puis la prochaine non mesurée", () => {
    const cibles = [
      { cle: "m1", mesuree: true, estimeMm: 3000 },
      { cle: "m2", mesuree: false, estimeMm: 2400 },
      { cle: "m3", mesuree: false, estimeMm: 3050 },
      { cle: "m4", mesuree: false, estimeMm: null },
      { cle: "plafond", mesuree: false },
    ];
    expect(suggestions({ mm: 3010 }, cibles, null)).toEqual([{ cle: "m3", raison: "proche", ecartMm: -40 }, { cle: "m2", raison: "prochaine" }]);
    expect(suggestions({ mm: 9000 }, cibles, "m3")).toEqual([{ cle: "m4", raison: "prochaine" }]);
    expect(suggestions({ mm: 2400 }, cibles, "m1")).toEqual([{ cle: "m2", raison: "proche", ecartMm: 0 }]);
    expect(suggestions({ mm: 1000 }, cibles.map((c) => ({ ...c, mesuree: true })), null)).toEqual([]);
  });
});

describe("boîte de réception : appareil et stockage", () => {
  it("frappe du ruban → mesure ; illisible → null", () => {
    const t = new Date(Date.UTC(2026, 11, 14, 15, 0, 0));
    expect(depuisFrappe({ brut: "120 1/2", appareil: true }, "po", "id1", t)).toEqual({ id: "id1", mm: 3061, source: "RUBAN", recueLe: t.toISOString(), texteBrut: "120 1/2" });
    expect(depuisFrappe({ brut: "3.5", appareil: false }, "m", "id2", t)?.source).toBe("DOIGT");
    expect(depuisFrappe({ brut: "abc", appareil: true }, "po", "id3", t)).toBeNull();
  });
  it("sérialise et relit, tolère le texte abîmé", () => {
    const b = placer(ajouter(BOITE_VIDE, [m("a", 1000), m("b", 2000, 1)]).boite, "a", "m1", null)!.boite;
    const relue = deserialiser(serialiser(b));
    expect(relue).toEqual(b);
    expect(annuler(relue)!.defaire).toMatchObject({ genre: "placee", cible: "m1", avantMm: null });
    expect(deserialiser("{pas du json")).toEqual(BOITE_VIDE);
    expect(deserialiser(null)).toEqual(BOITE_VIDE);
    expect(deserialiser(JSON.stringify({ version: 2, file: [] }))).toEqual(BOITE_VIDE);
    expect(deserialiser(JSON.stringify({ version: 1, file: [m("a", 1), { id: 3 }], historique: [{ genre: "inconnu" }] })).file).toHaveLength(1);
    expect(cleStockageBoite("f1")).toBe("croquis:boite:v1:f1");
  });
});
