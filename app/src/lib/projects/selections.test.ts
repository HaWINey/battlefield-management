import { describe, expect, it } from "vitest";
import {
  dateLimiteConseillee,
  dateLimiteEffective,
  delaiCommande,
  ecartAllocation,
  grouperParPiece,
  nettoyerChamps,
  resumeSelections,
  sansMontants,
  toucheMontants,
  urgenceSelection,
  SANS_PIECE,
  type SelectionPourResume,
} from "./selections";

const s = (o: Partial<SelectionPourResume> = {}): SelectionPourResume => ({ dateLimite: null, debutTache: null, delaiCommandeJours: 14, statut: "A_CHOISIR", allocation: null, coutReel: null, ...o });

describe("date limite d'une sélection", () => {
  it("conseillée = début de la tâche moins le délai de commande (défaut 14 jours)", () => {
    expect(dateLimiteConseillee("2027-03-15")).toBe("2027-03-01");
    expect(dateLimiteConseillee("2027-03-15", 30)).toBe("2027-02-13");
    expect(dateLimiteConseillee("2027-03-01", 1)).toBe("2027-02-28");
    expect(dateLimiteConseillee(null)).toBeNull();
    expect(dateLimiteConseillee("pas une date")).toBeNull();
  });
  it("délai borné et entier", () => {
    expect(delaiCommande(-5)).toBe(0);
    expect(delaiCommande(999)).toBe(180);
    expect(delaiCommande("7")).toBe(7);
    expect(delaiCommande("x")).toBe(14);
  });
  it("la date saisie l'emporte ; sinon la tâche du Gantt ; sinon aucune", () => {
    expect(dateLimiteEffective(s({ dateLimite: "2027-01-10", debutTache: "2027-03-15" }))).toEqual({ jour: "2027-01-10", source: "manuelle" });
    expect(dateLimiteEffective(s({ debutTache: "2027-03-15", delaiCommandeJours: 10 }))).toEqual({ jour: "2027-03-05", source: "tache" });
    expect(dateLimiteEffective(s())).toEqual({ jour: null, source: null });
  });
});

describe("retard", () => {
  it("encore à choisir et date passée = en retard", () => {
    expect(urgenceSelection({ ...s({ dateLimite: "2027-01-10" }) }, "2027-01-11")).toEqual({ niveau: "retard", jours: -1 });
    expect(urgenceSelection({ ...s({ dateLimite: "2027-01-10", statut: "PROPOSE" }) }, "2027-01-20").niveau).toBe("retard");
  });
  it("le jour même et dans 7 jours = bientôt ; plus loin = rien", () => {
    expect(urgenceSelection(s({ dateLimite: "2027-01-10" }), "2027-01-10")).toEqual({ niveau: "bientot", jours: 0 });
    expect(urgenceSelection(s({ dateLimite: "2027-01-17" }), "2027-01-10").niveau).toBe("bientot");
    expect(urgenceSelection(s({ dateLimite: "2027-01-18" }), "2027-01-10").niveau).toBeNull();
  });
  it("choisi ou commandé : jamais en retard ; sans date : jamais en retard", () => {
    expect(urgenceSelection(s({ dateLimite: "2027-01-01", statut: "CHOISI" }), "2027-02-01").niveau).toBeNull();
    expect(urgenceSelection(s({ dateLimite: "2027-01-01", statut: "COMMANDE" }), "2027-02-01").niveau).toBeNull();
    expect(urgenceSelection(s(), "2027-02-01")).toEqual({ niveau: null, jours: null });
  });
  it("suit le Gantt : la tâche qui recule repousse la date limite", () => {
    const avant = urgenceSelection(s({ debutTache: "2027-02-01" }), "2027-01-20");
    const apres = urgenceSelection(s({ debutTache: "2027-03-01" }), "2027-01-20");
    expect(avant.niveau).toBe("retard");
    expect(apres.niveau).toBeNull();
  });
});

describe("allocation et résumé", () => {
  it("écart = coût réel − allocation, au cent ; null si l'un manque", () => {
    expect(ecartAllocation(1200, 1350.456)).toBe(150.46);
    expect(ecartAllocation(1200, 900)).toBe(-300);
    expect(ecartAllocation(null, 900)).toBeNull();
    expect(ecartAllocation(1200, null)).toBeNull();
  });
  it("résumé : à choisir, en retard, bientôt, écart total des écarts connus", () => {
    const r = resumeSelections(
      [
        s({ dateLimite: "2027-01-01" }), // retard
        s({ dateLimite: "2027-01-12", statut: "PROPOSE" }), // bientôt
        s({ statut: "CHOISI", allocation: 1000, coutReel: 1250 }),
        s({ statut: "COMMANDE", allocation: 500, coutReel: 400 }),
        s({ allocation: 300 }),
      ],
      "2027-01-10",
    );
    expect(r).toEqual({ total: 5, aChoisir: 3, enRetard: 1, bientot: 1, ecartTotal: 150, allocationTotale: 1800, coutReelTotal: 1650 });
  });
  it("projet sans sélection : tout à zéro", () => {
    expect(resumeSelections([], "2027-01-10")).toMatchObject({ total: 0, aChoisir: 0, enRetard: 0, ecartTotal: 0 });
  });
  it("sansMontants retire allocation, coût et écart", () => {
    expect(sansMontants({ titre: "x", allocation: 1, coutReel: 2, ecart: 1 })).toEqual({ titre: "x", allocation: null, coutReel: null, ecart: null });
  });
});

describe("groupes par pièce", () => {
  it("pièces en ordre, « Sans pièce » à la fin, puis ordre et date limite", () => {
    const g = grouperParPiece([
      { piece: null, ordre: 0, limite: null, t: "a" },
      { piece: "Salle de bain", ordre: 0, limite: "2027-02-01", t: "b" },
      { piece: "Cuisine", ordre: 0, limite: null, t: "c" },
      { piece: "Salle de bain", ordre: 0, limite: "2027-01-01", t: "d" },
      { piece: " ", ordre: 0, limite: null, t: "e" },
    ]);
    expect(g.map((x) => x.piece)).toEqual(["Cuisine", "Salle de bain", SANS_PIECE]);
    expect(g[1].selections.map((x) => x.t)).toEqual(["d", "b"]);
    expect(g[2].selections.map((x) => x.t)).toEqual(["a", "e"]);
  });
});

describe("champs saisis", () => {
  it("seulement les champs présents ; null vide", () => {
    expect(nettoyerChamps({ titre: "  Céramique   de la douche ", piece: "", allocation: "1 200,50" as unknown as number, dateLimite: null })).toEqual({ titre: "Céramique de la douche", piece: null, allocation: 1200.5, dateLimite: null });
    expect(nettoyerChamps({})).toEqual({});
  });
  it("refuse titre vide, montant négatif, date ou statut invalides", () => {
    expect(() => nettoyerChamps({ titre: "  " })).toThrow(/titre/);
    expect(() => nettoyerChamps({ allocation: -1 })).toThrow(/Allocation/);
    expect(() => nettoyerChamps({ dateLimite: "15/03/2027" })).toThrow(/Date limite/);
    expect(() => nettoyerChamps({ statut: "ANNULE" })).toThrow(/Statut/);
  });
  it("montants repérés (rôles des finances)", () => {
    expect(toucheMontants({ titre: "x" })).toBe(false);
    expect(toucheMontants({ coutReel: null })).toBe(true);
  });
});
