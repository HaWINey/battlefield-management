import { describe, it, expect, beforeAll } from "vitest";
import { mkdtemp, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { cleAffichage, estHeic, versionAffichable, type DecodeHeic } from "./heic";

// Node ≥ 20 seulement (sharp 0.35) : exclu sur l'hôte en Node 18 par vitest.config.ts.
// La preuve sur de VRAIES photos iPhone est faite sur les 14 HEIC du CRM (script de rattrapage) ;
// ici, un décodeur de remplacement : on vérifie le fichier produit et que l'ORIGINAL reste intact.
const faux: DecodeHeic = async () => ({ width: 40, height: 30, data: new Uint8ClampedArray(40 * 30 * 4).fill(200) });
const empreinte = (b: Buffer) => createHash("sha256").update(b).digest("hex");

describe("photos HEIC — version affichable À CÔTÉ de l'original", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "heic-test-"));
    process.env.UPLOAD_DIR = dir;
  });

  it("reconnaît HEIC/HEIF par type ou par extension, rien d'autre", () => {
    expect(estHeic("image/heic", "x.bin")).toBe(true);
    expect(estHeic(null, "IMG_1.HEIC")).toBe(true);
    expect(estHeic("image/jpeg", "a.jpg")).toBe(false);
    expect(estHeic("application/pdf", "heic.pdf")).toBe(false);
  });

  it("la clé de la version affichable n'est JAMAIS celle de l'original", () => {
    expect(cleAffichage("abc.HEIC")).toBe(".affichage/abc.HEIC.jpg");
    expect(cleAffichage("../../etc/passwd")).toBe(".affichage/passwd.jpg"); // pas de traversée
  });

  it("génère un JPEG à côté ; l'original est intact (mêmes octets, même date) ; 2e appel = rien de réécrit", async () => {
    const original = Buffer.from("faux contenu HEIC — ne doit jamais changer");
    await writeFile(path.join(dir, "photo.HEIC"), original);
    const avant = await stat(path.join(dir, "photo.HEIC"));

    const cle = await versionAffichable("photo.HEIC", faux);
    expect(cle).toBe(cleAffichage("photo.HEIC"));
    const sortie = path.join(dir, cle); // pilote local : même chemin qu'avant (uploads/.affichage/…)
    expect((await sharp(sortie).metadata()).format).toBe("jpeg");

    const apres = await stat(path.join(dir, "photo.HEIC"));
    expect(empreinte(await readFile(path.join(dir, "photo.HEIC")))).toBe(empreinte(original));
    expect(apres.mtimeMs).toBe(avant.mtimeMs);

    const date1 = (await stat(sortie)).mtimeMs;
    await versionAffichable("photo.HEIC", async () => { throw new Error("ne doit pas être rappelé"); });
    expect((await stat(sortie)).mtimeMs).toBe(date1);
    // Aucun fichier temporaire laissé derrière.
    expect((await readdir(path.join(dir, ".affichage"))).filter((f) => f.endsWith(".tmp") || f.startsWith(".tmp-"))).toEqual([]);
  });

  it("décodage impossible : erreur levée, AUCUN fichier écrit, original intact", async () => {
    const original = Buffer.from("illisible");
    await writeFile(path.join(dir, "casse.HEIC"), original);
    await expect(versionAffichable("casse.HEIC", async () => { throw new Error("corrompu"); })).rejects.toThrow("corrompu");
    expect(await readdir(path.join(dir, ".affichage"))).not.toContain("casse.HEIC.jpg");
    expect(await readFile(path.join(dir, "casse.HEIC"))).toEqual(original);
  });
});
