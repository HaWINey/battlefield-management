/** Suite commune aux deux pilotes : le pilote s3 doit se comporter exactement comme le pilote local. */
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { Readable } from "node:stream";
import { expect, it } from "vitest";
import { CleInvalide } from "./cle";
import { FichierExiste, FichierIntrouvable, type Stockage } from "./types";

async function lireFlux(r: Readable): Promise<Buffer> {
  const morceaux: Buffer[] = [];
  for await (const m of r) morceaux.push(Buffer.from(m as Uint8Array));
  return Buffer.concat(morceaux);
}

export function suiteConformite(fabrique: () => Stockage, prefixe: string): void {
  const k = (c: string) => `${prefixe}${c}`;

  it("put / get / stat / exists / delete", async () => {
    const st = fabrique();
    await st.put(k("a.txt"), Buffer.from("bonjour"), "text/plain");
    expect((await st.get(k("a.txt"))).toString()).toBe("bonjour");
    expect((await st.stat(k("a.txt")))?.taille).toBe(7);
    expect(await st.exists(k("a.txt"))).toBe(true);
    expect(await st.delete(k("a.txt"))).toBe(true);
    expect(await st.delete(k("a.txt"))).toBe(false);
    expect(await st.exists(k("a.txt"))).toBe(false);
    expect(await st.stat(k("a.txt"))).toBeNull();
  });

  it("fichier absent → FichierIntrouvable (code ENOENT)", async () => {
    const st = fabrique();
    await expect(st.get(k("absent.bin"))).rejects.toBeInstanceOf(FichierIntrouvable);
    await expect(st.getStream(k("absent.bin"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(st.versFichierLocal(k("absent.bin"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("flux complet et plage d'octets (Range)", async () => {
    const st = fabrique();
    const octets = Buffer.from("0123456789abcdef");
    await st.put(k("plage.bin"), Readable.from([octets.subarray(0, 5), octets.subarray(5)]), "application/octet-stream");
    expect(await lireFlux(await st.getStream(k("plage.bin")))).toEqual(octets);
    expect((await lireFlux(await st.getStream(k("plage.bin"), { debut: 3, fin: 7 }))).toString()).toBe("34567");
  });

  it("sans écrasement : la 2e écriture échoue et l'original reste", async () => {
    const st = fabrique();
    await st.put(k("unique.txt"), Buffer.from("v1"), "text/plain", { sansEcrasement: true });
    await expect(st.put(k("unique.txt"), Buffer.from("v2"), "text/plain", { sansEcrasement: true })).rejects.toBeInstanceOf(FichierExiste);
    expect((await st.get(k("unique.txt"))).toString()).toBe("v1");
    await st.put(k("unique.txt"), Buffer.from("v3"), "text/plain"); // écrasement permis par défaut
    expect((await st.get(k("unique.txt"))).toString()).toBe("v3");
  });

  it("sous-dossiers : list (récursif), deletePrefix", async () => {
    const st = fabrique();
    await st.put(k("visu/id1/avant.jpg"), Buffer.from("a"), "image/jpeg");
    await st.put(k("visu/id1/apres.jpg"), Buffer.from("bb"), "image/jpeg");
    await st.put(k("visu/id2/avant.jpg"), Buffer.from("c"), "image/jpeg");
    const liste = await st.list(k("visu/"));
    expect(liste.map((e) => e.cle)).toEqual([k("visu/id1/apres.jpg"), k("visu/id1/avant.jpg"), k("visu/id2/avant.jpg")]);
    expect(liste[0].taille).toBe(2);
    expect(liste[0].modifieLeMs).toBeGreaterThan(Date.now() - 600_000);
    await st.deletePrefix(k("visu/id1/"));
    expect((await st.list(k("visu/"))).map((e) => e.cle)).toEqual([k("visu/id2/avant.jpg")]);
    expect(await st.list(k("rien/"))).toEqual([]);
  });

  it("versFichierLocal : fichier lisible sur disque, nettoyage sans toucher l'original stocké", async () => {
    const st = fabrique();
    await st.put(k("plan.pdf"), Buffer.from("%PDF-1.4 faux"), "application/pdf");
    const f = await st.versFichierLocal(k("plan.pdf"));
    expect(f.chemin.endsWith(".pdf")).toBe(true);
    expect((await readFile(f.chemin)).toString()).toBe("%PDF-1.4 faux");
    await f.nettoyer();
    expect((await st.get(k("plan.pdf"))).toString()).toBe("%PDF-1.4 faux");
  });

  it("putFichier avec déplacement : le fichier local disparaît, le contenu est rangé", async () => {
    const st = fabrique();
    await st.put(k("source.bin"), Buffer.from("gros fichier"), null);
    const local = await st.versFichierLocal(k("source.bin"));
    // copie de travail indépendante (en local, versFichierLocal donne l'original : on copie à part)
    const { mkdtemp, writeFile } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    const tmp = path.join(await mkdtemp(path.join(tmpdir(), "conf-")), "part");
    await writeFile(tmp, await readFile(local.chemin));
    await local.nettoyer();
    await st.putFichier(k("range.bin"), tmp, "application/octet-stream", { deplacer: true });
    expect(existsSync(tmp)).toBe(false);
    expect((await st.get(k("range.bin"))).toString()).toBe("gros fichier");
  });

  it("refuse toute clé qui sortirait de la racine (rien n'est lu ni écrit)", async () => {
    const st = fabrique();
    for (const cle of ["../x", "a/../../x", "/etc/passwd", "a\\b", "a//b", "./a", "", "a/\0b"]) {
      await expect(st.put(cle, Buffer.from("x"), null)).rejects.toBeInstanceOf(CleInvalide);
      await expect(st.get(cle)).rejects.toBeInstanceOf(CleInvalide);
      await expect(st.delete(cle)).rejects.toBeInstanceOf(CleInvalide);
    }
    await expect(st.list("../")).rejects.toBeInstanceOf(CleInvalide);
    await expect(st.deletePrefix("")).rejects.toThrow();
  });
}
