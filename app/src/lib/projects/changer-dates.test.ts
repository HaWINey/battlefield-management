import { beforeEach, describe, expect, it, vi } from "vitest";

const db = {
  project: { findUnique: vi.fn(), update: vi.fn() },
  projectStart: { findUnique: vi.fn() },
};
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: vi.fn(async () => ({ db, orgId: "org" })) }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn(async () => undefined) }));
const changerDateDebut = vi.fn();
vi.mock("./regenerer", () => ({ changerDateDebut: (...a: unknown[]) => changerDateDebut(...a) }));
const glisserSansPlan = vi.fn();
vi.mock("./glisser-sans-plan", () => ({ glisserSansPlan: (...a: unknown[]) => glisserSansPlan(...a) }));
const demanderEnvoi = vi.fn();
vi.mock("./envoi-confirmation", () => ({ demanderEnvoi: (...a: unknown[]) => demanderEnvoi(...a) }));

import { changerDatesProjet, resumeGlissement } from "./changer-dates";

const par = { id: "u1", name: "L'admin" };
const projet = (status: string, debut: string | null = "2026-12-01", fin: string | null = "2026-12-10") => ({
  status,
  dateDebut: debut ? new Date(`${debut}T00:00:00.000Z`) : null,
  dateFin: fin ? new Date(`${fin}T00:00:00.000Z`) : null,
});
const ecrit = () => {
  const appels = db.project.update.mock.calls;
  const data = appels[appels.length - 1]?.[0]?.data as { dateDebut: Date | null; dateFin: Date | null };
  return { debut: data.dateDebut?.toISOString().slice(0, 10) ?? null, fin: data.dateFin?.toISOString().slice(0, 10) ?? null };
};

beforeEach(() => {
  vi.clearAllMocks();
  db.projectStart.findUnique.mockResolvedValue(null);
  glisserSansPlan.mockResolvedValue({ decalageJoursOuvrables: 5, fin: "2026-12-17", taches: 12, achats: 3, equipements: 0, todos: 1 });
});

describe("changer les dates d'un projet (une seule règle)", () => {
  it("avec un plan : le plan glisse et la fin est celle du plan ; une fin demandée différente est signalée", async () => {
    db.project.findUnique.mockResolvedValue(projet("PLANIFIE"));
    db.projectStart.findUnique.mockResolvedValue({ dateDebutPrevue: new Date("2026-12-01T00:00:00.000Z") });
    changerDateDebut.mockResolvedValue({ ok: true, decalageJoursOuvrables: 5, dateDebut: "2026-12-08", dateFin: "2026-12-19", taches: 12, achats: 3, todos: 2, equipements: 1, alertes: [] });
    const r = await changerDatesProjet("p1", { debut: "2026-12-08", fin: "2026-12-30" }, par);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(changerDateDebut).toHaveBeenCalledWith("p1", "2026-12-08", { userId: "u1" });
    expect(glisserSansPlan).not.toHaveBeenCalled();
    expect(r).toMatchObject({ avecPlan: true, dateDebut: "2026-12-08", dateFin: "2026-12-19", taches: 12 });
    expect(r.alertes.join(" ")).toContain("La fin suit le plan");
    expect(r.resume).toBe("Dates changées : 12 tâche(s), 3 achat(s), 1 équipement(s), 2 à-faire déplacé(s).");
  });

  it("sans plan : les travaux glissent et la fin les suit si elle n'est pas fournie", async () => {
    db.project.findUnique.mockResolvedValue(projet("PLANIFIE"));
    const r = await changerDatesProjet("p1", { debut: "2026-12-08" }, par);
    expect(glisserSansPlan).toHaveBeenCalledWith("p1", "2026-12-01", "2026-12-08", { userId: "u1" });
    expect(ecrit()).toEqual({ debut: "2026-12-08", fin: "2026-12-17" });
    expect(r.ok && r.dateFin).toBe("2026-12-17");
  });

  it("sans plan, fin fournie : elle est reprise telle quelle", async () => {
    db.project.findUnique.mockResolvedValue(projet("PLANIFIE"));
    await changerDatesProjet("p1", { debut: "2026-12-08", fin: "2026-12-31" }, par);
    expect(ecrit()).toEqual({ debut: "2026-12-08", fin: "2026-12-31" });
  });

  it("EN_COURS : glisse comme un projet planifié (avant : seulement PLANIFIÉ ou EN PAUSE depuis le formulaire)", async () => {
    db.project.findUnique.mockResolvedValue(projet("EN_COURS"));
    await changerDatesProjet("p1", { debut: "2026-12-08" }, par);
    expect(glisserSansPlan).toHaveBeenCalled();
  });

  it("TERMINÉ : dates écrites seulement, rien ne glisse, alerte", async () => {
    db.project.findUnique.mockResolvedValue(projet("TERMINE"));
    const r = await changerDatesProjet("p1", { debut: "2026-12-08" }, par);
    expect(glisserSansPlan).not.toHaveBeenCalled();
    expect(changerDateDebut).not.toHaveBeenCalled();
    expect(ecrit()).toEqual({ debut: "2026-12-08", fin: "2026-12-10" });
    expect(r.ok && r.alertes[0]).toContain("rien ne glisse");
  });

  it("fin seule changée avec un plan : la fin est écrite, le plan ne bouge pas", async () => {
    db.project.findUnique.mockResolvedValue(projet("PLANIFIE"));
    db.projectStart.findUnique.mockResolvedValue({ dateDebutPrevue: new Date("2026-12-01T00:00:00.000Z") });
    await changerDatesProjet("p1", { debut: "2026-12-01", fin: "2026-12-24" }, par);
    expect(changerDateDebut).not.toHaveBeenCalled();
    expect(ecrit()).toEqual({ debut: "2026-12-01", fin: "2026-12-24" });
  });

  it("avis au client : demande d'approbation avec un plan seulement", async () => {
    db.project.findUnique.mockResolvedValue(projet("PLANIFIE"));
    const sansPlan = await changerDatesProjet("p1", { debut: "2026-12-08", aviserClient: true }, par);
    expect(demanderEnvoi).not.toHaveBeenCalled();
    expect(sansPlan.ok && sansPlan.alertes.join(" ")).toContain("plan de démarrage");
    db.projectStart.findUnique.mockResolvedValue({ dateDebutPrevue: new Date("2026-12-01T00:00:00.000Z") });
    changerDateDebut.mockResolvedValue({ ok: true, decalageJoursOuvrables: 5, dateDebut: "2026-12-08", dateFin: "2026-12-19", taches: 1, achats: 0, todos: 0, equipements: 0, alertes: [] });
    demanderEnvoi.mockResolvedValue({ action_id: "a1" });
    const avecPlan = await changerDatesProjet("p1", { debut: "2026-12-08", aviserClient: true }, par);
    expect(demanderEnvoi).toHaveBeenCalledWith("p1", "date", { userId: "u1", nom: "L'admin" });
    expect(avecPlan.ok && avecPlan.approbation).toBe("a1");
  });

  it("refuse une date invalide ou une fin avant le début", async () => {
    expect(await changerDatesProjet("p1", { debut: "08/12/2026" }, par)).toEqual({ ok: false, error: "Date invalide (AAAA-MM-JJ attendu)." });
    expect(await changerDatesProjet("p1", { debut: "2026-12-08", fin: "2026-12-01" }, par)).toEqual({ ok: false, error: "La fin est avant le début." });
  });

  it("résumé vide", () => {
    expect(resumeGlissement({ taches: 0, achats: 0, equipements: 0, todos: 0 })).toBe("Dates changées.");
  });
});
