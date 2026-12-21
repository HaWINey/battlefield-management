import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const crees: Record<string, unknown>[] = [];
// Audit 2e organisation : tout lien reçu est relu dans l'organisation (findFirst) ; « etranger » n'existe pas ici.
const lienDansOrg = vi.fn(async ({ where }: { where: { id: string } }) => (where.id === "etranger" ? null : { id: where.id }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    document: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { crees.push(data); return { id: "doc1", ...data }; }) },
    // Dossier « dossier-client » appartient au client c9 ; « dossier-libre » à personne.
    folder: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        where.id === "dossier-client" ? { clientId: "c9", projectId: null, leadId: null } : where.id === "dossier-libre" ? { clientId: null, projectId: null, leadId: null } : null),
      findFirst: (a: { where: { id: string } }) => lienDansOrg(a),
    },
    client: { findFirst: (a: { where: { id: string } }) => lienDansOrg(a) },
    project: { findFirst: (a: { where: { id: string } }) => lienDansOrg(a) },
    lead: { findFirst: (a: { where: { id: string } }) => lienDansOrg(a) },
  },
}));

// sharp exige Node ≥ 20 (absent sur l'hôte) : la date EXIF est testée ailleurs.
vi.mock("@/lib/exif", () => ({ extractTakenAt: vi.fn(async () => null) }));

import {
  TAILLE_MORCEAU,
  MAX_FICHIER_OCTETS,
  creerDocumentTeleverse,
  bornesMorceau,
  decisionMorceau,
  erreurDebut,
  lireLiens,
  commencerEnvoi,
  recevoirMorceau,
  terminerEnvoi,
  abandonnerEnvoi,
} from "./televersement";

const SANS_LIENS = lireLiens(() => undefined);
let dossier: string;
beforeAll(async () => {
  dossier = await mkdtemp(path.join(tmpdir(), "televersement-"));
  process.env.UPLOAD_DIR = dossier;
});
afterAll(async () => {
  await rm(dossier, { recursive: true, force: true });
});

describe("règles pures", () => {
  it("découpe en morceaux de 8 Mo, le dernier plus court", () => {
    const taille = 2 * TAILLE_MORCEAU + 5;
    expect(bornesMorceau(0, taille)).toEqual({ debut: 0, longueur: TAILLE_MORCEAU });
    expect(bornesMorceau(2, taille)).toEqual({ debut: 2 * TAILLE_MORCEAU, longueur: 5 });
    expect(bornesMorceau(3, taille)).toBeNull();
    expect(bornesMorceau(-1, taille)).toBeNull();
    expect(bornesMorceau(1.5, taille)).toBeNull();
  });

  it("ajout seulement : écrit le suivant, ignore un renvoi, refuse un trou", () => {
    expect(decisionMorceau(0, 0, 10)).toBe("ecrire");
    expect(decisionMorceau(10, 0, 10)).toBe("deja-recu");
    expect(decisionMorceau(0, 10, 10)).toBe("hors-ordre");
    expect(decisionMorceau(5, 0, 10)).toBe("hors-ordre");
  });

  it("refuse nom vide, taille nulle et plus de 5 Go", () => {
    expect(erreurDebut("", 10)).toMatch(/Nom/);
    expect(erreurDebut("a.zip", 0)).toMatch(/Taille/);
    expect(erreurDebut("a.zip", MAX_FICHIER_OCTETS + 1)).toMatch(/5 Go/);
    expect(erreurDebut("a.zip", MAX_FICHIER_OCTETS)).toBeNull();
  });

  it("lit les liens et ignore une catégorie inconnue", () => {
    const l = lireLiens((k) => ({ clientId: "c1", projectId: "", categorie: "PIRATE" })[k]);
    expect(l.clientId).toBe("c1");
    expect(l.projectId).toBeNull();
    expect(l.categorie).toBeNull();
    expect(lireLiens((k) => (k === "categorie" ? "PHOTO" : undefined)).categorie).toBe("PHOTO");
  });
});

