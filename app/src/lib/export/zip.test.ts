import { describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import unzipper from "unzipper";
import { EcrivainZip, nomEntreeSur } from "./zip";

describe("export — écriture ZIP (module 13 R17)", () => {
  it("tampons compressés + fichier copié, relus à l'identique par un lecteur ZIP standard", async () => {
    const d = await mkdtemp(path.join(os.tmpdir(), "zip-test-"));
    try {
      const fichier = path.join(d, "photo.bin");
      const octets = Buffer.alloc(200_000);
      for (let i = 0; i < octets.length; i++) octets[i] = (i * 7919) % 251;
      await writeFile(fichier, octets);
      const z = await EcrivainZip.ouvrir(path.join(d, "a.zip"), new Date("2026-11-17T12:00:00Z"));
      await z.ajouterTampon("json/Client.json", JSON.stringify([{ nom: "Éloïse ; « test »" }]));
      await z.ajouterTampon("csv/Client.csv", "nom\r\nA\r\n");
      await z.ajouterFichier("fichiers/dossier/photo.bin", fichier);
      await z.ajouterTampon("csv/Client.csv", "doublon");
      const taille = await z.fermer();
      expect(taille).toBe((await readFile(path.join(d, "a.zip"))).length);
      const zip = await unzipper.Open.file(path.join(d, "a.zip"));
      const noms = zip.files.map((f) => f.path).sort();
      expect(noms).toEqual(["csv/Client-2.csv", "csv/Client.csv", "fichiers/dossier/photo.bin", "json/Client.json"]);
      const lire = async (n: string) => zip.files.find((f) => f.path === n)!.buffer();
      expect(JSON.parse((await lire("json/Client.json")).toString("utf8"))).toEqual([{ nom: "Éloïse ; « test »" }]);
      expect((await lire("fichiers/dossier/photo.bin")).equals(octets)).toBe(true);
      expect((await lire("csv/Client-2.csv")).toString()).toBe("doublon");
    } finally {
      await rm(d, { recursive: true, force: true });
    }
  });
  it("noms d'entrée : jamais de « .. », de chemin absolu ni de barre inverse", () => {
    expect(nomEntreeSur("../../etc/passwd")).toBe("etc/passwd");
    expect(nomEntreeSur("/abs\\x/./y")).toBe("abs/x/y");
    expect(() => nomEntreeSur("../..")).toThrow();
  });
});
