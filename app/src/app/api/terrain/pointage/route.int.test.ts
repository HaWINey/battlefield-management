import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Lot 5 (L5-04) — pointage par la file hors ligne, sur base JETABLE (scripts/tests-integration.sh) :
 * deux entrées simultanées = un seul quart ouvert (verrou par employé) ; idClient renvoyé = même pointage ;
 * sortie arrivée avant son entrée = « attendre », puis acceptée ; geste de 3 jours = à confirmer, non approuvé.
 */
const orgActive = vi.hoisted(() => ({ id: "org_principale" }));
vi.mock("@/lib/organisation/contexte", async (orig) => ({ ...(await orig<typeof import("@/lib/organisation/contexte")>()), getOrgId: async () => orgActive.id }));

import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { NOTE_A_CONFIRMER } from "@/lib/timeclock/gestes";
import { employeDuCompte, enregistrerGestes } from "./enregistrer";

const A = "org_principale";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let empId = "";
const db = () => prismaPourOrg(prisma, A);

/** Un employé neuf par scénario (aucun quart précédent qui fausserait la cohérence des heures). */
async function nouvelEmploye(n: number): Promise<string> {
  const u = await prisma.user.create({ data: { name: `Jo Terrain ${n}`, email: `jo-pointage-hl-${n}@test.local`, passwordHash: "x", role: "FIELD" } });
  await prisma.membership.create({ data: { userId: u.id, organizationId: A, role: "FIELD" } });
  return (await employeDuCompte(A, { id: u.id, name: u.name }))!.id;
}

beforeAll(async () => {
  empId = await nouvelEmploye(1);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("POST /api/terrain/pointage (enregistrerGestes)", () => {
  it("deux entrées simultanées → un seul quart ouvert", async () => {
    const faitLe = new Date().toISOString();
    const [r1, r2] = await Promise.all([
      enregistrerGestes(A, empId, [{ idClient: uuid(1), type: "ENTREE", faitLe }]),
      enregistrerGestes(A, empId, [{ idClient: uuid(2), type: "ENTREE", faitLe }]),
    ]);
    expect([r1[0].ok, r2[0].ok].filter(Boolean)).toHaveLength(1);
    expect(await db().timeClockEntry.count({ where: { resourceId: empId, clockOut: null } })).toBe(1);
  });

  it("idClient renvoyé = le même pointage, jamais un 2e", async () => {
    const ouverte = await db().timeClockEntry.findFirstOrThrow({ where: { resourceId: empId, clockOut: null } });
    const r = await enregistrerGestes(A, empId, [{ idClient: ouverte.idClient!, type: "ENTREE", faitLe: new Date().toISOString() }]);
    expect(r[0]).toMatchObject({ ok: true, deja: true, entreeId: ouverte.id });
    const s1 = await enregistrerGestes(A, empId, [{ idClient: uuid(3), type: "SORTIE", faitLe: new Date().toISOString() }]);
    const s2 = await enregistrerGestes(A, empId, [{ idClient: uuid(3), type: "SORTIE", faitLe: new Date().toISOString() }]);
    expect(s1[0]).toMatchObject({ ok: true, deja: false, entreeId: ouverte.id });
    expect(s2[0]).toMatchObject({ ok: true, deja: true, entreeId: ouverte.id });
    expect(await db().timeClockEntry.count({ where: { resourceId: empId, clockOut: null } })).toBe(0);
  });

  it("sortie avant son entrée : attendre, puis acceptée au 2e vidage avec l'heure du téléphone", async () => {
    empId = await nouvelEmploye(2);
    const recu = new Date();
    const entree = { idClient: uuid(10), type: "ENTREE", faitLe: new Date(recu.getTime() - 3 * 3_600_000).toISOString(), envoyeLe: recu.toISOString() };
    const sortie = { idClient: uuid(11), type: "SORTIE", faitLe: new Date(recu.getTime() - 60_000).toISOString(), envoyeLe: recu.toISOString(), entreeIdClient: uuid(10) };
    const [premier] = await enregistrerGestes(A, empId, [sortie], recu);
    expect(premier).toMatchObject({ ok: false, attendre: true });
    const r = await enregistrerGestes(A, empId, [entree, sortie], recu);
    expect(r.map((x) => x.ok)).toEqual([true, true]);
    const e = await db().timeClockEntry.findFirstOrThrow({ where: { idClient: uuid(10) } });
    expect(e.clockIn.toISOString()).toBe(entree.faitLe);
    expect(e.horsLigne).toBe(true);
    expect(e.idClientSortie).toBe(uuid(11));
    expect(Number(e.heuresTravaillees)).toBeCloseTo(2.98, 1);
  });

  it("geste reçu 3 jours après = à confirmer, non approuvé", async () => {
    empId = await nouvelEmploye(3);
    const recu = new Date();
    const vieux = new Date(recu.getTime() - 72 * 3_600_000).toISOString();
    const [r] = await enregistrerGestes(A, empId, [{ idClient: uuid(20), type: "ENTREE", faitLe: vieux, envoyeLe: recu.toISOString() }], recu);
    expect(r).toMatchObject({ ok: true, aConfirmer: true });
    const e = await db().timeClockEntry.findFirstOrThrow({ where: { idClient: uuid(20) } });
    expect(e.approved).toBe(false);
    expect(e.note).toContain(NOTE_A_CONFIRMER);
  });

  it("un geste qui nomme un autre employé est refusé", async () => {
    const [r] = await enregistrerGestes(A, empId, [{ idClient: uuid(30), type: "ENTREE", faitLe: new Date().toISOString(), resourceId: "quelquun" }]);
    expect(r).toMatchObject({ ok: false });
  });
});
