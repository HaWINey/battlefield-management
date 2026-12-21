/**
 * Lot 5 (L5-02) — /api/upload reconnaît un envoi déjà reçu par sa clé d'idempotence (idClient du téléphone).
 * Base JETABLE (scripts/tests-integration.sh ; aussi en `RLS_APP=1`), stockage local dans un dossier temporaire.
 *   - même idClient deux fois = UN document, fichier écrit une seule fois ;
 *   - même idClient d'un autre employé = refus 409 ;
 *   - même idClient dans deux organisations = deux documents (clé unique PAR organisation) ;
 *   - idClient mal formé = 400 ; sans idClient = comportement d'avant (un document par envoi).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: session.userId, role: "ADMIN" } }), authBrut: async () => null }));

import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { POST } from "./route";

const A = "org_principale";
const B = "org_test_upload_idclient";
const PREFIXE = `l502-${Date.now().toString(36)}`;
let dossier: string;
const ancien = process.env.UPLOAD_DIR;
let jo = "";
let lea = "";

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  dossier = await mkdtemp(path.join(tmpdir(), "l502-upload-"));
  process.env.UPLOAD_DIR = dossier;
  await prisma.organization.upsert({ where: { id: B }, update: {}, create: { id: B, nom: "Entreprise de test de l'idempotence" } });
  jo = (await prisma.user.create({ data: { name: "Jo Terrain", email: `${PREFIXE}-jo@test.local`, passwordHash: "x", role: "ADMIN" } })).id;
  lea = (await prisma.user.create({ data: { name: "Léa Terrain", email: `${PREFIXE}-lea@test.local`, passwordHash: "x", role: "ADMIN" } })).id;
});

afterAll(async () => {
  process.env.UPLOAD_DIR = ancien;
  await rm(dossier, { recursive: true, force: true });
  for (const org of [A, B]) await prismaPourOrg(prisma, org).document.deleteMany({ where: { nom: { startsWith: PREFIXE } } });
  await prisma.user.deleteMany({ where: { id: { in: [jo, lea] } } });
  await prisma.organization.deleteMany({ where: { id: B } });
  await prisma.$disconnect();
});

async function envoyer(org: string, userId: string, nom: string, idClient?: string) {
  session.userId = userId;
  const fd = new FormData();
  fd.append("file", new File([`contenu de ${nom}`], nom, { type: "text/plain" }));
  if (idClient !== undefined) fd.append("idClient", idClient);
  const res = await avecOrganisation(org, () => POST(new Request("http://local/api/upload", { method: "POST", body: fd })));
  return { status: res.status, corps: (await res.json()) as { ok?: boolean; id?: string; deja?: boolean; error?: string } };
}

const docsDe = (org: string, idClient: string) => prismaPourOrg(prisma, org).document.findMany({ where: { idClient } });
const fichiers = async () => (await readdir(dossier, { recursive: true })).filter((n) => n.endsWith(".txt"));

describe("L5-02 — /api/upload et idClient", () => {
  it("même idClient deux fois : un seul document, fichier écrit une seule fois", async () => {
    const cle = randomUUID();
    const avant = (await fichiers()).length;
    const r1 = await envoyer(A, jo, `${PREFIXE}-a.txt`, cle);
    const r2 = await envoyer(A, jo, `${PREFIXE}-a.txt`, cle);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r2.corps.deja).toBe(true);
    expect(r2.corps.id).toBe(r1.corps.id);
    expect(await docsDe(A, cle)).toHaveLength(1);
    expect((await fichiers()).length).toBe(avant + 1);
  });

  it("idClient d'un autre employé : refus 409, rien de créé", async () => {
    const cle = randomUUID();
    expect((await envoyer(A, jo, `${PREFIXE}-b.txt`, cle)).status).toBe(200);
    const r = await envoyer(A, lea, `${PREFIXE}-b.txt`, cle);
    expect(r.status).toBe(409);
    expect(await docsDe(A, cle)).toHaveLength(1);
  });

  it("même idClient dans deux organisations : deux documents", async () => {
    const cle = randomUUID();
    const ra = await envoyer(A, jo, `${PREFIXE}-c.txt`, cle);
    const rb = await envoyer(B, jo, `${PREFIXE}-c.txt`, cle);
    expect(ra.status).toBe(200);
    expect(rb.status).toBe(200);
    expect(rb.corps.deja).toBeUndefined();
    expect(rb.corps.id).not.toBe(ra.corps.id);
    expect(await docsDe(A, cle)).toHaveLength(1);
    expect(await docsDe(B, cle)).toHaveLength(1);
  });

  it("idClient mal formé : 400 ; sans idClient : un document par envoi (comme avant)", async () => {
    expect((await envoyer(A, jo, `${PREFIXE}-d.txt`, "a/b")).status).toBe(400);
    const r1 = await envoyer(A, jo, `${PREFIXE}-e.txt`);
    const r2 = await envoyer(A, jo, `${PREFIXE}-e.txt`);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r2.corps.id).not.toBe(r1.corps.id);
  });
});
