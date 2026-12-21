import { describe, expect, it } from "vitest";
import { appliquerFiltres, filtrerLignes, lireEtatUrl, versCsv, type LigneTableau } from "@/components/ui/tableau-donnees-logique";
import {
  COLONNES_PARTENAIRES, admissibleSuivi, admissiblesAffiches, cleStatutPartenaire, filtrerType, filtresStatutPartenaire,
  relanceDuePartenaire, texteSuivi, valeursPartenaire,
} from "./referrers-colonnes";
import type { LigneReferrer, SuiviInfo } from "./referrers-table";

const LIBELLES = { NOUVEAU: "Nouveau", CONTACTE: "Contacté", INTERESSE: "Intéressé", ACTIF: "Actif", INACTIF: "Pas intéressé" };

function p(x: Partial<LigneReferrer> & { id: string; nom: string }): LigneReferrer {
  return {
    agence: null, type: "courtier", phone: null, email: null, ville: null, statut: "NOUVEAU", commission: null, nbReferences: 0, notes: null,
    rappelContactAt: null, emailOptOut: false, interesseAt: null, interesseMessage: null, website: null, webVerifieAt: null, derniereReponseAt: null,
    ...x,
  } as LigneReferrer;
}

const ROWS = [
  p({ id: "1", nom: "Hélène Côté", agence: "RE/MAX Québec", ville: "Lévis", email: "h@ex.ca", notes: "Préfère les textos" }),
  p({ id: "2", nom: "Marc Roy", type: "designer", phone: "418 555-0000", statut: "CONTACTE", rappelContactAt: new Date("2026-01-01T12:00:00Z") }),
  p({ id: "3", nom: "Julie Gagnon", email: "j@ex.ca", statut: "ACTIF", nbReferences: 3 }),
  p({ id: "4", nom: "Paul Tremblay", email: "p@ex.ca", emailOptOut: true }),
];
const SUIVIS: Record<string, SuiviInfo> = {};
const lignes: LigneTableau[] = ROWS.map((r) => ({ id: r.id, filtres: [cleStatutPartenaire(r.statut)], cellules: valeursPartenaire(r, LIBELLES, texteSuivi(r, SUIVIS[r.id])) }));
const ids = (l: { id: string }[]) => l.map((x) => x.id);

describe("L11-07 : partenaires sur le tableau commun", () => {
  it("mêmes colonnes qu'avant ; Actions ni triable ni exportée", () => {
    expect(COLONNES_PARTENAIRES.map((c) => c.titre)).toEqual(["Nom", "Agence / type", "Contact", "Statut", "Référés", "Relance", "Suivi auto", "Actions"]);
    const a = COLONNES_PARTENAIRES.find((c) => c.cle === "actions")!;
    expect([a.triable, a.csv]).toEqual([false, false]);
    expect(versCsv(COLONNES_PARTENAIRES, lignes).split("\r\n")[0]).not.toContain("Actions");
  });
  it("recherche : nom, agence, type, ville, courriel, notes (sans accents)", () => {
    const q = (s: string) => ids(filtrerLignes(lignes, COLONNES_PARTENAIRES, s));
    expect(q("helene")).toEqual(["1"]);
    expect(q("re/max")).toEqual(["1"]);
    expect(q("designer")).toEqual(["2"]);
    expect(q("levis")).toEqual(["1"]);
    expect(q("j@ex.ca")).toEqual(["3"]);
    expect(q("prefere textos")).toEqual(["1"]);
  });
  it("statut en pastilles (« ou ») et dans l'adresse ; type par menu", () => {
    const f = filtresStatutPartenaire(LIBELLES);
    expect(f.map((x) => x.cle)).toEqual(["nouveau", "contacte", "interesse", "actif", "inactif"]);
    expect(ids(appliquerFiltres(lignes, f, ["nouveau", "actif"]))).toEqual(["1", "3", "4"]);
    expect(lireEtatUrl("?partenaire=x&f=contacte&q=roy", COLONNES_PARTENAIRES, f)).toEqual({ tri: null, q: "roy", filtres: ["contacte"] });
    expect(ids(filtrerType(ROWS, "designer", ["courtier", "designer"]))).toEqual(["2"]);
    expect(filtrerType(ROWS, "disparu", ["courtier", "designer"])).toHaveLength(4);
  });
  it("suivi en lot : seulement les admissibles parmi les lignes affichées", () => {
    expect(ROWS.map((r) => admissibleSuivi(r, SUIVIS))).toEqual([true, true, false, false]);
    expect(admissibleSuivi(ROWS[0], { "1": { etape: 1, total: 4, prochainAt: "2026-12-22T14:00:00Z" } })).toBe(false);
    expect(ids(admissiblesAffiches(ROWS, null, SUIVIS))).toEqual(["1", "2"]);
    expect(ids(admissiblesAffiches(ROWS, ["2", "3"], SUIVIS))).toEqual(["2"]);
    expect(admissiblesAffiches(ROWS, [], SUIVIS)).toEqual([]);
  });
  it("relance due et texte du suivi", () => {
    const now = new Date("2026-12-19T12:00:00Z").getTime();
    expect(relanceDuePartenaire(ROWS[1], now)).toBe(true);
    expect(relanceDuePartenaire(ROWS[0], now)).toBe(false);
    expect(texteSuivi(ROWS[3], undefined)).toBe("Contacté · STOP (désabonné)");
    expect(texteSuivi(ROWS[0], { etape: 2, total: 4, prochainAt: "2026-12-22T14:00:00Z" })).toBe("Courriel 2/4 · 2026-12-22");
    expect(texteSuivi(p({ id: "x", nom: "x", statut: "INACTIF" }), undefined)).toBe("Contacté · pas intéressé");
    expect(texteSuivi(ROWS[0], undefined)).toBeNull();
  });
});
