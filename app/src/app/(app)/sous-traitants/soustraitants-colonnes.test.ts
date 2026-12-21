import { describe, expect, it } from "vitest";
import { appliquerFiltres, filtrerLignes, lireEtatUrl, type LigneTableau } from "@/components/ui/tableau-donnees-logique";
import {
  COLONNES_SOUS_TRAITANTS, cleStatutSousTraitant, filtrerSpecialite, filtresStatutSousTraitant, relanceDue, specialitesPresentes,
  valeursSousTraitant,
} from "./soustraitants-colonnes";
import type { LigneSousTraitant } from "./soustraitants-table";

const LIBELLES = { NOUVEAU: "Nouveau", RENCONTRE: "Rencontré", ACTIF: "Actif", INACTIF: "Inactif" };

function st(p: Partial<LigneSousTraitant> & { id: string; nom: string }): LigneSousTraitant {
  return {
    contactNom: null, specialite: "Peintre", phone: null, email: null, website: null, facebook: null, instagram: null, linkedin: null,
    ville: null, statut: "NOUVEAU", tarifs: null, notes: null, gamme: null, dernierContactAt: null, rappelContactAt: null,
    demandePrixAt: null, derniereReponseAt: null, formulairePrixAt: null, referencement: null, prixCompte: { aValider: 0, valides: 0 },
    ...p,
  } as LigneSousTraitant;
}

const ROWS = [
  st({ id: "1", nom: "Céramique Côté", specialite: "Céramique / carrelage", contactNom: "Éric", ville: "Lévis", statut: "ACTIF", tarifs: "8 $/pi²" }),
  st({ id: "2", nom: "Peinture Roy", notes: "Disponible l'été seulement", statut: "RENCONTRE", rappelContactAt: new Date("2026-01-01T12:00:00Z") }),
  st({ id: "3", nom: "Plomberie Gagnon", specialite: "Plombier", dernierContactAt: new Date("2026-11-02T15:00:00Z") }),
];
const lignes: LigneTableau[] = ROWS.map((r) => ({ id: r.id, filtres: [cleStatutSousTraitant(r.statut)], cellules: valeursSousTraitant(r, LIBELLES) }));

describe("L11-06 : sous-traitants sur le tableau commun", () => {
  it("mêmes colonnes qu'avant ; Tarifs et Dernier contact repliés sur téléphone ; Actions ni triable ni exportée", () => {
    expect(COLONNES_SOUS_TRAITANTS.map((c) => c.titre)).toEqual(["Nom", "Spécialité", "Contact", "Statut", "Tarifs", "Dernier contact", "Relance", "Actions"]);
    expect(COLONNES_SOUS_TRAITANTS.filter((c) => c.secondaire).map((c) => c.cle)).toEqual(["tarifs", "dernierContact"]);
    const actions = COLONNES_SOUS_TRAITANTS.find((c) => c.cle === "actions")!;
    expect([actions.triable, actions.csv]).toEqual([false, false]);
  });
  it("recherche : nom, personne-ressource, spécialité, ville, tarifs et notes (comme avant), sans accents", () => {
    const ids = (q: string) => filtrerLignes(lignes, COLONNES_SOUS_TRAITANTS, q).map((l) => l.id);
    expect(ids("cote")).toEqual(["1"]);
    expect(ids("eric")).toEqual(["1"]);
    expect(ids("carrelage")).toEqual(["1"]);
    expect(ids("levis")).toEqual(["1"]);
    expect(ids("pi²")).toEqual(["1"]);
    expect(ids("ete seulement")).toEqual(["2"]);
  });
  it("une pastille par statut (groupe « statut ») ; l'adresse garde le statut et le tri", () => {
    const f = filtresStatutSousTraitant(LIBELLES);
    expect(f.map((x) => x.cle)).toEqual(["nouveau", "rencontre", "actif", "inactif"]);
    expect(appliquerFiltres(lignes, f, ["actif", "rencontre"]).map((l) => l.id)).toEqual(["1", "2"]);
    expect(lireEtatUrl("?f=actif&tri=relance.desc", COLONNES_SOUS_TRAITANTS, f)).toEqual({ tri: { cle: "relance", sens: "desc" }, q: "", filtres: ["actif"] });
    expect(lireEtatUrl("?tri=actions", COLONNES_SOUS_TRAITANTS, f).tri).toBeNull();
  });
  it("relance due quand la date de rappel est passée", () => {
    const now = new Date("2026-12-19T12:00:00Z").getTime();
    expect(relanceDue(ROWS[1], now)).toBe(true);
    expect(relanceDue(ROWS[0], now)).toBe(false);
    expect(relanceDue(st({ id: "x", nom: "x", rappelContactAt: new Date("2027-01-01T12:00:00Z") }), now)).toBe(false);
  });
  it("dates en ISO pour le tri ; vides → null", () => {
    expect(valeursSousTraitant(ROWS[2], LIBELLES).dernierContact).toBe("2026-11-02T15:00:00.000Z");
    expect(valeursSousTraitant(ROWS[0], LIBELLES).relance).toBeNull();
    expect(valeursSousTraitant(ROWS[0], LIBELLES).statut).toBe("Actif");
  });
  it("spécialité : seules celles présentes sont offertes ; une spécialité disparue est ignorée", () => {
    const offertes = specialitesPresentes(ROWS, ["Peintre", "Plombier", "Électricien", "Céramique / carrelage"]);
    expect(offertes).toEqual(["Peintre", "Plombier", "Céramique / carrelage"]);
    expect(filtrerSpecialite(ROWS, "Plombier", offertes).map((r) => r.id)).toEqual(["3"]);
    expect(filtrerSpecialite(ROWS, "Électricien", offertes)).toHaveLength(3);
    expect(filtrerSpecialite(ROWS, "", offertes)).toHaveLength(3);
  });
});