describe("envoi par morceaux (fichiers réels dans un dossier temporaire)", () => {
  const contenu = Buffer.alloc(2 * TAILLE_MORCEAU + 1234);
  for (let i = 0; i < contenu.length; i++) contenu[i] = (i * 31) % 251;
  const morceau = (i: number) => contenu.subarray(i * TAILLE_MORCEAU, Math.min(contenu.length, (i + 1) * TAILLE_MORCEAU));

  it("reconstitue le fichier à l'identique, renvoi toléré, Document créé", async () => {
    const { id } = await commencerEnvoi({ nom: "photos chantier.zip", taille: contenu.length, type: "application/zip", liens: { ...SANS_LIENS, clientId: "c1" }, userId: "u1" });
    await recevoirMorceau(id, "u1", 0, morceau(0));
    await recevoirMorceau(id, "u1", 0, morceau(0)); // nouvel essai après coupure : ignoré
    await recevoirMorceau(id, "u1", 1, morceau(1));
    await recevoirMorceau(id, "u1", 2, morceau(2));
    const doc = await terminerEnvoi(id, "u1");
    expect(doc.nom).toBe("photos chantier.zip");
    expect(doc.clientId).toBe("c1");
    expect(doc.taille).toBe(contenu.length);
    const ecrit = await readFile(path.join(dossier, doc.cheminFichier as string));
    expect(ecrit.equals(contenu)).toBe(true);
    expect(doc.cheminFichier).toMatch(/\.zip$/);
    expect(await readdir(path.join(dossier, ".morceaux"))).toEqual([]);
  });

  it("refuse un morceau sauté, un morceau tronqué, un autre utilisateur et une fin incomplète", async () => {
    const { id } = await commencerEnvoi({ nom: "a.bin", taille: contenu.length, type: "", liens: SANS_LIENS, userId: "u1" });
    await expect(recevoirMorceau(id, "u1", 1, morceau(1))).rejects.toMatchObject({ status: 409 });
    await expect(recevoirMorceau(id, "u1", 0, morceau(0).subarray(0, 10))).rejects.toMatchObject({ status: 400 });
    await expect(recevoirMorceau(id, "u2", 0, morceau(0))).rejects.toMatchObject({ status: 404 });
    await recevoirMorceau(id, "u1", 0, morceau(0));
    await expect(terminerEnvoi(id, "u1")).rejects.toMatchObject({ status: 409 });
    await abandonnerEnvoi(id, "u1");
    expect(await readdir(path.join(dossier, ".morceaux"))).toEqual([]);
  });

  it("refuse dès le début un envoi rattaché à un objet absent de l'organisation (audit 2e organisation, C4)", async () => {
    await expect(commencerEnvoi({ nom: "a.bin", taille: 10, type: "", liens: { ...SANS_LIENS, projectId: "etranger" }, userId: "u1" })).rejects.toMatchObject({ status: 404 });
    expect(await readdir(path.join(dossier, ".morceaux"))).toEqual([]);
  });

  it("refuse un identifiant qui n'est pas un UUID (aucune traversée de dossier)", async () => {
    await expect(recevoirMorceau("../../etc/passwd", "u1", 0, Buffer.alloc(1))).rejects.toMatchObject({ status: 404 });
  });
});

describe("fichier déposé dans un dossier de client", () => {
  const base = { storedName: "x.pdf", nom: "x.pdf", type: "application/pdf", taille: 3, userId: "u1", source: Buffer.alloc(3) };
  it("prend le lien du dossier s'il n'en a aucun", async () => {
    const d = await creerDocumentTeleverse({ ...base, liens: { ...SANS_LIENS, folderId: "dossier-client" } });
    expect(d.clientId).toBe("c9");
    expect(d.folderId).toBe("dossier-client");
  });
  it("refuse un dossier d'une autre organisation : aucun Document créé (audit 2e organisation, C4)", async () => {
    const n = crees.length;
    await expect(creerDocumentTeleverse({ ...base, liens: { ...SANS_LIENS, folderId: "etranger" } })).rejects.toMatchObject({ status: 404 });
    expect(crees.length).toBe(n);
  });
  it("garde son propre lien, et rien n'est ajouté pour un dossier libre", async () => {
    expect((await creerDocumentTeleverse({ ...base, liens: { ...SANS_LIENS, folderId: "dossier-client", leadId: "l1" } })).clientId).toBeNull();
    expect((await creerDocumentTeleverse({ ...base, liens: { ...SANS_LIENS, folderId: "dossier-libre" } })).clientId).toBeNull();
  });
});
