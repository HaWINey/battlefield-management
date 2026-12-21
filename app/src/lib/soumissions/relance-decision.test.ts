import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/organisation/db", () => ({ prismaOrg: vi.fn() }));
vi.mock("@/lib/soumissions/a-signer", () => ({ DEBUT_COMPTE_VUES: new Date("2026-11-23T00:00:00Z") }));

import { decisionSuiviSoumission } from "./relance-decision";

const MAINTENANT = new Date("2026-12-05T15:00:00Z");
const ENVOYEE = new Date("2026-12-03T15:00:00Z");
const jour = (n: number) => new Date(MAINTENANT.getTime() - n * 86_400_000);

describe("decisionSuiviSoumission", () => {
  it("un canal par étape : J+2 courriel, J+5 texto, J+10 courriel", () => {
    const v = { envoyeeLe: ENVOYEE, vues: 1, derniereVue: jour(1) };
    expect(decisionSuiviSoumission("2j", undefined, v, MAINTENANT)).toEqual({ action: "envoyer", canal: "courriel", variante: "2j" });
    expect(decisionSuiviSoumission("5j", undefined, v, MAINTENANT)).toEqual({ action: "envoyer", canal: "texto", variante: "5j" });
    expect(decisionSuiviSoumission("10j", undefined, v, MAINTENANT)).toEqual({ action: "envoyer", canal: "courriel", variante: "10j" });
  });
  it("le canal prévu du job l'emporte", () => {
    expect(decisionSuiviSoumission("2j", "texto", { envoyeeLe: ENVOYEE, vues: 1, derniereVue: jour(1) }, MAINTENANT)).toMatchObject({ canal: "texto" });
  });
  it("jamais ouverte à J+2 → texto « l'avez-vous reçue ? »", () => {
    expect(decisionSuiviSoumission("2j", "courriel", { envoyeeLe: ENVOYEE, vues: 0, derniereVue: null }, MAINTENANT)).toEqual({ action: "envoyer", canal: "texto", variante: "2j-recue" });
  });
  it("envoyée avant le compte des ouvertures : « jamais ouverte » ne veut rien dire", () => {
    expect(decisionSuiviSoumission("2j", undefined, { envoyeeLe: new Date("2026-11-10"), vues: 0, derniereVue: null }, MAINTENANT)).toMatchObject({ variante: "2j" });
  });
  it("ouverte 2 fois cette semaine → un appel à la place à J+2 et J+5, mais le dernier suivi part", () => {
    const v = { envoyeeLe: ENVOYEE, vues: 3, derniereVue: jour(2) };
    expect(decisionSuiviSoumission("2j", undefined, v, MAINTENANT)).toEqual({ action: "appeler", vues: 3 });
    expect(decisionSuiviSoumission("5j", undefined, v, MAINTENANT)).toEqual({ action: "appeler", vues: 3 });
    expect(decisionSuiviSoumission("10j", undefined, v, MAINTENANT)).toMatchObject({ action: "envoyer" });
  });
  it("ouvertures de plus de 7 jours : plus « chaude »", () => {
    expect(decisionSuiviSoumission("5j", undefined, { envoyeeLe: ENVOYEE, vues: 4, derniereVue: jour(9) }, MAINTENANT)).toMatchObject({ action: "envoyer", canal: "texto" });
  });
});
