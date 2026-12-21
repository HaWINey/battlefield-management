import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { cleTeleversement, normaliserCle, CleInvalide } from "./cle";
import { cheminLocal, creerStockageLocal, dossierDeTravail } from "./local";
import { piloteConfigure, stockage } from "./index";
import { suiteConformite } from "./conformite.test-helper";

let dossier: string;
const ancien = process.env.UPLOAD_DIR;
beforeAll(async () => {
  dossier = await mkdtemp(path.join(tmpdir(), "stockage-local-"));
  process.env.UPLOAD_DIR = dossier;
});
afterAll(async () => {
  process.env.UPLOAD_DIR = ancien;
  await rm(dossier, { recursive: true, force: true });
});

describe("clés", () => {
  it("accepte les noms internes et les sous-dossiers actuels", () => {
    for (const c of ["uuid.png", "rendus-ia/x.jpg", "visualiseur/id/apres.jpg", ".thumbs/doc-w480.webp", ".affichage/a.HEIC.jpg"]) expect(normaliserCle(c)).toBe(c);
  });
  it("refuse les traversées, chemins absolus, segments vides et octets nuls", () => {
    for (const c of ["..", "../a", "a/..", "a/../b", "/a", "a\\..\\b", "a//b", "a/", ".", "", "a\0"]) expect(() => normaliserCle(c)).toThrow(CleInvalide);
  });
  it("cleTeleversement garde l'ancienne règle de resolveStoredPath (dernier segment)", () => {
    expect(cleTeleversement("abc.pdf")).toBe("abc.pdf");
    expect(cleTeleversement("../../etc/passwd")).toBe("passwd");
    expect(() => cleTeleversement("..")).toThrow(CleInvalide);
  });

  // 2026-11-27 : les photos envoyées par les clients (pieces-client.ts) sont rangées dans « clients-messagerie/ » ;
  // réduites au dernier segment, elles étaient cherchées à la racine → « Fichier manquant » dans le CRM.
  it("cleTeleversement garde le sous-dossier connu des photos de clients, sans traversée", () => {
    expect(cleTeleversement("clients-messagerie/abc.jpg")).toBe("clients-messagerie/abc.jpg");
    expect(cleTeleversement("org_autre/clients-messagerie/abc.jpg")).toBe("org_autre/clients-messagerie/abc.jpg");
    expect(cleTeleversement("clients-messagerie/../abc.jpg")).toBe("abc.jpg");
    expect(cleTeleversement("clients-messagerie/x/abc.jpg")).toBe("abc.jpg");
    expect(cleTeleversement("autre-dossier/abc.jpg")).toBe("abc.jpg");
    expect(() => cleTeleversement("clients-messagerie/..")).toThrow(CleInvalide);
  });
});

describe("pilote local — mêmes chemins qu'avant", () => {
  it("la clé est le chemin relatif sous UPLOAD_DIR", async () => {
    expect(cheminLocal("abc.png")).toBe(path.join(dossier, "abc.png"));
    expect(cheminLocal("rendus-ia/x.jpg")).toBe(path.join(dossier, "rendus-ia", "x.jpg"));
    await creerStockageLocal().put("direct.txt", Buffer.from("ok"), "text/plain");
    expect(await readFile(path.join(dossier, "direct.txt"), "utf8")).toBe("ok");
    // un fichier déposé à l'ancienne est lu tel quel
    await writeFile(path.join(dossier, "ancien.bin"), "historique");
    expect((await stockage().get("ancien.bin")).toString()).toBe("historique");
  });

  it("aucun temporaire laissé après les écritures", async () => {
    await creerStockageLocal().put("t.txt", Buffer.from("x"), null);
    expect((await readdir(dossier)).filter((f) => f.startsWith(".tmp-"))).toEqual([]);
  });

  it("versFichierLocal renvoie l'original (aucune copie), nettoyer ne l'efface pas", async () => {
    const st = creerStockageLocal();
    await st.put("orig.jpg", Buffer.from("img"), "image/jpeg");
    const f = await st.versFichierLocal("orig.jpg");
    expect(f.chemin).toBe(path.join(dossier, "orig.jpg"));
    await f.nettoyer();
    expect(await st.exists("orig.jpg")).toBe(true);
  });

  it("URL signée : refusée en local (jamais d'URL publique)", async () => {
    await expect(creerStockageLocal().getSignedUrl("orig.jpg", 60)).rejects.toThrow(/pilote local/);
  });

  it("dossier de travail sous UPLOAD_DIR (envois par morceaux)", async () => {
    expect(await dossierDeTravail(".morceaux")).toBe(path.join(dossier, ".morceaux"));
  });

  it("pilote : local par défaut, s3 sur demande, autre valeur refusée", () => {
    expect(piloteConfigure({})).toBe("local");
    expect(piloteConfigure({ STORAGE_DRIVER: "S3" })).toBe("s3");
    expect(() => piloteConfigure({ STORAGE_DRIVER: "ftp" })).toThrow(/STORAGE_DRIVER/);
    expect(stockage().pilote).toBe("local");
  });
});

describe("pilote local — suite commune", () => {
  suiteConformite(() => creerStockageLocal(), "conf/");
});
