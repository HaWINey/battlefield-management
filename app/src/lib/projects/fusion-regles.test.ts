import { describe, expect, it } from "vitest";
import {
  aRetenirFusion,
  categorieTodo,
  cleJobReecrite,
  cleSanteReecrite,
  cleVideoReecrite,
  datesFusion,
  dedoublerTodos,
  fusionnerCodes,
  fusionnerPostes,
  nomJalonAjout,
  refPrefixee,
  refSansAjout,
  refusFusion,
  texteChronologie,
  type PosteFusion,
  type TodoFusion,
} from "./fusion-regles";

const p = (name: string, clientId = "c1", archivedAt: Date | null = null) => ({ name, clientId, archivedAt });
const base = { garderId: "G", absorberId: "A", garde: p("Cuisine"), absorbe: p("Salle de bain"), comptaGarde: [] as string[], comptaAbsorbe: [] as string[] };

describe("fusion de projets : refus", () => {
  it("fusion simple permise", () => expect(refusFusion(base)).toBeNull());
  it("même projet", () => expect(refusFusion({ ...base, absorberId: "G" })).toMatch(/deux projets différents/));
  it("projet introuvable (autre entreprise = introuvable)", () => expect(refusFusion({ ...base, absorbe: null })).toMatch(/introuvable : A/));
  it("clients différents", () => expect(refusFusion({ ...base, absorbe: p("Salle de bain", "c2") })).toMatch(/même client/));
  it("projet absorbé archivé", () => expect(refusFusion({ ...base, absorbe: p("Salle de bain", "c1", new Date()) })).toMatch(/archivé/));
  it("projet gardé archivé (choix prudent)", () => expect(refusFusion({ ...base, garde: p("Cuisine", "c1", new Date()) })).toMatch(/gardé .* archivé/));
  it("comptabilité sur l'absorbé : refus qui propose d'inverser le sens", () => {
    const m = refusFusion({ ...base, comptaAbsorbe: ["2 dépenses"] });
    expect(m).toMatch(/2 dépenses/);
    expect(m).toMatch(/Inverser le sens : garder « Salle de bain » \(garderId A\)/);
  });
  it("comptabilité sur le gardé seulement : permise", () => expect(refusFusion({ ...base, comptaGarde: ["1 facture client (FAC-1)"] })).toBeNull());
  it("comptabilité des deux côtés : intervention comptable", () => expect(refusFusion({ ...base, comptaGarde: ["1 dépense"], comptaAbsorbe: ["1 dépense"] })).toMatch(/sans intervention comptable/));
});

const todo = (id: string, cote: "G" | "A", titre: string, o: Partial<TodoFusion> = {}): TodoFusion => ({ id, cote, titre, sourceRef: null, origine: "GABARIT", statut: "A_FAIRE", echeance: null, ...o });

