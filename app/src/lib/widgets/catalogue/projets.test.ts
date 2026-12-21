import { describe, expect, it, vi } from "vitest";
import type { PrismaClient, Role } from "@prisma/client";
import type { CtxWidget, DefinitionWidget } from "../types";
import { WIDGETS_PROJETS, projetsVisibles, nbLignes, LIEN_PROJETS_ROUGES } from "./projets";

vi.mock("@/lib/projects/sante", () => ({
  santesProjets: vi.fn(async () => new Map([
    ["p1", { projectId: "p1", nom: "Cuisine Tremblay", niveau: "rouge", raisons: ["fin prévue dépassée de 3 jours"] }],
    ["p2", { projectId: "p2", nom: "Salle de bain Roy", niveau: "vert", raisons: [] }],
    ["p3", { projectId: "p3", nom: "Sous-sol Côté", niveau: "jaune", raisons: ["tâche en retard"] }],
  ])),
}));



const w = (id: string): DefinitionWidget => {
  const d = WIDGETS_PROJETS.find((x) => x.id === id);
  if (!d) throw new Error(`widget absent : ${id}`);
  return d;
};
/** Table simulée : rend toujours les mêmes lignes (le filtre est vérifié à part sur les arguments). */
const table = (rows: unknown[] = []) => ({
  findMany: vi.fn(async () => rows),
  findFirst: vi.fn(async () => rows[0] ?? null),
  count: vi.fn(async () => rows.length),
  groupBy: vi.fn(async () => rows),
});
function ctx(role: Role, tables: Record<string, ReturnType<typeof table>> = {}): CtxWidget {
  return {
    db: new Proxy({}, { get: (_, k: string) => tables[k] ?? table() }) as unknown as PrismaClient,
    organizationId: "org1",
    utilisateur: { id: "u1", role, nom: "Test", resourceId: null },
    maintenant: new Date("2026-12-18T15:00:00Z"),
    peutBanque: false,
  };
}

describe("catalogue des widgets projets", () => {
  it("au moins 22 widgets, ids uniques et bien formés, champs requis", () => {
    expect(WIDGETS_PROJETS.length).toBeGreaterThanOrEqual(22);
    const ids = WIDGETS_PROJETS.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const d of WIDGETS_PROJETS) {
      expect(d.id).toMatch(/^projets\.[a-z0-9-]+$/);
      expect(d.categorie).toBe("projets");
      expect(d.titre.length).toBeGreaterThan(3);
      expect(d.description.length).toBeGreaterThan(10);
      expect(d.icone).toBeTruthy();
      expect(d.roles.length).toBeGreaterThan(0);
      expect(d.tailles.length).toBeGreaterThanOrEqual(2);
      expect(d.roles).not.toContain("SOUS_TRAITANT");
      expect(d.roles).not.toContain("VENDEUR_PAP");
    }
  });

  it("les widgets avec de l'argent ne sont jamais au terrain", () => {
    for (const id of ["projets.en-rouge", "projets.sante", "projets.marge-epingle", "projets.depots-a-recevoir", "projets.a-facturer", "projets.bons-ouverts", "projets.avenants-a-signer", "projets.demarrage-a-faire"]) {
      expect(w(id).roles).not.toContain("FIELD");
    }
    expect(w("projets.en-rouge").roles).toEqual(expect.arrayContaining(["ADMIN", "OFFICE", "COMPTABLE"]));
    expect(w("projets.garanties-expirent").roles).toEqual(["SUPERADMIN", "ADMIN", "OFFICE"]);
  });

  it("projets visibles : chargé de projet = les siens, terrain = ses tâches, bureau = tous", () => {
    expect(projetsVisibles(ctx("CHARGE_PROJET"))).toEqual({ responsableId: "u1" });
    expect(projetsVisibles(ctx("ADMIN"))).toEqual({});
    expect(JSON.stringify(projetsVisibles(ctx("FIELD")))).toContain("assignedToUserId");
  });

  it("nbLignes est borné", () => {
    expect(nbLignes({ lignes: 50 }, "grand")).toBe(12);
    expect(nbLignes({ lignes: 8 }, "petit")).toBe(3);
    expect(nbLignes({}, "moyen")).toBe(6);
  });
});

