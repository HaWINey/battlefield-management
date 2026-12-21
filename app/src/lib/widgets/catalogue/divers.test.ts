import { describe, expect, it, vi } from "vitest";
import type { PrismaClient, Role } from "@prisma/client";

// Lectures qui importent le client Prisma réel : simulées (le test ne touche jamais une base).
vi.mock("@/lib/rendement/lecture", () => ({ cohorte: vi.fn() }));
vi.mock("@/lib/messages/boite", () => ({ compterARepondre: vi.fn(async () => 2), lireBoite: vi.fn() }));
vi.mock("@/lib/messages/compte-autres", () => ({ compterAutresARepondre: vi.fn(async () => 1) }));
vi.mock("@/lib/acces/stockage", () => ({ OCTETS_PAR_GO: 1024 ** 3, regleStockage: vi.fn(async () => null) }));
vi.mock("@/lib/finances-privees/verrou", () => ({ outilBanquePrive: vi.fn(async (o: string) => o.startsWith("banque")) }));

import { WIDGETS_DIVERS } from "./divers";
import type { CtxWidget, DefinitionWidget } from "../types";

const w = (id: string): DefinitionWidget => {
  const x = WIDGETS_DIVERS.find((d) => d.id === id);
  if (!x) throw new Error(`widget ${id} absent`);
  return x;
};
const ctx = (db: unknown, p: Partial<CtxWidget> & { role?: Role } = {}): CtxWidget => ({
  db: db as PrismaClient,
  organizationId: "org1",
  utilisateur: { id: "u1", role: p.role ?? "ADMIN", nom: "Marie Tremblay", resourceId: null },
  maintenant: p.maintenant ?? new Date("2026-12-18T15:00:00Z"), // 10 h à Québec
  peutBanque: p.peutBanque ?? false,
});

describe("catalogue divers : définitions", () => {
  it("au moins 24 widgets, ids uniques et bien formés", () => {
    expect(WIDGETS_DIVERS.length).toBeGreaterThanOrEqual(24);
    const ids = WIDGETS_DIVERS.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z]+\.[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(ids).toContain("divers.raccourcis");
  });

  it("titre, description, rôles, tailles ; catégories du lot ; jamais SOUS_TRAITANT ni VENDEUR_PAP", () => {
    for (const d of WIDGETS_DIVERS) {
      expect(d.titre.trim(), d.id).not.toBe("");
      expect(d.description.trim(), d.id).not.toBe("");
      expect(d.roles.length, d.id).toBeGreaterThan(0);
      expect(d.tailles.length, d.id).toBeGreaterThan(0);
      expect(["marketing", "messages", "equipe", "systeme", "perso"], d.id).toContain(d.categorie);
      expect(d.roles, d.id).not.toContain("SOUS_TRAITANT");
      expect(d.roles, d.id).not.toContain("VENDEUR_PAP");
    }
  });

  it("système = SUPERADMIN / ADMIN seulement ; marketing jamais au terrain", () => {
    for (const d of WIDGETS_DIVERS.filter((x) => x.categorie === "systeme")) expect(d.roles.every((r) => r === "SUPERADMIN" || r === "ADMIN"), d.id).toBe(true);
    for (const d of WIDGETS_DIVERS.filter((x) => x.categorie === "marketing")) expect(d.roles, d.id).not.toContain("FIELD");
  });
});