describe("fusion de projets : à-faire en double", () => {
  it("catégories : génériques, argent, fin, avis", () => {
    expect(categorieTodo({ titre: "Photos avant travaux", sourceRef: "gabarit:5:photos-avant-travaux" })).toEqual({ categorie: "GENERIQUE", cle: "photos-avant-travaux" });
    expect(categorieTodo({ titre: "Vérifier si un permis municipal est requis", sourceRef: null }).cle).toBe("permis-municipal");
    expect(categorieTodo({ titre: "Coupure d'eau / d'électricité à planifier", sourceRef: null }).cle).toBe("coupure-d-eau");
    expect(categorieTodo({ titre: "Dépôt de 394,08 $ à recevoir", sourceRef: "ajout:q1:todo:depot" }).categorie).toBe("ARGENT");
    expect(categorieTodo({ titre: "Versement 2 à facturer", sourceRef: null }).categorie).toBe("ARGENT");
    expect(categorieTodo({ titre: "Inspection finale avec le client", sourceRef: null }).categorie).toBe("FIN");
    expect(categorieTodo({ titre: "Photos après travaux", sourceRef: null }).categorie).toBe("FIN");
    expect(categorieTodo({ titre: "Demande d'avis au client", sourceRef: "gabarit:8:demande-d-avis-au-client" }).categorie).toBe("AVIS");
    expect(categorieTodo({ titre: "Demander un avis à Julie", sourceRef: "todo:avis-client" }).categorie).toBe("AVIS");
    expect(categorieTodo({ titre: "Commander chez Patrick Morin", sourceRef: "todo:commander:v1" }).categorie).toBe("AUTRE");
  });

  it("générique déjà FAIT dans le gardé : celui de l'absorbé est retiré ; pas fait : gardé", () => {
    const r = dedoublerTodos([
      todo("g1", "G", "Photos avant travaux", { statut: "FAIT" }),
      todo("a1", "A", "Photos avant travaux"),
      todo("g2", "G", "Rappel au client la veille du début"),
      todo("a2", "A", "Rappel au client la veille du début"),
    ]);
    expect(r.retirer.map((x) => x.id)).toEqual(["a1"]);
  });

  it("argent, inspection finale et photos après : TOUJOURS gardés, même faits dans le gardé", () => {
    const r = dedoublerTodos([
      todo("g1", "G", "Dépôt de 100 $ à recevoir", { statut: "FAIT", sourceRef: "todo:depot" }),
      todo("a1", "A", "Dépôt de 200 $ à recevoir", { sourceRef: "ajout:q:todo:depot" }),
      todo("g2", "G", "Inspection finale avec le client", { statut: "FAIT" }),
      todo("a2", "A", "Inspection finale avec le client"),
      todo("g3", "G", "Photos après travaux", { statut: "FAIT" }),
      todo("a3", "A", "Photos après travaux"),
    ]);
    expect(r.retirer).toEqual([]);
  });

  it("une seule demande d'avis ouverte au final, celle du gardé, à la date la plus tardive", () => {
    const r = dedoublerTodos([
      todo("g1", "G", "Demande d'avis au client", { echeance: new Date("2026-12-20T12:00:00Z") }),
      todo("a1", "A", "Demande d'avis au client", { echeance: new Date("2026-12-28T12:00:00Z") }),
    ]);
    expect(r.retirer.map((x) => x.id)).toEqual(["a1"]);
    expect(r.avis).toEqual({ id: "g1", echeance: new Date("2026-12-28T12:00:00Z") });
  });

  it("demande d'avis déjà faite dans le gardé : celle de l'absorbé est retirée", () => {
    const r = dedoublerTodos([todo("g1", "G", "Demande d'avis au client", { statut: "FAIT" }), todo("a1", "A", "Demander un avis à Julie", { sourceRef: "todo:avis-client", origine: "AVIS_CLIENT" })]);
    expect(r.retirer.map((x) => x.id)).toEqual(["a1"]);
    expect(r.avis).toBeNull();
  });

  it("seul l'absorbé a une demande d'avis : gardée, rien ne change", () => {
    const r = dedoublerTodos([todo("a1", "A", "Demande d'avis au client", { echeance: new Date("2026-12-28T12:00:00Z") })]);
    expect(r).toEqual({ retirer: [], avis: null });
  });
});

describe("fusion de projets : dates, préfixes, clés", () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  it("début le plus tôt, fin la plus tard, une date absente ne compte pas", () => {
    expect(datesFusion({ dateDebut: d("2026-12-15"), dateFin: d("2026-12-16") }, { dateDebut: d("2026-12-14"), dateFin: d("2026-12-17") })).toEqual({ dateDebut: d("2026-12-14"), dateFin: d("2026-12-17") });
    expect(datesFusion({ dateDebut: null, dateFin: d("2026-12-16") }, { dateDebut: d("2026-12-14"), dateFin: null })).toEqual({ dateDebut: d("2026-12-14"), dateFin: d("2026-12-16") });
  });

  it("préfixe ajout:<quoteId>: seulement sur les éléments du générateur pas encore préfixés", () => {
    expect(refPrefixee("tache:1:EXC", "AUTO_ESTIMATION", "q2")).toBe("ajout:q2:tache:1:EXC");
    expect(refPrefixee("gabarit:3:photos-avant-travaux", "GABARIT", "q2")).toBe("ajout:q2:gabarit:3:photos-avant-travaux");
    expect(refPrefixee("ajout:q9:tache:1", "AUTO_ESTIMATION", "q2")).toBeNull();
    expect(refPrefixee("3d:armoires", "CONFIGURATEUR_3D", "q2")).toBeNull();
    expect(refPrefixee("todo:avis-client", "AVIS_CLIENT", "q2")).toBeNull();
    expect(refPrefixee(null, "AUTO_ESTIMATION", "q2")).toBeNull();
    expect(refSansAjout("ajout:q2:todo:depot")).toBe("todo:depot");
  });

  it("jalons renommés comme projet_ajouter_soumission", () => {
    expect(nomJalonAjout("jalon:debut", "SOU-2026-0140")).toBe("Début — ajout SOU-2026-0140");
    expect(nomJalonAjout("jalon:fin", "SOU-2026-0140")).toBe("Fin — ajout SOU-2026-0140");
    expect(nomJalonAjout("tache:1", "SOU-2026-0140")).toBeNull();
  });

  it("clés hors colonnes réécrites pour le gardé", () => {
    expect(cleJobReecrite("A:2026-12-18", "A", "G")).toBe("G:2026-12-18");
    expect(cleJobReecrite("B:2026-12-18", "A", "G")).toBeNull();
    expect(cleVideoReecrite("projet:A:APRES", "A", "G")).toBe("projet:G:APRES");
    expect(cleSanteReecrite("projets:sante:A", "A", "G")).toBe("projets:sante:G");
    expect(cleSanteReecrite("projets:sante:A:DEPASSEMENT", "A", "G")).toBe("projets:sante:G:DEPASSEMENT");
    expect(cleSanteReecrite("projets:sante:AB", "A", "G")).toBeNull();
  });
});