describe("chargeurs", () => {
  it("projets.en-rouge : liste des rouges avec la raison, chiffre en petit", async () => {
    const d = await w("projets.en-rouge").charger(ctx("ADMIN"), {}, "moyen");
    expect(d).toMatchObject({ genre: "liste", lien: LIEN_PROJETS_ROUGES, lignes: [{ titre: "Cuisine Tremblay", sous: "fin prévue dépassée de 3 jours", ton: "alerte", lien: "/projets/p1" }] });
    expect(LIEN_PROJETS_ROUGES).toBe("/projets?filtre=rouge&tri=sante");
    expect(await w("projets.en-rouge").charger(ctx("ADMIN"), {}, "petit")).toMatchObject({ genre: "chiffre", valeur: "1" });
  });

  it("projets.sante : répartition vert / jaune / rouge", async () => {
    const d = await w("projets.sante").charger(ctx("COMPTABLE"), {}, "moyen");
    expect(d).toMatchObject({ genre: "repartition", parts: [{ etiquette: "Vert", valeur: 1 }, { etiquette: "Jaune", valeur: 1 }, { etiquette: "Rouge", valeur: 1 }] });
  });

  it("projets.avenants-a-signer : montant pour le bureau, jamais pour le chargé de projet", async () => {
    const rangs = [{ numero: "AV-1", description: "Prise de plus", montant: 1250, envoyeLe: new Date("2026-12-15T15:00:00Z"), projectId: "p1", project: { numero: "P-12", name: "Cuisine" } }];
    const bureau = await w("projets.avenants-a-signer").charger(ctx("OFFICE", { changeOrder: table(rangs) }), {}, "moyen");
    expect(bureau.genre === "liste" && bureau.lignes[0].valeur).toMatch(/1\s?250/);
    const charge = ctx("CHARGE_PROJET", { changeOrder: table(rangs) });
    const d = await w("projets.avenants-a-signer").charger(charge, {}, "moyen");
    expect(d.genre === "liste" && d.lignes[0].valeur).toBe("3 j");
    const arg = (charge.db as unknown as { changeOrder: ReturnType<typeof table> }).changeOrder.findMany.mock.calls[0] as unknown[];
    expect(JSON.stringify(arg[0])).toContain("\"responsableId\":\"u1\"");
  });

  it("projets.service-ouvert : prénom et ville seulement", async () => {
    const rangs = [{ numero: "SAV-2026-0001", titre: "Joint qui coule", statut: "NOUVELLE", garantie: "SOUS_GARANTIE", visiteLe: null, client: { name: "Julie Tremblay", city: "Lévis" } }];
    const d = await w("projets.service-ouvert").charger(ctx("ADMIN", { demandeService: table(rangs) }), {}, "grand");
    expect(d.genre).toBe("liste");
    const texte = JSON.stringify(d);
    expect(texte).toContain("Julie · Lévis");
    expect(texte).not.toContain("Tremblay");
  });

  it("projets.epingle : demande un projet, puis avancement et prochaine tâche", async () => {
    expect((await w("projets.epingle").charger(ctx("FIELD"), {}, "moyen")).genre).toBe("vide");
    const c = ctx("FIELD", {
      project: table([{ id: "p1", numero: "P-12", name: "Cuisine", status: "EN_COURS" }]),
      scheduleTask: table([
        { nom: "Démolition", progression: 100, termineeLe: new Date(), dateDebut: new Date("2026-12-15T00:00:00Z") },
        { nom: "Plomberie", progression: 0, termineeLe: null, dateDebut: new Date("2026-12-19T00:00:00Z") },
      ]),
      todo: table([{}, {}]),
    });
    const d = await w("projets.epingle").charger(c, { projet: "P-12" }, "moyen");
    expect(d).toMatchObject({ genre: "progression", valeur: 50, cible: 100, libelle: "P-12 · Cuisine", lien: "/m/jour" });
    expect(d.genre === "progression" && d.texte).toContain("Prochaine : Plomberie");
    expect(JSON.stringify(d)).not.toContain("$");
  });
});
