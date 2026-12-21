import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: vi.fn() }));

import { MESSAGE_PLAN_DE_DEMARRAGE, memeClient, refusChangerProjet, type EntreeRegles } from "./changer-projet-regles";
import { MESSAGE_CHANGER_PROJET, MESSAGE_SOUMISSION_SIGNEE, refusModificationSignee } from "./gel";

const base = (o: Partial<EntreeRegles> = {}): EntreeRegles => ({
  quote: { id: "q2", numero: "SOU-2026-0200", projectId: "pA", clientId: "c1", leadId: "l1", leadClientId: "c1" },
  cible: { id: "pB", name: "Cuisine Fictif", clientId: "c1", leadId: "l1", archivedAt: null },
  quoteIdDuPlanDepart: "q1",
  facturesComptabilisees: [],
  liensGanttCroises: 0,
  heuresPointees: 0,
  achatsLies: 0,
  ...o,
});

describe("devis.changerProjet — règles", () => {
  it("soumission ajoutée au plan, même client, autre projet : permis", () => {
    expect(refusChangerProjet(base())).toBeNull();
  });

  it("brouillon sans projet du même client : permis", () => {
    expect(refusChangerProjet(base({ quote: { ...base().quote, projectId: null }, quoteIdDuPlanDepart: null }))).toBeNull();
  });

  it("projet introuvable (ou d'une autre entreprise)", () => {
    expect(refusChangerProjet(base({ cible: null }))).toBe("Projet introuvable.");
  });

  it("même projet : refus", () => {
    expect(refusChangerProjet(base({ cible: { ...base().cible!, id: "pA" } }))).toMatch(/déjà dans le projet/);
  });

  it("autre client : refus", () => {
    expect(refusChangerProjet(base({ cible: { ...base().cible!, clientId: "c2" } }))).toMatch(/même client/);
  });

  it("projet archivé : refus", () => {
    expect(refusChangerProjet(base({ cible: { ...base().cible!, archivedAt: new Date() } }))).toMatch(/archivé/);
  });

  it("décision 3 : la soumission du plan de démarrage renvoie à la fusion de projets", () => {
    const r = refusChangerProjet(base({ quoteIdDuPlanDepart: "q2" }));
    expect(r).toBe(MESSAGE_PLAN_DE_DEMARRAGE("SOU-2026-0200"));
    expect(r).toMatch(/fusion de projets/);
  });

  it("décision 1 : facture comptabilisée = refus qui nomme la facture", () => {
    const r = refusChangerProjet(base({ facturesComptabilisees: ["FAC-0042"] }));
    expect(r).toMatch(/FAC-0042/);
    expect(r).toMatch(/Rien n'a été changé/);
  });

  it("liens de Gantt croisés, heures pointées, achats liés : refus", () => {
    expect(refusChangerProjet(base({ liensGanttCroises: 1 }))).toMatch(/Gantt/);
    expect(refusChangerProjet(base({ heuresPointees: 3 }))).toMatch(/heures/);
    expect(refusChangerProjet(base({ achatsLies: 2 }))).toMatch(/liste d'achat/);
  });

  it("même client : client de la soumission, sinon celui de son lead, sinon même lead", () => {
    const p = { clientId: "c1", leadId: "l1" };
    expect(memeClient({ clientId: "c1", leadId: null, leadClientId: null }, p)).toBe(true);
    expect(memeClient({ clientId: null, leadId: "l9", leadClientId: "c1" }, p)).toBe(true);
    expect(memeClient({ clientId: null, leadId: "l1", leadClientId: null }, p)).toBe(true);
    expect(memeClient({ clientId: null, leadId: "l9", leadClientId: null }, p)).toBe(false);
    // Clients contradictoires : le lead commun ne suffit pas.
    expect(memeClient({ clientId: "c2", leadId: "l1", leadClientId: "c2" }, p)).toBe(false);
  });
});

describe("updateQuote sur une soumission signée : message", () => {
  const avant = {
    signedAt: new Date("2026-12-10T15:00:00Z"),
    clientId: "c1",
    leadId: "l1",
    projectId: "pA",
    status: "ACCEPTE",
    dateValidite: new Date("2027-01-15T00:00:00.000Z"),
    notes: "Note",
    lignes: [
      { description: "Option 1 — Pavé", quantite: "1", prixUnitaire: "4000", ordre: 0 },
      { description: "Option 2 — Muret", quantite: 2, prixUnitaire: 500, ordre: 1 },
    ],
  };
  const memes = () => ({
    clientId: "c1",
    leadId: "l1",
    projectId: "pA",
    status: "ACCEPTE",
    dateValidite: "2027-01-15",
    notes: "Note",
    lines: [
      { description: "Option 1 — Pavé", quantite: 1, prixUnitaire: 4000 },
      { description: "Option 2 — Muret", quantite: 2, prixUnitaire: 500 },
    ],
  });

  it("non signée : aucun refus", () => {
    expect(refusModificationSignee({ ...avant, signedAt: null }, { ...memes(), projectId: "pB" })).toBeNull();
  });

  it("SEUL projectId change : renvoie à devis.changerProjet", () => {
    expect(refusModificationSignee(avant, { ...memes(), projectId: "pB" })).toBe(MESSAGE_CHANGER_PROJET);
    expect(MESSAGE_CHANGER_PROJET).toMatch(/devis\.changerProjet/);
  });

  it("projet ET autre chose (ligne, notes) : message du gel inchangé", () => {
    const l = memes();
    l.lines[0].prixUnitaire = 3900;
    expect(refusModificationSignee(avant, { ...l, projectId: "pB" })).toBe(MESSAGE_SOUMISSION_SIGNEE);
    expect(refusModificationSignee(avant, { ...memes(), projectId: "pB", notes: "Autre" })).toBe(MESSAGE_SOUMISSION_SIGNEE);
  });

  it("rien ou autre chose que le projet : message du gel inchangé", () => {
    expect(refusModificationSignee(avant, memes())).toBe(MESSAGE_SOUMISSION_SIGNEE);
    expect(refusModificationSignee(avant, { ...memes(), dateValidite: "2027-02-01" })).toBe(MESSAGE_SOUMISSION_SIGNEE);
  });
});
