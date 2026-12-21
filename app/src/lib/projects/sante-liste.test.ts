import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Comparaison } from "@/lib/prevu-reel";

/**
 * Lecture GROUPÉE du suivi du coût (liste des projets) : sur un même jeu de données, `suivisCoutsProjets` donne
 * exactement ce que donnait `suiviCoutsProjet` projet par projet, avec une seule requête par table.
 */
type Ligne = Record<string, unknown>;
const somme = (...v: number[]) => v.reduce((a, b) => a + b, 0);

/** Filtre `where` de Prisma, juste ce qu'il faut ici : égalité, in, notIn, not, OR, relation imbriquée. */
function correspond(row: Ligne, where: Ligne | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([k, cond]) => {
    if (k === "OR") return (cond as Ligne[]).some((w) => correspond(row, w));
    const v = row[k];
    if (cond !== null && typeof cond === "object" && !(cond instanceof Date)) {
      const c = cond as Ligne;
      if ("in" in c) return (c.in as unknown[]).includes(v);
      if ("notIn" in c) return !(c.notIn as unknown[]).includes(v);
      if ("not" in c) return v !== c.not;
      return v != null && correspond(v as Ligne, c);
    }
    return v === cond;
  });
}
const table = (rows: Ligne[]) => ({
  findMany: vi.fn(async (a: { where?: Ligne } = {}) => rows.filter((r) => correspond(r, a.where))),
  findUnique: vi.fn(async (a: { where: Ligne }) => rows.find((r) => correspond(r, a.where)) ?? null),
});

const J = (s: string) => new Date(`${s}T12:00:00Z`);
const facture = (id: string, projectId: string | null, statut: string, date: string) => ({ id, projectId, statut, date: J(date) });
const B1 = facture("b1", "p1", "APPROUVEE", "2026-12-03");
const B2 = facture("b2", "p2", "APPROUVEE", "2026-12-04");
const B3 = facture("b3", "p1", "BROUILLON", "2026-12-05");
const B4 = facture("b4", null, "PAYEE", "2026-12-06");

const db = {
  project: table([
    { id: "p1", dateDebut: J("2026-12-01"), dateFin: J("2026-12-20"), status: "EN_COURS" },
    { id: "p2", dateDebut: J("2026-11-25"), dateFin: J("2026-12-05"), status: "EN_COURS" },
    { id: "p3", dateDebut: null, dateFin: null, status: "PLANIFIE" },
  ]),
  timeClockEntry: table([
    { projectId: "p1", clockIn: J("2026-12-01"), heuresTravaillees: 8 },
    { projectId: "p1", clockIn: J("2026-12-02"), heuresTravaillees: 7.5 },
    { projectId: "p1", clockIn: J("2026-12-02"), heuresTravaillees: null },
    { projectId: "p2", clockIn: J("2026-11-26"), heuresTravaillees: 9.25 },
    { projectId: "autre", clockIn: J("2026-11-26"), heuresTravaillees: 40 },
  ]),
  expense: table([
    { projectId: "p1", date: J("2026-12-02"), montant: 123.45 },
    { projectId: "p2", date: J("2026-11-27"), montant: 980.1 },
    { projectId: null, date: J("2026-11-27"), montant: 55 },
  ]),
  billLine: table([
    { projectId: "p1", montant: 300, bill: B1 },
    { projectId: null, montant: 45.5, bill: B1 }, // sans projet, facture du projet 1 → projet 1
    { projectId: "p1", montant: 70, bill: B2 }, // imputée au projet 1 sur la facture du projet 2
    { projectId: null, montant: 200, bill: B2 },
    { projectId: "p1", montant: 999, bill: B3 }, // brouillon : jamais compté
    { projectId: "p2", montant: 12.34, bill: B4 }, // facture sans projet, ligne du projet 2
    { projectId: null, montant: 5, bill: B4 }, // ni l'un ni l'autre
  ]),
};
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: vi.fn(async () => ({ db, orgId: "org" })) }));

const comparaison = (projectId: string, prevu: Ligne | null, prixVenduHT: number | null) =>
  ({ projectId, prixVenduHT, prevu, reel: { mainOeuvre: 900, repas: 0, materiaux: 400, location: 0, sousTraitance: 0, autres: 0, fraisFixes: 0, heures: 15.5, coutTotal: 1300 } }) as unknown as Comparaison;