describe("catalogue divers : chargeurs", () => {
  it("raccourcis : seulement des pages du menu permises au rôle, sans doublon", async () => {
    const d = w("divers.raccourcis");
    const r = await d.charger(ctx({}, { role: "FIELD" }), { page1: "/pointage", page2: "/comptabilite", page3: "/pointage", page4: "https://ailleurs.example" }, "moyen");
    expect(r).toEqual({ genre: "actions", boutons: [{ libelle: "Pointage", lien: "/pointage" }] });
    const vide = await d.charger(ctx({}, { role: "FIELD" }), { page1: "/comptabilite" }, "moyen");
    expect(vide.genre).toBe("vide");
  });

  it("compte à rebours en jours de Québec ; date invalide = vide", async () => {
    const d = w("perso.compte-a-rebours");
    const r = await d.charger(ctx({}), { titre: "Vacances", date: "2026-12-25" }, "petit");
    expect(r).toMatchObject({ genre: "chiffre", valeur: "7 j", libelle: "Vacances" });
    expect((await d.charger(ctx({}), { date: "demain" }, "petit")).genre).toBe("vide");
  });

  it("notifications : les miennes non lues, compte et liste", async () => {
    const count = vi.fn(async () => 4);
    const findMany = vi.fn(async () => [{ id: "n1", titre: "Nouveau lead", corps: null, href: "/leads/1", createdAt: new Date("2026-12-18T14:00:00Z") }]);
    const db = { notification: { count, findMany } };
    expect(await w("messages.notifications").charger(ctx(db), {}, "petit")).toMatchObject({ genre: "chiffre", valeur: "4" });
    expect(count).toHaveBeenCalledWith({ where: { userId: "u1", luLe: null } });
    const r = await w("messages.notifications").charger(ctx(db), { lignes: 5 }, "moyen");
    expect(r).toMatchObject({ genre: "liste", plus: 3, lignes: [{ titre: "Nouveau lead", lien: "/leads/1" }] });
  });

  it("dernier import bancaire : rien lu sans accès à la banque", async () => {
    const findMany = vi.fn(async () => [{ id: "b1", nom: "Compte courant", dernierImport: new Date("2026-12-10T12:00:00Z") }]);
    const db = { bankAccount: { findMany } };
    expect((await w("systeme.dernier-import-banque").charger(ctx(db), {}, "moyen")).genre).toBe("vide");
    expect(findMany).not.toHaveBeenCalled();
    const r = await w("systeme.dernier-import-banque").charger(ctx(db, { peutBanque: true }), {}, "moyen");
    expect(r).toMatchObject({ genre: "liste", lignes: [{ titre: "Compte courant", ton: "attention" }] });
  });

  it("approbations IA : les demandes de la banque cachées sans accès", async () => {
    const db = { actionEnAttente: { findMany: vi.fn(async () => [
      { id: "a1", outil: "banque_virement", creeeParNom: "Claude", createdAt: new Date("2026-12-18T14:00:00Z") },
      { id: "a2", outil: "action:devis.envoyer", creeeParNom: "Claude", createdAt: new Date("2026-12-18T14:30:00Z") },
    ]) } };
    const r = await w("messages.approbations-ia").charger(ctx(db, { role: "SUPERADMIN" }), {}, "moyen");
    expect(r).toMatchObject({ genre: "liste", lignes: [{ titre: "devis.envoyer" }] });
    expect((r as { lignes: unknown[] }).lignes).toHaveLength(1);
  });

  it("heures de l'équipe : somme par employé, quart en cours compris", async () => {
    const db = { timeClockEntry: { findMany: vi.fn(async () => [
      { resourceId: "r1", clockIn: new Date("2026-12-15T12:00:00Z"), clockOut: new Date("2026-12-15T20:00:00Z"), heuresTravaillees: 7.5, resource: { nom: "Luc Gagnon" } },
      { resourceId: "r1", clockIn: new Date("2026-12-18T13:00:00Z"), clockOut: null, heuresTravaillees: null, resource: { nom: "Luc Gagnon" } },
    ]) } };
    const r = await w("equipe.heures-semaine").charger(ctx(db), {}, "moyen");
    expect(r).toMatchObject({ genre: "liste", lignes: [{ titre: "Luc" }] });
    expect((r as { lignes: { valeur: string }[] }).lignes[0].valeur).toMatch(/^9,5/);
  });

  it("note épinglée : texte brut coupé à 280 caractères", async () => {
    const r = await w("perso.note").charger(ctx({}), { texte: "x".repeat(400) }, "moyen");
    expect(r.genre).toBe("texte");
    expect((r as { texte: string }).texte).toHaveLength(280);
  });
});
