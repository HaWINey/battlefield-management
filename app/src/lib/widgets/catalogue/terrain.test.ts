import { describe, expect, it, vi } from "vitest";
import type { PrismaClient, Role } from "@prisma/client";
import type { CtxWidget, DefinitionWidget } from "../types";
import { WIDGETS_TERRAIN, chantiersDe, heuresDe, prochainsEntretiens } from "./terrain";

const MAINTENANT = new Date("2026-12-18T15:00:00Z"); // vendredi 18 décembre, 10 h à Québec

function ctx(db: Record<string, unknown>, u: Partial<CtxWidget["utilisateur"]> = {}): CtxWidget {
  return {
    db: db as unknown as PrismaClient,
    organizationId: "org1",
    utilisateur: { id: "u1", role: "FIELD" as Role, nom: "Jean Tremblay", resourceId: "r1", ...u },
    maintenant: MAINTENANT,
    peutBanque: false,
  };
}
const w = (id: string): DefinitionWidget => {
  const d = WIDGETS_TERRAIN.find((x) => x.id === id);
  if (!d) throw new Error(`widget ${id} absent`);
  return d;
};

describe("catalogue terrain : définitions", () => {
  it("au moins 22 widgets, ids uniques et bien formés", () => {
    expect(WIDGETS_TERRAIN.length).toBeGreaterThanOrEqual(22);
    const ids = WIDGETS_TERRAIN.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const d of WIDGETS_TERRAIN) {
      expect(d.id).toMatch(/^(terrain|equipe)\.[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(d.id.split(".")[0]).toBe(d.categorie);
    }
  });

  it("les widgets obligatoires sont là", () => {
    for (const id of ["terrain.ma-journee", "terrain.pointage", "terrain.mes-taches", "terrain.prochain-chantier"]) expect(w(id)).toBeTruthy();
  });

  it("chaque widget a titre, description, icône, rôles et tailles ; jamais sous-traitant ni vendeur PAP", () => {
    for (const d of WIDGETS_TERRAIN) {
      expect(d.titre.length).toBeGreaterThan(2);
      expect(d.description.length).toBeGreaterThan(10);
      expect(d.icone).toMatch(/^[A-Z][A-Za-z0-9]+$/);
      expect(d.roles.length).toBeGreaterThan(0);
      expect(d.roles).not.toContain("SOUS_TRAITANT");
      expect(d.roles).not.toContain("VENDEUR_PAP");
      expect(d.tailles.length).toBeGreaterThan(0);
      for (const o of d.options ?? []) expect(o.cle).toMatch(/^[a-z]+$/);
    }
  });
});

describe("aides pures", () => {
  it("heuresDe : quart fermé (heures calculées) + quart ouvert jusqu'à maintenant", () => {
    const h = heuresDe(
      [
        { clockIn: new Date("2026-12-18T12:00:00Z"), clockOut: new Date("2026-12-18T13:00:00Z"), heuresTravaillees: "0.75" },
        { clockIn: new Date("2026-12-18T14:00:00Z"), clockOut: null, heuresTravaillees: null },
      ],
      MAINTENANT,
    );
    expect(h).toBe(1.75);
  });

  it("chantiersDe regroupe les tâches par projet", () => {
    const p = { id: "p1", name: "Cuisine Gagnon", address: "12 rue A", city: "Lévis", heureArrivee: "07:30" };
    const c = chantiersDe([{ nom: "Démolition", project: p }, { nom: "Électricité", project: p }]);
    expect(c).toEqual([{ id: "p1", nom: "Cuisine Gagnon", adresse: "12 rue A, Lévis", ville: "Lévis", heure: "07:30", taches: ["Démolition", "Électricité"] }]);
  });

  it("prochainsEntretiens : le plus récent de chaque type, les dus d'abord", () => {
    const l = prochainsEntretiens(
      [
        { type: "HUILE", date: new Date("2026-06-01T12:00:00Z"), prochaineDate: new Date("2026-12-01T12:00:00Z"), prochainKm: null },
        { type: "HUILE", date: new Date("2026-01-01T12:00:00Z"), prochaineDate: new Date("2026-06-01T12:00:00Z"), prochainKm: null },
        { type: "PNEUS", date: new Date("2026-05-01T12:00:00Z"), prochaineDate: new Date("2027-04-15T12:00:00Z"), prochainKm: null },
      ],
      50_000,
      "2026-12-18",
    );
    expect(l.map((x) => [x.type, x.du])).toEqual([["HUILE", true], ["PNEUS", false]]);
  });
});

describe("chargeurs (base simulée)", () => {
  it("pointage : sans fiche d'employé → vide ; quart ouvert → Pointé depuis l'heure de Québec", async () => {
    const findFirst = vi.fn().mockResolvedValue({ clockIn: new Date("2026-12-18T12:05:00Z"), project: { name: "Cuisine Gagnon" }, breaks: [] });
    const db = { timeClockEntry: { findFirst } };
    expect((await w("terrain.pointage").charger(ctx(db, { resourceId: null }), {}, "petit")).genre).toBe("vide");
    const r = await w("terrain.pointage").charger(ctx(db), {}, "petit");
    expect(findFirst.mock.calls[0][0].where).toEqual({ resourceId: "r1", clockOut: null });
    expect(r).toMatchObject({ genre: "chiffre", valeur: "Pointé", libelle: "depuis 7 h 05 (2 h 55)", sous: "Cuisine Gagnon", ton: "bon", lien: "/pointage" });
  });

  it("mes heures de la semaine : depuis lundi, cible réglable, heures au-delà de 40 h signalées", async () => {
    const findMany = vi.fn().mockResolvedValue([
      { clockIn: new Date("2026-12-15T12:00:00Z"), clockOut: new Date("2026-12-16T00:00:00Z"), heuresTravaillees: 42 },
    ]);
    const r = await w("terrain.mes-heures-semaine").charger(ctx({ timeClockEntry: { findMany } }), { cible: 35 }, "moyen");
    const where = findMany.mock.calls[0][0].where;
    expect(where.resourceId).toBe("r1");
    expect(where.clockIn.gte.toISOString()).toBe("2026-12-14T05:00:00.000Z"); // lundi 0 h à Québec
    expect(r).toMatchObject({ genre: "progression", valeur: 42, cible: 35, ton: "attention" });
    expect(r.genre === "progression" && r.texte).toContain("au-delà de 40 h");
  });

  it("ma journée : seulement MES tâches du jour, regroupées par chantier, sans coordonnées du client", async () => {
    const p = { id: "p1", name: "Cuisine Gagnon", address: "12 rue A", city: "Lévis", heureArrivee: "07:00" };
    const findMany = vi.fn().mockResolvedValue([
      { nom: "Démolition", dateDebut: new Date("2026-12-18T00:00:00Z"), dateFin: new Date("2026-12-18T00:00:00Z"), projectId: "p1", project: p },
      { nom: "Plomberie", dateDebut: new Date("2026-12-17T00:00:00Z"), dateFin: new Date("2026-12-19T00:00:00Z"), projectId: "p1", project: p },
    ]);
    const r = await w("terrain.ma-journee").charger(ctx({ scheduleTask: { findMany } }), {}, "moyen");
    const arg = findMany.mock.calls[0][0];
    expect(arg.where.OR).toEqual([{ assignedToUserId: "u1" }, { assignments: { some: { resourceId: "r1" } } }]);
    expect(arg.where.dateDebut.lte.toISOString()).toBe("2026-12-18T00:00:00.000Z");
    expect(JSON.stringify(arg.select)).not.toMatch(/phone|email|client/i);
    expect(r).toEqual({
      genre: "liste",
      lignes: [{ titre: "Cuisine Gagnon", sous: "12 rue A, Lévis — Démolition ; Plomberie", valeur: "7 h 00", lien: "/m/rapport/p1" }],
      lien: "/m/jour",
      plus: undefined,
    });
  });

  it("jours sans accident : compte depuis le dernier accident du registre", async () => {
    const findFirst = vi.fn().mockResolvedValue({ date: new Date("2026-12-08T15:00:00Z") });
    const r = await w("terrain.jours-sans-accident").charger(ctx({ registreSst: { findFirst } }), {}, "petit");
    expect(findFirst.mock.calls[0][0].where).toEqual({ type: { in: ["ACCIDENT"] } });
    expect(r).toMatchObject({ genre: "chiffre", valeur: "10", libelle: "jours sans accident" });
  });

  it("imprévus : jamais le montant de l'avenant", async () => {
    const tache = { nom: "x", dateDebut: new Date("2026-12-18T00:00:00Z"), dateFin: new Date("2026-12-18T00:00:00Z"), projectId: "p1", project: { id: "p1", name: "P", address: null, city: null, heureArrivee: "07:00" } };
    const changeOrder = { findMany: vi.fn().mockResolvedValue([]) };
    await w("terrain.imprevus").charger(ctx({ scheduleTask: { findMany: vi.fn().mockResolvedValue([tache]) }, changeOrder }), {}, "moyen");
    expect(Object.keys(changeOrder.findMany.mock.calls[0][0].select)).not.toContain("montant");
  });
});
