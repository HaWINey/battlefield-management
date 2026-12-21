/**
 * L2A-12 — prise de RDV commune (lib/leads/rdv.ts) sur une base JETABLE (scripts/tests-integration.sh ; RLS_APP=1 = crm_app).
 * Vrai verrou PostgreSQL (pg_advisory_xact_lock) : deux réservations simultanées du même créneau pour la même personne →
 * une seule réussit. Google et les créneaux libres sont simulés (aucun réseau).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ createCalendarEvent: vi.fn(async () => "g-test") }));
vi.mock("@/lib/gmail", async (orig) => ({ ...(await orig<typeof import("@/lib/gmail")>()), createCalendarEvent: h.createCalendarEvent, updateCalendarEvent: vi.fn() }));
// Créneau toujours libre selon les règles : seul le contrôle de chevauchement DANS la transaction départage.
vi.mock("@/lib/availability", async (orig) => ({
  ...(await orig<typeof import("@/lib/availability")>()),
  proposeSlots: vi.fn(async (o: { from: Date; dureeMin: number }) => {
    const debut = new Date(o.from.getTime() + (o.dureeMin + 1) * 60_000);
    return [{ start: debut, end: new Date(debut.getTime() + o.dureeMin * 60_000) }];
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { prendreRdv } from "./rdv";

const ORG = "org_principale";
const db = prismaPourOrg(prisma, ORG);
const QUAND = new Date("2031-03-12T19:00:00.000Z");
const ACTEUR = { par: "test L2A-12" };

async function lead(titre: string, stage: "NOUVEAU" | "PERDU" | "SOUMISSION" = "NOUVEAU") {
  return (await db.lead.create({ data: { organizationId: ORG, title: titre, stage, ...(stage === "PERDU" ? { perduRaison: "PRIX", perduNote: "trop cher", perduLe: new Date() } : {}) } })).id;
}

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  await prismaPlateforme.organization.upsert({ where: { id: ORG }, update: {}, create: { id: ORG, nom: "Exemple (test)", estOperateur: true } });
}, 120_000);

afterAll(() => prisma.$disconnect());

describe("L2A-12 — prendreRdv (base réelle)", () => {
  it("prise simple : rendez-vous, étape, rappels, relance « nouveau lead » annulée", async () => {
    const id = await lead("RDV simple L2A-12");
    await db.scheduledJob.create({ data: { organizationId: ORG, type: "SUIVI_LEAD", runAt: new Date(Date.now() + 86_400_000), status: "PENDING", payload: { leadId: id } } });
    const r = await avecOrganisation(ORG, () => prendreRdv({ leadId: id, quand: QUAND, type: "appel", source: "claude", acteur: ACTEUR, creneau: "exiger_libre", siDejaUnRdv: "refuser" }));
    expect(r.ok).toBe(true);
    const appts = await db.appointment.findMany({ where: { leadId: id } });
    expect(appts).toHaveLength(1);
    expect(appts[0]).toMatchObject({ type: "Appel", statut: "CONFIRME", dureeMin: 15, googleEventId: "g-test" });
    const l = await db.lead.findUniqueOrThrow({ where: { id } });
    expect(l.stage).toBe("RDV_BOOKE");
    expect(l.rdvAt?.toISOString()).toBe(QUAND.toISOString());
    const jobs = await db.scheduledJob.findMany({ where: { payload: { path: ["leadId"], equals: id } } });
    expect(jobs.filter((j) => j.type === "RAPPEL_RDV" && j.status === "PENDING").length).toBeGreaterThan(0);
    expect(jobs.find((j) => j.type === "SUIVI_LEAD")?.status).toBe("CANCELLED");
  });

  it("lead « Perdu » → « RDV booké », raison effacée ; lead en soumission → étape inchangée", async () => {
    const perdu = await lead("RDV perdu L2A-12", "PERDU");
    await avecOrganisation(ORG, () => prendreRdv({ leadId: perdu, quand: new Date(QUAND.getTime() + 86_400_000), type: "visite", source: "fiche", acteur: ACTEUR, creneau: "ignorer", siDejaUnRdv: "refuser" }));
    expect(await db.lead.findUniqueOrThrow({ where: { id: perdu } })).toMatchObject({ stage: "RDV_BOOKE", perduRaison: null, perduNote: null });
    const soum = await lead("RDV soumission L2A-12", "SOUMISSION");
    await avecOrganisation(ORG, () => prendreRdv({ leadId: soum, quand: new Date(QUAND.getTime() + 2 * 86_400_000), type: "visite", source: "porte_a_porte", acteur: ACTEUR, creneau: "ignorer", siDejaUnRdv: "refuser" }));
    expect((await db.lead.findUniqueOrThrow({ where: { id: soum } })).stage).toBe("SOUMISSION");
  });

  it("date passée refusée ; deuxième RDV du même lead refusé ou déplacé (un seul confirmé)", async () => {
    const id = await lead("RDV unique L2A-12");
    const passe = await avecOrganisation(ORG, () => prendreRdv({ leadId: id, quand: new Date(Date.now() - 2 * 86_400_000), type: "appel", source: "fiche", acteur: ACTEUR, creneau: "ignorer", siDejaUnRdv: "refuser" }));
    expect(passe).toMatchObject({ ok: false, code: "DATE_INVALIDE" });
    const q1 = new Date(QUAND.getTime() + 3 * 86_400_000);
    const q2 = new Date(QUAND.getTime() + 4 * 86_400_000);
    await avecOrganisation(ORG, () => prendreRdv({ leadId: id, quand: q1, type: "appel", source: "fiche", acteur: ACTEUR, creneau: "ignorer", siDejaUnRdv: "refuser" }));
    const refuse = await avecOrganisation(ORG, () => prendreRdv({ leadId: id, quand: q2, type: "appel", source: "fiche", acteur: ACTEUR, creneau: "ignorer", siDejaUnRdv: "refuser" }));
    expect(refuse).toMatchObject({ ok: false, code: "DEJA_UN_RDV" });
    const deplace = await avecOrganisation(ORG, () => prendreRdv({ leadId: id, quand: q2, type: "appel", source: "fiche", acteur: ACTEUR, creneau: "ignorer", siDejaUnRdv: "deplacer" }));
    expect(deplace).toMatchObject({ ok: true, deplace: true });
    const confirmes = await db.appointment.findMany({ where: { leadId: id, statut: "CONFIRME" } });
    expect(confirmes.map((a) => a.dateHeure.toISOString())).toEqual([q2.toISOString()]);
  });

  it("deux réservations simultanées du même créneau (même personne) : une seule réussit", async () => {
    const a = await lead("Course A L2A-12");
    const b = await lead("Course B L2A-12");
    const quand = new Date(QUAND.getTime() + 10 * 86_400_000);
    const [ra, rb] = await Promise.all(
      [a, b].map((leadId) => avecOrganisation(ORG, () => prendreRdv({ leadId, quand, type: "visite", source: "en_ligne", acteur: ACTEUR, creneau: "exiger_libre", siDejaUnRdv: "refuser" }))),
    );
    expect([ra.ok, rb.ok].filter(Boolean)).toHaveLength(1);
    expect([ra, rb].find((r) => !r.ok)).toMatchObject({ code: "CRENEAU_PRIS" });
    expect(await db.appointment.count({ where: { leadId: { in: [a, b] }, statut: "CONFIRME" } })).toBe(1);
  });

  it("Google en panne : le RDV est pris quand même", async () => {
    h.createCalendarEvent.mockRejectedValueOnce(new Error("Google indisponible"));
    const id = await lead("RDV sans Google L2A-12");
    const r = await avecOrganisation(ORG, () => prendreRdv({ leadId: id, quand: new Date(QUAND.getTime() + 20 * 86_400_000), type: "appel", source: "claude", acteur: ACTEUR, creneau: "ignorer", siDejaUnRdv: "refuser" }));
    expect(r.ok).toBe(true);
    expect(await db.appointment.count({ where: { leadId: id, statut: "CONFIRME" } })).toBe(1);
  });
});
