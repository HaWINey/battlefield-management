import { describe, expect, it } from "vitest";
import { TRI_DEFAUT, gravite, lireAdresse, trierProjets, versAdresse, type LigneProjet } from "./logique";

/** Liste des projets : tri « les plus malades d'abord », filtre et tri dans l'adresse. */
const ligne = (o: Partial<LigneProjet> = {}): LigneProjet => ({
  id: "p", name: "Projet", clientName: "Client", status: "EN_COURS", paye: false, updatedAt: "2026-11-01T00:00:00.000Z", dateDebut: null, dateFin: null, responsable: null,
  etape: "EN_CHANTIER", libelleEtape: "En chantier", avancee: 0, prochaine: null, alertes: [], revenuHT: null, coutPrevu: null, margePrevue: null, ...o,
});
const ids = (r: LigneProjet[]) => r.map((x) => x.id);

describe("tri « les plus malades d'abord »", () => {
  const vert = ligne({ id: "vert", sante: { niveau: "vert", raisons: [] } });
  const jaune = ligne({ id: "jaune", sante: { niveau: "jaune", raisons: ["1 tâche en retard"] } });
  const rouge1 = ligne({ id: "rouge1", sante: { niveau: "rouge", raisons: ["fin prévue dépassée de 2 jours"] } });
  const rouge2 = ligne({ id: "rouge2", sante: { niveau: "rouge", raisons: ["fin prévue dépassée de 2 jours", "1 tâche en retard"] } });
  const sans = ligne({ id: "sans", status: "TERMINE", sante: null });

  it("rouge (le plus de raisons d'abord), jaune, vert ; sans santé en bas", () => {
    expect(ids(trierProjets([sans, vert, rouge1, jaune, rouge2], { cle: "sante", sens: "asc" }))).toEqual(["rouge2", "rouge1", "jaune", "vert", "sans"]);
  });
  it("sens inverse : les sans santé restent en bas", () => {
    expect(ids(trierProjets([sans, vert, rouge1, jaune], { cle: "sante", sens: "desc" }))).toEqual(["vert", "jaune", "rouge1", "sans"]);
  });
  it("gravité", () => {
    expect(gravite(rouge2)).toBeLessThan(gravite(rouge1)!);
    expect(gravite(rouge1)).toBeLessThan(gravite(jaune)!);
    expect(gravite(sans)).toBeNull();
    expect(gravite(ligne())).toBeNull();
  });
});

describe("filtre et tri dans l'adresse", () => {
  const FILTRES = ["tous", "alertes", "rouge"];
  it("lit le filtre et le tri connus, ignore le reste", () => {
    expect(lireAdresse({ filtre: "rouge", tri: "sante" }, FILTRES)).toEqual({ filtre: "rouge", tri: { cle: "sante", sens: "asc" } });
    expect(lireAdresse({ tri: "fin-desc" }, FILTRES)).toEqual({ tri: { cle: "fin", sens: "desc" } });
    expect(lireAdresse({ filtre: "nimporte", tri: "pirate" }, FILTRES)).toEqual({});
    expect(lireAdresse({ tri: "defaut" }, FILTRES)).toEqual({});
    expect(lireAdresse({ filtre: ["rouge", "tous"] }, FILTRES)).toEqual({ filtre: "rouge" });
    expect(lireAdresse({}, FILTRES)).toEqual({});
  });
  it("écrit seulement ce qui n'est pas le défaut et garde les autres paramètres", () => {
    expect(versAdresse("", "rouge", { cle: "sante", sens: "asc" })).toBe("filtre=rouge&tri=sante");
    expect(versAdresse("filtre=rouge&tri=sante&x=1", "tous", TRI_DEFAUT)).toBe("x=1");
    expect(versAdresse("", "alertes", { cle: "nom", sens: "desc" })).toBe("filtre=alertes&tri=nom-desc");
  });
  it("aller-retour", () => {
    const tri = { cle: "vente", sens: "desc" } as const;
    const u = new URLSearchParams(versAdresse("", "rouge", tri));
    expect(lireAdresse({ filtre: u.get("filtre"), tri: u.get("tri") }, FILTRES)).toEqual({ filtre: "rouge", tri });
  });
});
