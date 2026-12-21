import { describe, expect, it } from "vitest";
import { basculerLigne, basculerTout, etatCaseTout, selectionVisible, type LigneTableau } from "@/components/ui/tableau-donnees-logique";
import { CLES_TRI, TRI_DEFAUT, raccourciPour, triSuivant, type Tri } from "@/components/projets-liste/logique";
import { cleTriDe, colonnesProjets, textePaye, triPourTableau, valeursProjet } from "./projets-colonnes";
import type { ProjectRow } from "./projects-table";

function projet(p: Partial<ProjectRow> & { id: string; name: string }): ProjectRow {
  return {
    clientId: "c", clientName: "Client", status: "EN_COURS", city: null, dateFin: null, budget: null, paye: false, updatedAt: "2026-12-01T12:00:00Z",
    responsableId: null, responsable: null, attenteDe: null, attenteDepuis: null, priorite: "NORMALE", dateDebut: null, archive: false,
    etape: "TRAVAUX", libelleEtape: "Travaux", detailEtape: null, avancee: 0, enRetard: false, prochaine: null, alertes: [],
    revenuHT: null, coutPrevu: null, margePrevue: null, supprimable: true, raisonNonSupprimable: null, ...p,
  } as ProjectRow;
}

describe("L11-08 : vue « tableau » des projets sur le tableau commun", () => {
  it("colonnes selon les droits : Vente seulement pour les finances, Actions seulement pour qui modifie", () => {
    expect(colonnesProjets(false, false).map((c) => c.titre)).toEqual(["Projet", "Client", "Où c'est rendu", "Prochaine action", "Début", "Fin", "Payé"]);
    expect(colonnesProjets(true, true).map((c) => c.cle)).toEqual(["nom", "client", "etape", "prochaine", "debut", "fin", "paye", "vente", "actions"]);
    const actions = colonnesProjets(true, true).find((c) => c.cle === "actions")!;
    expect([actions.triable, actions.csv]).toEqual([false, false]);
  });
  it("tri conservé : seules les colonnes de tri de la liste sont triables ; l'en-tête suit le tri de la liste", () => {
    const triables = colonnesProjets(true, true).filter((c) => c.triable !== false).map((c) => c.cle);
    expect(triables).toEqual(["nom", "etape", "debut", "fin", "vente"]);
    for (const c of triables) expect((CLES_TRI as readonly string[]).includes(c)).toBe(true);
    expect(triPourTableau(TRI_DEFAUT)).toEqual({ cle: null, sens: "asc" });
    expect(triPourTableau({ cle: "sante", sens: "asc" })).toEqual({ cle: null, sens: "asc" });
    expect(triPourTableau({ cle: "fin", sens: "desc" })).toEqual({ cle: "fin", sens: "desc" });
    // Un clic d'en-tête passe par triSuivant (asc → desc → défaut), comme avant.
    let t: Tri = TRI_DEFAUT;
    for (const attendu of [{ cle: "nom", sens: "asc" }, { cle: "nom", sens: "desc" }, TRI_DEFAUT]) {
      t = triSuivant(t, cleTriDe("nom")!);
      expect(t).toEqual(attendu);
    }
    expect(cleTriDe("client")).toBeNull();
    expect(cleTriDe("defaut")).toBeNull();
  });
  it("sélection tenue par la liste ; Suppr vise la sélection affichée (raccourci hors des champs)", () => {
    const lignes: LigneTableau[] = ["a", "b", "c"].map((id) => ({ id, cellules: {} }));
    let choisis: Set<string> = new Set();
    choisis = basculerLigne(choisis, "b");
    choisis = basculerLigne(choisis, "z"); // projet caché par un filtre : jamais visé
    expect(selectionVisible(choisis, lignes)).toEqual(["b"]);
    expect(etatCaseTout(choisis, lignes)).toBe("partielle");
    choisis = basculerTout(choisis, lignes);
    expect(selectionVisible(choisis, lignes)).toEqual(["a", "b", "c"]);
    expect(raccourciPour({ key: "Delete", ctrlKey: false, metaKey: false, altKey: false }, false)).toBe("supprimer");
    expect(raccourciPour({ key: "Delete", ctrlKey: false, metaKey: false, altKey: false }, true)).toBeNull();
  });
  it("valeurs des cartes : dates en jour, payé lisible", () => {
    const v = valeursProjet(projet({ id: "1", name: "Cuisine", dateDebut: "2026-12-01T00:00:00.000Z", dateFin: null, revenuHT: 12000 }));
    expect([v.debut, v.fin, v.vente]).toEqual(["2026-12-01", null, 12000]);
    expect(textePaye({ paye: true, status: "EN_COURS" })).toBe("Payé");
    expect(textePaye({ paye: false, status: "TERMINE" })).toBe("À encaisser");
    expect(textePaye({ paye: false, status: "EN_COURS" })).toBeNull();
  });
});