const COMPARAISONS = new Map<string, Comparaison>([
  ["p1", comparaison("p1", { source: "soumission", soumission: "SOU-2026-0001", mainOeuvre: 1500, materiaux: 600, location: 50, sousTraitance: 0, autres: 20, repas: 90, fraisFixes: 700, heures: 24, coutTotal: 2960 }, 4200)],
  ["p2", comparaison("p2", {
    source: "mixte", soumission: "SOU-2026-0002", mainOeuvre: 800, materiaux: 1200, location: 0, sousTraitance: 0, autres: 0, repas: 0, fraisFixes: 0, heures: 12, coutTotal: 2000,
    sources: { mainOeuvre: "budget", materiaux: "budget", repas: "soumission", location: "soumission", sousTraitance: "soumission", autres: "soumission", fraisFixes: "soumission", heures: "budget" },
  }, 3000)],
]);
const prevuReelProjet = vi.fn(async (id: string) => COMPARAISONS.get(id) ?? null);
const prevuReelProjets = vi.fn(async (ids: string[]) => new Map([...COMPARAISONS].filter(([id]) => ids.includes(id))));
vi.mock("@/lib/prevu-reel", async (orig) => ({ ...(await orig<typeof import("@/lib/prevu-reel")>()), prevuReelProjet: (id: string) => prevuReelProjet(id), prevuReelProjets: (ids: string[]) => prevuReelProjets(ids) }));

const ETATS = new Map<string, Ligne>([
  ["p1", { projectId: "p1", avancee: 40, avanceeSource: "taches" }],
  ["p2", { projectId: "p2", avancee: 70, avanceeSource: "dates" }],
]);
const etatsProjets = vi.fn(async (ids: string[]) => new Map([...ETATS].filter(([id]) => ids.includes(id))));
vi.mock("./tableau", () => ({ etatsProjets: (ids: string[]) => etatsProjets(ids) }));

import { suiviCoutsProjet } from "./suivi-couts";
import { LIEN_PROJETS_ROUGES, ligneProjetsRouges, suivisCoutsProjets } from "./sante-liste";

const MAINTENANT = new Date("2026-12-10T15:00:00Z");

beforeEach(() => vi.clearAllMocks());

describe("suivi du coût en lecture groupée (liste des projets)", () => {
  it("mêmes chiffres que suiviCoutsProjet, projet par projet", async () => {
    const ids = ["p1", "p2", "p3", "absent"];
    const groupe = await suivisCoutsProjets(ids, MAINTENANT);
    for (const id of ids) {
      const seul = await suiviCoutsProjet(id, MAINTENANT);
      if (!seul) expect(groupe.has(id)).toBe(false);
      else expect(groupe.get(id)).toEqual(seul);
    }
    // Le jeu de données touche bien chaque règle : lignes de facture croisées, brouillon exclu, budget à postes égaux.
    expect(groupe.get("p1")!.coutReel).toBeCloseTo(somme(15.5 * groupe.get("p1")!.tauxHoraire, 123.45, 300, 45.5, 70), 2);
    expect(groupe.get("p2")!.coutReel).toBeCloseTo(somme(9.25 * groupe.get("p2")!.tauxHoraire, 980.1, 200, 12.34), 2);
    expect(groupe.get("p2")!.coutReelCompare).toBe(1300); // postes budgétés (main-d'œuvre + matériaux) du réel
    expect(groupe.get("p3")!.coutReel).toBe(0);
  });

  it("une seule requête par table, quel que soit le nombre de projets", async () => {
    await suivisCoutsProjets(["p1", "p2", "p3"], MAINTENANT);
    expect(db.timeClockEntry.findMany).toHaveBeenCalledTimes(1);
    expect(db.expense.findMany).toHaveBeenCalledTimes(1);
    expect(db.billLine.findMany).toHaveBeenCalledTimes(1);
    expect(db.project.findMany).toHaveBeenCalledTimes(1);
    expect(prevuReelProjets).toHaveBeenCalledTimes(1);
    expect(prevuReelProjet).not.toHaveBeenCalled();
    expect(etatsProjets).toHaveBeenCalledTimes(1);
  });

  it("états déjà lus par l'appelant : pas de relecture du tableau", async () => {
    const etats = await etatsProjets(["p1", "p2"]);
    etatsProjets.mockClear();
    const g = await suivisCoutsProjets(["p1", "p2"], MAINTENANT, etats as never);
    expect(etatsProjets).not.toHaveBeenCalled();
    expect(g.get("p1")!.avanceeSource).toBe("taches");
  });

  it("liste vide : aucune lecture", async () => {
    expect((await suivisCoutsProjets([], MAINTENANT)).size).toBe(0);
    expect(db.project.findMany).not.toHaveBeenCalled();
  });
});

describe("ligne « projets en rouge » du tableau de bord", () => {
  it("rôles des finances seulement, zéro = pas de ligne, jamais de montant", () => {
    expect(ligneProjetsRouges(0, true)).toBeNull();
    expect(ligneProjetsRouges(3, false)).toBeNull();
    expect(ligneProjetsRouges(1, true)).toEqual({ texte: "1 projet en rouge", href: LIEN_PROJETS_ROUGES });
    expect(ligneProjetsRouges(4, true)!.texte).toBe("4 projets en rouge");
    expect(LIEN_PROJETS_ROUGES).toBe("/projets?filtre=rouge&tri=sante");
  });
});

