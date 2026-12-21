import { describe, expect, it } from "vitest";
import { appliquerFiltres, compterFiltres, filtrerLignes, type LigneTableau } from "@/components/ui/tableau-donnees-logique";
import { COLONNES_CLIENTS, FILTRES_CLIENTS, filtresClient, suiviDu, valeursClient } from "./clients-colonnes";
import type { ClientRow } from "./clients-table";

const MAINTENANT = new Date("2026-12-19T15:00:00Z");

function client(p: Partial<ClientRow> & { id: string; name: string }): ClientRow {
  return {
    type: "RESIDENTIEL", contactName: null, city: null, phone: null, email: null, projets: 0, devis: 0,
    responsableId: null, responsable: null, attenteDe: null, attenteDepuis: null, prochainSuiviLe: null, priorite: "NORMALE",
    ...p,
  } as ClientRow;
}

const CLIENTS = [
  client({ id: "1", name: "Émilie Côté", city: "Lévis", responsableId: "moi", prochainSuiviLe: "2026-11-01T12:00:00Z" }),
  client({ id: "2", name: "Roy Construction", contactName: "Jean Roy", responsableId: "autre", attenteDe: "NOUS", priorite: "CHAUD" }),
  client({ id: "3", name: "Gagnon", email: "gagnon@exemple.ca", statut: "SOUMISSION_A_FAIRE", prochainSuiviLe: "2027-03-01T12:00:00Z", responsableId: "moi" }),
  client({ id: "4", name: "Tremblay", phone: "418 555-1234", priorite: "HAUTE" }),
];
const lignes: LigneTableau[] = CLIENTS.map((c) => ({ id: c.id, filtres: filtresClient(c, "moi", MAINTENANT), cellules: valeursClient(c, "Résidentiel") }));
const ids = (l: LigneTableau[]) => l.map((x) => x.id);

describe("L11-03 : clients acquis sur le tableau commun", () => {
  it("mêmes colonnes qu'avant ; Type, Ville, Projets et Devis repliés sous 768 px", () => {
    expect(COLONNES_CLIENTS.map((c) => c.titre)).toEqual(["Nom", "Type", "Ville", "Contact", "Projets", "Devis"]);
    expect(COLONNES_CLIENTS.filter((c) => !c.secondaire).map((c) => c.cle)).toEqual(["nom", "contact"]);
  });
  it("les cinq filtres d'avant, mêmes résultats", () => {
    expect(FILTRES_CLIENTS.map((f) => f.cle)).toEqual(["miens", "soumission", "nous", "retard", "chauds"]);
    expect(ids(appliquerFiltres(lignes, FILTRES_CLIENTS, ["miens"]))).toEqual(["1", "3"]);
    expect(ids(appliquerFiltres(lignes, FILTRES_CLIENTS, ["soumission"]))).toEqual(["3"]);
    expect(ids(appliquerFiltres(lignes, FILTRES_CLIENTS, ["nous"]))).toEqual(["2"]);
    expect(ids(appliquerFiltres(lignes, FILTRES_CLIENTS, ["retard"]))).toEqual(["1"]);
    expect(ids(appliquerFiltres(lignes, FILTRES_CLIENTS, ["chauds"]))).toEqual(["2", "4"]);
    expect(ids(appliquerFiltres(lignes, FILTRES_CLIENTS, []))).toEqual(["1", "2", "3", "4"]);
    expect(compterFiltres(lignes, FILTRES_CLIENTS)).toEqual({ miens: 2, soumission: 1, nous: 1, retard: 1, chauds: 2 });
  });
  it("« Mes clients » vide sans utilisateur connu", () => {
    expect(filtresClient(CLIENTS[0], undefined, MAINTENANT)).not.toContain("miens");
  });
  it("suivi dû : passé ou aujourd'hui, jamais une date future ni vide", () => {
    expect(suiviDu("2026-11-01T12:00:00Z", MAINTENANT)).toBe(true);
    expect(suiviDu(MAINTENANT.toISOString(), MAINTENANT)).toBe(true);
    expect(suiviDu("2027-03-01T12:00:00Z", MAINTENANT)).toBe(false);
    expect(suiviDu(null, MAINTENANT)).toBe(false);
  });
  it("recherche : nom, personne-ressource, ville, téléphone, courriel, sans accents", () => {
    const q = (s: string) => ids(filtrerLignes(lignes, COLONNES_CLIENTS, s));
    expect(q("emilie cote")).toEqual(["1"]);
    expect(q("jean")).toEqual(["2"]);
    expect(q("levis")).toEqual(["1"]);
    expect(q("555-1234")).toEqual(["4"]);
    expect(q("gagnon@")).toEqual(["3"]);
  });
});
