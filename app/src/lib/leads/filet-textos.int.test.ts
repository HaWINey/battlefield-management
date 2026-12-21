import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Filet des textos du poll (L2B-42) — base JETABLE (scripts/tests-integration.sh ; RLS_APP=1 = crm_app).
 * Une seule requête : TOUS les leads dont le dernier message est entrant (2 min à 7 jours) sont rendus, sans plafond de 50.
 */
vi.mock("@/lib/orchestrator", () => ({ DELAI_FILET_MS: 2 * 60_000 }));

import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { candidatsFilet } from "./filet-textos";

const ORG = `org_filet_textos_${Date.now()}`;
const MAINTENANT = new Date("2031-03-10T15:00:00.000Z");
const MIN = 60_000;
const ilYa = (ms: number) => new Date(MAINTENANT.getTime() - ms);

const attendus: string[] = [];
const exclus: Record<string, string> = {};

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  await prisma.organization.create({ data: { id: ORG, nom: "Filet textos test" } });
  const db = prismaPourOrg(prisma, ORG);
  const lead = async (titre: string, data: Record<string, unknown> = {}) =>
    (await db.lead.create({ data: { organizationId: ORG, title: titre, chatGuid: `SMS;-;+1418555${titre.slice(-4)}`, ...data } as never })).id;
  const message = (leadId: string, direction: "INBOUND" | "OUTBOUND", createdAt: Date) =>
    db.leadMessage.create({ data: { organizationId: ORG, leadId, direction, body: "test", createdAt } });

  // 60 leads dont le dernier message est un texto entrant sans réponse depuis 5 min : tous doivent être rendus.
  for (let i = 0; i < 60; i++) {
    const id = await lead(`Lead ${String(1000 + i)}`);
    await message(id, "OUTBOUND", ilYa(30 * MIN));
    await message(id, "INBOUND", ilYa(5 * MIN - i * 1000));
    attendus.push(id);
  }
  // Exclus : déjà répondu, trop récent (webhook en cours), trop vieux, sans conversation, désabonné, perdu.
  const repondu = await lead("Repondu 2001");
  await message(repondu, "INBOUND", ilYa(10 * MIN));
  await message(repondu, "OUTBOUND", ilYa(9 * MIN));
  exclus[repondu] = "dernier message sortant";
  const recent = await lead("Recent 2002");
  await message(recent, "INBOUND", ilYa(30_000));
  exclus[recent] = "moins de 2 min";
  const vieux = await lead("Vieux 2003");
  await message(vieux, "INBOUND", ilYa(8 * 24 * 60 * MIN));
  exclus[vieux] = "plus de 7 jours";
  const sansGuid = await lead("SansGuid 2004", { chatGuid: null });
  await message(sansGuid, "INBOUND", ilYa(5 * MIN));
  exclus[sansGuid] = "sans chatGuid";
  const desabonne = await lead("Desabonne 2005", { optOut: true });
  await message(desabonne, "INBOUND", ilYa(5 * MIN));
  exclus[desabonne] = "optOut";
  const perdu = await lead("Perdu 2006", { engagementStatus: "PERDU" });
  await message(perdu, "INBOUND", ilYa(5 * MIN));
  exclus[perdu] = "PERDU";
}, 120_000);

afterAll(async () => {
  await prisma.organization.delete({ where: { id: ORG } }).catch(() => undefined);
  await prisma.$disconnect();
});

describe("filet des textos (candidatsFilet)", () => {
  it("60 leads sans réponse → tous examinés, les plus anciens d'abord", async () => {
    const r = await candidatsFilet(ORG, MAINTENANT);
    const ids = r.map((l) => l.id);
    expect(ids).toHaveLength(60);
    expect(new Set(ids)).toEqual(new Set(attendus));
    expect(ids[0]).toBe(attendus[0]);
    expect(r.every((l) => l.direction === "INBOUND")).toBe(true);
  });

  it("exclut déjà répondu, trop récent, trop vieux, sans conversation, désabonné et perdu", async () => {
    const ids = new Set((await candidatsFilet(ORG, MAINTENANT)).map((l) => l.id));
    for (const [id, raison] of Object.entries(exclus)) expect(ids.has(id), raison).toBe(false);
  });
});