const poste = (id: string, nom: string, o: Partial<PosteFusion> = {}): PosteFusion => ({ id, poste: nom, costCodeId: null, montantBudgete: 0, quantite: null, depuisListeAchat: false, ajustement: null, note: null, ...o });

describe("fusion de projets : budget interne", () => {
  it("postes additionnés poste par poste ; les autres sont déplacés", () => {
    const r = fusionnerPostes(
      [poste("g1", "MAIN_OEUVRE", { montantBudgete: 1000 }), poste("g2", "HEURES", { quantite: 10 })],
      [poste("a1", "MAIN_OEUVRE", { montantBudgete: 500.5, costCodeId: "ccA" }), poste("a2", "HEURES", { quantite: 4.5 }), poste("a3", "REPAS", { montantBudgete: 90 })],
      (x) => (x === "ccA" ? "ccG" : x),
    );
    expect(r.majGarde.find((m) => m.id === "g1")).toMatchObject({ montantBudgete: 1500.5, costCodeId: "ccG" });
    expect(r.majGarde.find((m) => m.id === "g2")).toMatchObject({ quantite: 14.5 });
    expect(r.supprimer).toEqual(["a1", "a2"]);
    expect(r.deplacer).toEqual(["a3"]);
    expect(r.alertes).toEqual([]);
  });

  it("matériaux liés à la liste d'achat des deux côtés : restent liés, ajustements additionnés", () => {
    const r = fusionnerPostes([poste("g", "MATERIAUX", { depuisListeAchat: true, ajustement: 10, montantBudgete: 300 })], [poste("a", "MATERIAUX", { depuisListeAchat: true, ajustement: -4, montantBudgete: 200 })]);
    expect(r.majGarde[0]).toMatchObject({ depuisListeAchat: true, ajustement: 6, montantBudgete: 500 });
  });

  it("lié d'un seul côté : montant fixe = somme, avec une alerte", () => {
    const r = fusionnerPostes([poste("g", "MATERIAUX", { depuisListeAchat: true, ajustement: 10, montantBudgete: 300 })], [poste("a", "MATERIAUX", { montantBudgete: 200 })]);
    expect(r.majGarde[0]).toMatchObject({ depuisListeAchat: false, ajustement: null, montantBudgete: 500 });
    expect(r.alertes[0]).toMatch(/montant fixe de 500\.00 \$/);
  });

  it("codes de coût : même code = celui du gardé", () => {
    const r = fusionnerCodes([{ id: "g1", code: "100" }], [{ id: "a1", code: "100" }, { id: "a2", code: "200" }]);
    expect([...r.remplacer]).toEqual([["a1", "g1"]]);
    expect(r.deplacer).toEqual(["a2"]);
  });
});

describe("fusion de projets : à retenir et chronologie", () => {
  it("à retenir : bout à bout, sans doublon d'id", () => {
    expect(aRetenirFusion([{ id: "1", texte: "Chien" }], [{ id: "1", texte: "Chien" }, { id: "2", texte: "Clé" }])).toEqual([{ id: "1", texte: "Chien" }, { id: "2", texte: "Clé" }]);
    expect(aRetenirFusion(null, [])).toBeNull();
  });

  it("ligne de chronologie : qui, quand, et le détail par table", () => {
    const t = texteChronologie({ nomAbsorbe: "Salle de bain", idAbsorbe: "A", date: "17 décembre 2026", utilisateur: "l'admin", deplaces: { Quote: 1, ScheduleTask: 6, Expense: 0 }, notes: ["Dépôt de 394.08 $ de l'absorbé pas encore reçu (à-faire gardé)."] });
    expect(t).toBe("Fusion du projet Salle de bain (A) le 17 décembre 2026 par l'admin. Déplacé : Quote 1, ScheduleTask 6. Dépôt de 394.08 $ de l'absorbé pas encore reçu (à-faire gardé).");
  });
});
