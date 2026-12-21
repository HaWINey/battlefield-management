import { describe, expect, it } from "vitest";
import { alerteCritique, ordonnerCandidats, presenterApercu, type ApercuFusionOk } from "./fusion-apercu";

const base: ApercuFusionOk = {
  ok: true,
  applique: false,
  garde: { id: "G", nom: "Cuisine" },
  absorbe: { id: "A", nom: "Salle de bain" },
  deplaces: { Quote: 1, Todo: 12, Inconnue: 2, Document: 0 },
  revenuHT: 10090,
  coutPrevu: 5082.88,
  coutPrevuEstime: true,
  dateDebut: "2026-12-14",
  dateFin: "2026-12-17",
  todosRetires: [{ id: "t1", titre: "Photos avant travaux", raison: "déjà fait dans le projet gardé" }],
  envoisAnnules: [{ type: "DEPOT_RAPPEL", libelle: "rappel de dépôt", prevuLe: "2026-12-18T14:00:00.000Z" }],
  alertes: [
    "Deux plans de démarrage : …",
    "LIEN DE SUIVI ENVOYÉ : le client a reçu le lien public de « Salle de bain ».",
    "Lien de suivi possiblement donné : aucune trace d'envoi.",
  ],
};

describe("aperçu de la fusion : mise en forme", () => {
  it("chiffres, période et coût estimé", () => {
    const a = presenterApercu(base);
    expect(a.revenu).toMatch(/10\s090,00\s\$/);
    expect(a.coutPrevu).toMatch(/5\s082,88\s\$/);
    expect(a.coutPrevuNote).toMatch(/estimé/);
    expect(a.periode).toMatch(/^du 14 décembre 2026 au 17 décembre 2026$/);
  });

  it("éléments déplacés : libellés lisibles, zéros retirés, plus gros d'abord, table inconnue gardée", () => {
    const a = presenterApercu(base);
    expect(a.deplaces).toEqual([
      { libelle: "à-faire", n: 12 },
      { libelle: "Inconnue", n: 2 },
      { libelle: "soumissions", n: 1 },
    ]);
    expect(a.totalDeplaces).toBe(15);
  });

  it("alerte du lien de suivi envoyé mise à part ; « possiblement donné » reste une alerte ordinaire", () => {
    const a = presenterApercu(base);
    expect(a.alertesCritiques).toHaveLength(1);
    expect(a.alertesCritiques[0]).toMatch(/^LIEN DE SUIVI ENVOYÉ/);
    expect(a.alertes).toHaveLength(2);
    expect(alerteCritique("Lien de suivi POSSIBLEMENT envoyé : le courriel de confirmation est parti")).toBe(true);
  });

  it("envois annulés et à-faire retirés", () => {
    const a = presenterApercu(base);
    expect(a.envoisAnnules[0].libelle).toBe("rappel de dépôt");
    expect(a.envoisAnnules[0].prevu).toMatch(/18 décembre 2026/);
    expect(a.todosRetires).toEqual([{ titre: "Photos avant travaux", raison: "déjà fait dans le projet gardé" }]);
  });

  it("sans coût ni dates", () => {
    const a = presenterApercu({ ...base, coutPrevu: null, dateDebut: null, dateFin: null });
    expect(a.coutPrevu).toBe("aucun coût prévu");
    expect(a.coutPrevuNote).toBeNull();
    expect(a.periode).toBe("aucune date");
  });

  it("une seule journée", () => {
    expect(presenterApercu({ ...base, dateFin: "2026-12-14" }).periode).toBe("14 décembre 2026");
  });
});

describe("aperçu de la fusion : projets proposés", () => {
  const p = (id: string, name: string, clientId: string | null) => ({ id, name, clientId, clientNom: clientId });
  it("projet courant exclu, même client d'abord puis par nom", () => {
    const r = ordonnerCandidats([p("X", "Zèbre", "c1"), p("C", "Cuisine", "c1"), p("B", "Bain", "c2"), p("A", "Agrandissement", "c1")], { id: "C", clientId: "c1" });
    expect(r.map((x) => x.id)).toEqual(["A", "X", "B"]);
    expect(r.map((x) => x.memeClient)).toEqual([true, true, false]);
  });
  it("projet courant sans client : aucun « même client »", () => {
    const r = ordonnerCandidats([p("A", "A", null)], { id: "C", clientId: null });
    expect(r[0].memeClient).toBe(false);
  });
});
