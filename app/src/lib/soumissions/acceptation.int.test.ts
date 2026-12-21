/**
 * L2A-26 — « Signée sur papier » (base JETABLE) : mêmes effets que la signature en ligne (devis ACCEPTE et signé, lead
 * « Gagné », tâche « signée »), aucun courriel si la case n'est pas cochée, double enregistrement refusé, soumission à
 * options refusée sans les options retenues (la liste des choix est renvoyée). Les sorties sont simulées.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

vi.mock("@/lib/notify-admin", () => ({
  texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`,
  estContactInterne: () => false, alerterBug: vi.fn(async () => undefined), notifyAdmin: vi.fn(async () => undefined),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/auth", () => ({ auth: async () => null, authBrut: async () => null, signIn: vi.fn(), signOut: vi.fn(), handlers: {}, majSession: vi.fn() }));
vi.mock("@/lib/gmail", async (orig) => ({ ...(await orig<typeof import("@/lib/gmail")>()), sendEmail: vi.fn(async () => undefined) }));
vi.mock("@/lib/marketing/meta-conversions", async (orig) => ({ ...(await orig<typeof import("@/lib/marketing/meta-conversions")>()), signalerClientGagne: vi.fn(async () => undefined) }));
// Démarrage de projet (module 16) hors du périmètre de ce test.
vi.mock("@/lib/projects/sans-soumission", async (orig) => ({ ...(await orig<typeof import("@/lib/projects/sans-soumission")>()), demarrageActif: vi.fn(async () => false) }));

import * as React from "react";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { sendEmail } from "@/lib/gmail";
import { accepterSurPapier } from "./acceptation";

(globalThis as { React?: typeof React }).React ??= React;

const ORG = ORG_OPERATEUR_ID;
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
const db = prismaPourOrg(prisma, ORG);
const s = Date.now().toString(36);
const ancienUpload = process.env.UPLOAD_DIR;
let dossier = "";
let user = { id: "", name: "L'admin Test" };
let clientId = "";
let leadId = "";
let quoteSimple = "";
let quoteOptions = "";
// Soumissions créées avant le plan 22 (contrat) : elles se signent sans contrat, comme en ligne.
const AVANT_PLAN_22 = new Date("2026-11-15T15:00:00Z");

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  dossier = await mkdtemp(path.join(tmpdir(), "papier-"));
  process.env.UPLOAD_DIR = dossier;
  user = { id: (await prisma.user.create({ data: { email: `papier-${s}@test.local`, name: "L'admin Test", passwordHash: "x", role: "ADMIN" } })).id, name: "L'admin Test" };
  clientId = (await db.client.create({ data: { organizationId: ORG, name: "Julie Papier", email: "julie@client.test" } as never })).id;
  leadId = (await db.lead.create({ data: { organizationId: ORG, title: `Lead papier ${s}`, stage: "SOUMISSION", clientId } as never })).id;
  quoteSimple = (await db.quote.create({
    data: {
      organizationId: ORG, numero: `SOU-PAP-${s}-1`, status: "ENVOYE", clientId, leadId, createdAt: AVANT_PLAN_22,
      sousTotal: new Prisma.Decimal(1000), tps: new Prisma.Decimal(50), tvq: new Prisma.Decimal(99.75), total: new Prisma.Decimal(1149.75),
      lignes: { create: [{ organizationId: ORG, description: "Pavé-uni de l'entrée", montant: new Prisma.Decimal(1000), prixUnitaire: new Prisma.Decimal(1000), ordre: 0 }] },
    } as never,
  })).id;
  quoteOptions = (await db.quote.create({
    data: {
      organizationId: ORG, numero: `SOU-PAP-${s}-2`, status: "ENVOYE", clientId, createdAt: AVANT_PLAN_22,
      sousTotal: new Prisma.Decimal(1000), tps: new Prisma.Decimal(50), tvq: new Prisma.Decimal(99.75), total: new Prisma.Decimal(1149.75),
      lignes: {
        create: [
          { organizationId: ORG, description: "Option 1 — Pavé standard", montant: new Prisma.Decimal(1000), prixUnitaire: new Prisma.Decimal(1000), ordre: 0, role: "CHOIX", groupe: "pave" },
          { organizationId: ORG, description: "Option 2 — Pavé haut de gamme", montant: new Prisma.Decimal(2000), prixUnitaire: new Prisma.Decimal(2000), ordre: 1, role: "CHOIX", groupe: "pave" },
        ],
      },
    } as never,
  })).id;
});

afterAll(async () => {
  await avecOrganisation(ORG, async () => {
    await db.todo.deleteMany({ where: { OR: [{ leadId }, { clientId }] } });
    await db.soumission.deleteMany({ where: { leadId } });
    await db.quote.deleteMany({ where: { id: { in: [quoteSimple, quoteOptions] } } });
    await db.lead.deleteMany({ where: { id: leadId } });
    await db.client.deleteMany({ where: { id: clientId } });
  });
  await prisma.user.deleteMany({ where: { id: user.id } });
  process.env.UPLOAD_DIR = ancienUpload;
  if (dossier) await rm(dossier, { recursive: true, force: true });
});

describe("Signée sur papier (L2A-26)", () => {
  it("mêmes effets que la signature en ligne, sans courriel quand la case n'est pas cochée", async () => {
    const r = await accepterSurPapier(user, quoteSimple, { nom: "Julie Papier", date: "2026-12-10", envoyerCourriel: false });
    expect(r).toMatchObject({ ok: true, id: quoteSimple });
    const q = await db.quote.findUniqueOrThrow({ where: { id: quoteSimple } });
    expect(q.status).toBe("ACCEPTE");
    expect(q.signedName).toBe("Julie Papier");
    expect(q.signedAt?.toISOString()).toBe("2026-12-10T17:00:00.000Z");
    const lead = await db.lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(lead.stage).toBe("GAGNE");
    expect(lead.engagementStatus).toBe("GAGNE");
    expect(await db.todo.count({ where: { leadId, titre: { contains: "SIGNÉE" } } })).toBe(1);
    expect(vi.mocked(sendEmail)).not.toHaveBeenCalled();
  });

  it("une 2e fois : refusée, rien ne change", async () => {
    const r = await accepterSurPapier(user, quoteSimple, { nom: "Autre nom" });
    expect(r.ok).toBe(false);
    expect((await db.quote.findUniqueOrThrow({ where: { id: quoteSimple } })).signedName).toBe("Julie Papier");
  });

  it("soumission à options : sans les options retenues, refusée avec la liste des choix ; avec, signée au bon montant", async () => {
    const r = await accepterSurPapier(user, quoteOptions, { nom: "Julie Papier" });
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.choix?.length).toBe(2);
    const ok = await accepterSurPapier(user, quoteOptions, { nom: "Julie Papier", optionIds: ["inexistant"] });
    expect(ok.ok).toBe(false);
    const lignes = await db.quoteLineItem.findMany({ where: { quoteId: quoteOptions }, orderBy: { ordre: "asc" } });
    const signe = await accepterSurPapier(user, quoteOptions, { nom: "Julie Papier", optionIds: [lignes[1].id] });
    expect(signe.ok).toBe(true);
    const q = await db.quote.findUniqueOrThrow({ where: { id: quoteOptions } });
    expect(Number(q.total)).toBeCloseTo(2299.5, 2);
    expect(q.signedOptions).toEqual([{ id: lignes[1].id, description: "Option 2 — Pavé haut de gamme", montant: 2000 }]);
  });
});
