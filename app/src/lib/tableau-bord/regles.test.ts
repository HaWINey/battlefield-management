import { describe, expect, it } from "vitest";
import { avisAFermer, debutEtape, lireSeuils, traine } from "./regles";

const M = new Date("2026-12-02T15:00:00Z");
const ilYa = (j: number) => new Date(M.getTime() - j * 86_400_000);

describe("fiches qui traînent", () => {
  it("nouveau : traîne après 1 jour", () => {
    expect(traine({ stage: "NOUVEAU", depuis: ilYa(0.5), rdvAt: null, rappelLe: null }, M)).toBeNull();
    expect(traine({ stage: "NOUVEAU", depuis: ilYa(2), rdvAt: null, rappelLe: null }, M)).toBe("2 j dans l'étape");
  });
  it("soumission envoyée : 14 jours", () => {
    expect(traine({ stage: "SOUMISSION", depuis: ilYa(13), rdvAt: null, rappelLe: null }, M)).toBeNull();
    expect(traine({ stage: "SOUMISSION", depuis: ilYa(15), rdvAt: null, rappelLe: null }, M)).not.toBeNull();
  });
  it("RDV booké : traîne quand la date est passée ou absente", () => {
    expect(traine({ stage: "RDV_BOOKE", depuis: ilYa(30), rdvAt: ilYa(-2), rappelLe: null }, M)).toBeNull();
    expect(traine({ stage: "RDV_BOOKE", depuis: ilYa(1), rdvAt: ilYa(3), rappelLe: null }, M)).toBe("RDV passé depuis 3 j");
    expect(traine({ stage: "RDV_BOOKE", depuis: ilYa(1), rdvAt: null, rappelLe: null }, M)).toBe("RDV sans date");
  });
  it("plus tard : selon la date de rappel", () => {
    expect(traine({ stage: "PLUS_TARD", depuis: ilYa(90), rdvAt: null, rappelLe: ilYa(-10) }, M)).toBeNull();
    expect(traine({ stage: "PLUS_TARD", depuis: ilYa(90), rdvAt: null, rappelLe: ilYa(2) }, M)).toBe("rappel dû depuis 2 j");
    expect(traine({ stage: "PAS_SUR", depuis: ilYa(1), rdvAt: null, rappelLe: null }, M)).toBe("aucune date de rappel");
  });
  it("début de l'étape : changement, sinon activité, sinon création", () => {
    expect(debutEtape(ilYa(1), ilYa(5), ilYa(10))).toEqual(ilYa(1));
    expect(debutEtape(null, ilYa(5), ilYa(10))).toEqual(ilYa(5));
    expect(debutEtape(null, null, ilYa(10))).toEqual(ilYa(10));
  });
  it("seuils réglés par-dessus ceux par défaut", () => {
    const s = lireSeuils('{"NOUVEAU":3,"FOO":2,"SOUMISSION":-1}');
    expect(s.NOUVEAU).toBe(3);
    expect(s.SOUMISSION).toBe(14);
    expect(lireSeuils("pas du json").NOUVEAU).toBe(1);
  });
});

describe("ménage des avis", () => {
  const base = { echeance: null, leadAvance: false };
  it("information : fermée après 3 jours", () => {
    expect(avisAFermer({ ...base, titre: "📅 RDV confirmé", createdAt: ilYa(2) }, M)).toBeNull();
    expect(avisAFermer({ ...base, titre: "📅 RDV confirmé", createdAt: ilYa(4) }, M)).not.toBeNull();
  });
  it("à traiter : fermée après 7 jours ou quand le lead avance", () => {
    expect(avisAFermer({ ...base, titre: "📲 Réponse de X à traiter", createdAt: ilYa(4) }, M)).toBeNull();
    expect(avisAFermer({ ...base, titre: "📲 Réponse de X à traiter", createdAt: ilYa(8) }, M)).toBe("plus de 7 jours");
    expect(avisAFermer({ ...base, leadAvance: true, titre: "📲 Réponse de X à traiter", createdAt: ilYa(0) }, M)).toBe("lead avancé");
  });
  it("jamais les rappels 📞 ni une échéance future", () => {
    expect(avisAFermer({ ...base, titre: "📞 Recontacter X (plus tard)", createdAt: ilYa(60) }, M)).toBeNull();
    expect(avisAFermer({ ...base, echeance: ilYa(-3), titre: "🤝 Reprise humaine", createdAt: ilYa(60) }, M)).toBeNull();
  });
});
