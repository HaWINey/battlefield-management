import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/exif", () => ({ extractTakenAt: vi.fn(async () => null) }));
vi.mock("@/lib/securite/acces-projet", () => ({ envoiFichierPermis: vi.fn(async () => true) }));
// Seul le dossier de travail local sert ici (réception des octets) : le stockage lui-même n'est pas touché.
vi.mock("@/lib/storage", () => ({
  dossierDeTravail: async (nom: string) => {
    const fs = await import("node:fs/promises");
    const chemin = (await import("node:path")).join(process.env.UPLOAD_DIR as string, nom);
    await fs.mkdir(chemin, { recursive: true });
    return chemin;
  },
  nouvelleCle: vi.fn(),
  stockage: vi.fn(),
}));

import { RefusTeleversement, recevoirTeleversement } from "./televersement-jeton";
import { DUREE_JETON_MS, empreinteJeton } from "./televersement-regles";

const JETON = "ab".repeat(32);
let racine: string;
let travail: string;

beforeAll(async () => {
  racine = await mkdtemp(path.join(tmpdir(), "televersement-jeton-"));
  process.env.UPLOAD_DIR = racine;
  travail = path.join(racine, ".televersements");
  await mkdir(travail, { recursive: true });
});
afterAll(async () => {
  await rm(racine, { recursive: true, force: true });
});

/** Un envoi préparé (ce que preparerTeleversement écrit), sans passer par la base. */
async function preparer(taille: number, creeLe = Date.now()): Promise<string> {
  const id = randomUUID();
  await writeFile(path.join(travail, `${id}.part`), Buffer.alloc(0));
  await writeFile(
    path.join(travail, `${id}.json`),
    JSON.stringify({ orgId: "org1", userId: "u1", nom: "v.mp4", mime: "video/mp4", taille, sha256: null, liens: {}, empreinte: empreinteJeton(JETON), creeLe }),
  );
  return id;
}

const corps = (octets: number, valeur = 7) => new Response(Buffer.alloc(octets, valeur)).body as ReadableStream<Uint8Array>;
const bloc = (id: string, octets: number, jeton = JETON, longueurAnnoncee: number | null = octets) => recevoirTeleversement(id, jeton, { debut: null, longueurAnnoncee, corps: corps(octets) });
const statutDe = async (p: Promise<unknown>): Promise<number | "ok"> => p.then(() => "ok" as const, (e) => (e instanceof RefusTeleversement ? e.status : Promise.reject(e)));
const tailleRecue = async (id: string) => (await stat(path.join(travail, `${id}.part`)).catch(() => null))?.size ?? null;

describe("envoi d'un seul bloc", () => {
  it("reçoit le fichier à la taille annoncée", async () => {
    const id = await preparer(1000);
    expect(await bloc(id, 1000)).toEqual({ recu: 1000, complet: true });
    expect(await tailleRecue(id)).toBe(1000);
  });
  it("réutiliser le lien une 2e fois → 403, et le fichier reçu n'est pas touché", async () => {
    const id = await preparer(1000);
    await bloc(id, 1000);
    expect(await statutDe(bloc(id, 1000))).toBe(403);
    expect((await readFile(path.join(travail, `${id}.part`)))[0]).toBe(7);
  });
  it("après 15 minutes → 403", async () => {
    const id = await preparer(1000, Date.now() - DUREE_JETON_MS - 1000);
    expect(await statutDe(bloc(id, 1000))).toBe(403);
    expect(await tailleRecue(id)).toBe(0);
  });
  it("mauvais jeton, jeton mal formé ou envoi inconnu → 403", async () => {
    const id = await preparer(1000);
    expect(await statutDe(bloc(id, 1000, "cd".repeat(32)))).toBe(403);
    expect(await statutDe(bloc(id, 1000, "../../etc/passwd"))).toBe(403);
    expect(await statutDe(bloc(randomUUID(), 1000))).toBe(403);
    expect(await statutDe(bloc("../../x", 1000))).toBe(403);
    // Le bon jeton passe encore : les essais ratés n'ont rien consommé.
    expect(await statutDe(bloc(id, 1000))).toBe("ok");
  });
  it("taille annoncée par l'en-tête différente → refus avant de lire, lien fermé, rien de gardé", async () => {
    const id = await preparer(1000);
    expect(await statutDe(bloc(id, 900))).toBe(400);
    expect(await tailleRecue(id)).toBeNull();
    expect(await statutDe(bloc(id, 1000))).toBe(403);
  });
  it("corps plus long ou plus court que la taille annoncée (sans en-tête fiable) → refus, rien de gardé", async () => {
    const long = await preparer(1000);
    expect(await statutDe(bloc(long, 1500, JETON, null))).toBe(400);
    expect(await tailleRecue(long)).toBeNull();
    const court = await preparer(1000);
    expect(await statutDe(bloc(court, 400, JETON, null))).toBe(400);
    expect(await tailleRecue(court)).toBeNull();
  });
});

describe("envoi en morceaux", () => {
  const morceau = (id: string, debut: number, octets: number) => recevoirTeleversement(id, JETON, { debut, longueurAnnoncee: octets, corps: corps(octets) });
  it("morceaux à la suite, lien fermé au dernier octet", async () => {
    const id = await preparer(1000);
    expect(await morceau(id, 0, 400)).toEqual({ recu: 400, complet: false });
    expect(await morceau(id, 400, 400)).toEqual({ recu: 800, complet: false });
    expect(await morceau(id, 800, 200)).toEqual({ recu: 1000, complet: true });
    expect(await statutDe(morceau(id, 1000, 10))).toBe(403);
    expect(await statutDe(bloc(id, 1000))).toBe(403);
    expect(await tailleRecue(id)).toBe(1000);
  });
  it("morceau hors de l'ordre → 409 avec l'octet attendu, rien d'écrit", async () => {
    const id = await preparer(1000);
    await morceau(id, 0, 400);
    const e = await morceau(id, 600, 100).catch((x) => x);
    expect(e).toBeInstanceOf(RefusTeleversement);
    expect((e as RefusTeleversement).status).toBe(409);
    expect((e as RefusTeleversement).attendu).toBe(400);
    expect(await tailleRecue(id)).toBe(400);
  });
  it("un morceau qui dépasse la taille annoncée → refus, lien fermé, rien de gardé", async () => {
    const id = await preparer(1000);
    await morceau(id, 0, 800);
    expect(await statutDe(morceau(id, 800, 300))).toBe(400);
    expect(await tailleRecue(id)).toBeNull();
    expect(await statutDe(morceau(id, 0, 100))).toBe(403);
  });
  it("paramètre debut invalide → 400", async () => {
    const id = await preparer(1000);
    expect(await statutDe(recevoirTeleversement(id, JETON, { debut: -1, longueurAnnoncee: 10, corps: corps(10) }))).toBe(400);
  });
});
