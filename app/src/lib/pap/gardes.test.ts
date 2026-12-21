/** Plan 18 T2.7 — gardes du cognage (fonctions pures), heures de Québec. */
import { describe, expect, it } from "vitest";
import { alertesGarde, dansPlage, evaluerGarde, finPlageDuJour, momentQuebec, permisCouvre, REFUS_BLOQUANTS, type PermisGarde, type ReglementGarde } from "./gardes";
import { instantQuebec } from "@/lib/fuseau-quebec";

const quebec: ReglementGarde = { codeMunicipalite: "23027", ville: "Québec", etat: "CONFIRME", permisRequis: true, jours: [1, 2, 3, 4, 5, 6], heureDebut: "09:00", heureFin: "20:00" };
const jour = (s: string) => new Date(`${s}T00:00:00.000Z`); // colonne @db.Date
const permis: PermisGarde[] = [{ codeMunicipalite: "23027", debut: jour("2026-11-01"), fin: jour("2026-11-30") }];
// Mardi 24 novembre 2026 (heure de Québec, HNE = UTC−5).
const mardi = (h: number, m = 0) => instantQuebec(2026, 11, 24, h, m);

describe("gardes : ville, permis, jours, heures (heure de Québec)", () => {
  it("moment de Québec : le conteneur est en UTC, 19 h à Québec = minuit UTC", () => {
    const m = momentQuebec(mardi(19, 30));
    expect(m).toEqual({ jourSemaine: 2, minutes: 19 * 60 + 30, cle: "2026-11-24" });
    expect(mardi(19, 30).toISOString()).toBe("2026-11-25T00:30:00.000Z");
  });
  it("ville confirmée, permis valide, dans la plage → ok", () => {
    expect(evaluerGarde(quebec, permis, mardi(10))).toEqual({ ok: true });
  });
  it("ville inconnue ou « à vérifier » → bloquée", () => {
    expect(evaluerGarde(null, permis, mardi(10))).toMatchObject({ ok: false, code: "VILLE_INCONNUE" });
    expect(evaluerGarde({ ...quebec, etat: "A_VERIFIER" }, permis, mardi(10))).toMatchObject({ ok: false, code: "VILLE_A_VERIFIER" });
  });
  it("permis requis : manquant, expiré, pas encore commencé → bloqué ; non requis → ok sans permis", () => {
    expect(evaluerGarde(quebec, [], mardi(10))).toMatchObject({ ok: false, code: "PERMIS_MANQUANT" });
    expect(evaluerGarde(quebec, [{ ...permis[0], fin: jour("2026-11-23") }], mardi(10))).toMatchObject({ ok: false, code: "PERMIS_EXPIRE" });
    expect(evaluerGarde(quebec, [{ ...permis[0], debut: jour("2026-11-25") }], mardi(10))).toMatchObject({ ok: false, code: "PERMIS_EXPIRE" });
    expect(evaluerGarde(quebec, [{ ...permis[0], codeMunicipalite: "25213" }], mardi(10))).toMatchObject({ ok: false, code: "PERMIS_MANQUANT" });
    expect(evaluerGarde({ ...quebec, permisRequis: false }, [], mardi(10))).toEqual({ ok: true });
  });
  it("le permis vaut jusqu'à la fin de son dernier jour, heure de Québec (pas minuit UTC)", () => {
    const p = { ...permis[0], fin: jour("2026-11-24") };
    expect(permisCouvre(p, mardi(19, 59))).toBe(true); // 00:59 UTC le 25
    expect(permisCouvre(p, instantQuebec(2026, 11, 25, 9))).toBe(false);
  });
  it("jours et heures : dimanche interdit, avant 9 h et à partir de 20 h interdits", () => {
    expect(evaluerGarde(quebec, permis, instantQuebec(2026, 11, 22, 12))).toMatchObject({ ok: false, code: "JOUR_INTERDIT" });
    expect(evaluerGarde(quebec, permis, mardi(8, 59))).toMatchObject({ ok: false, code: "HORS_HEURES" });
    expect(evaluerGarde(quebec, permis, mardi(20, 0))).toMatchObject({ ok: false, code: "HORS_HEURES" });
    expect(evaluerGarde(quebec, permis, mardi(19, 59))).toEqual({ ok: true });
    expect(dansPlage(quebec, instantQuebec(2026, 11, 28, 10))).toEqual({ ok: true }); // samedi
  });
  it("les heures ne bloquent pas l'enregistrement (horsPlage) ; ville et permis, oui", () => {
    expect(REFUS_BLOQUANTS).toEqual(["VILLE_INCONNUE", "VILLE_A_VERIFIER", "PERMIS_MANQUANT", "PERMIS_EXPIRE"]);
  });
  it("heure d'été : 19 h 30 en juillet = 23 h 30 UTC", () => {
    expect(evaluerGarde(quebec, [{ codeMunicipalite: "23027", debut: null, fin: jour("2027-12-31") }], instantQuebec(2027, 7, 6, 19, 30))).toEqual({ ok: true });
  });
});

describe("alertes : 15 min avant la fin de la plage, 14 jours avant la fin du permis", () => {
  it("fin de plage", () => {
    expect(alertesGarde(quebec, [], mardi(19, 44))).toEqual([]);
    expect(alertesGarde(quebec, [], mardi(19, 45))).toEqual([{ type: "FIN_PLAGE", ville: "Québec", minutesRestantes: 15, fin: "20:00" }]);
    expect(alertesGarde(quebec, [], mardi(20, 5))).toEqual([]);
  });
  it("fin de permis", () => {
    const p = [{ codeMunicipalite: "23027", debut: null, fin: jour("2026-12-08") }];
    expect(alertesGarde(quebec, p, mardi(10))).toEqual([{ type: "FIN_PERMIS", ville: "Québec", joursRestants: 14, fin: "2026-12-08" }]);
    expect(alertesGarde(quebec, [{ ...p[0], fin: jour("2026-12-09") }], mardi(10))).toEqual([]);
    expect(alertesGarde(quebec, [{ ...p[0], fin: jour("2026-11-23") }], mardi(10))).toEqual([]);
  });
  it("fin de plage du jour (compte à rebours)", () => {
    expect(finPlageDuJour(quebec, mardi(10))?.toISOString()).toBe(mardi(20).toISOString());
    expect(finPlageDuJour(quebec, instantQuebec(2026, 11, 22, 10))).toBeNull();
  });
});
