import { describe, expect, it } from "vitest";
import { Readable } from "node:stream";
import { S3Client, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { configS3DepuisEnv, creerStockageS3, TTL_MAX_SECONDES, type ClientS3, type ConfigS3 } from "./s3";
import { FichierExiste, FichierIntrouvable } from "./types";
import { CleInvalide } from "./cle";

const CONFIG: ConfigS3 = { bucket: "crm-test", endpoint: "http://minio:9000", region: "us-east-1", accessKeyId: "a", secretAccessKey: "b", forcePathStyle: true };

/** Faux client : garde les commandes reçues et répond par la fonction donnée. */
function fauxClient(repondre: (c: unknown) => unknown): ClientS3 & { recues: unknown[] } {
  const recues: unknown[] = [];
  return {
    recues,
    async send(c: unknown) {
      recues.push(c);
      const r = repondre(c);
      if (r instanceof Error) throw r;
      return r;
    },
  };
}
const erreurS3 = (name: string, status: number) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } });

describe("configuration S3", () => {
  it("lit les variables ; MinIO = chemin forcé", () => {
    expect(configS3DepuisEnv({ S3_BUCKET: "b", S3_ENDPOINT: "http://minio:9000", S3_FORCE_PATH_STYLE: "1", S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s" })).toEqual({
      bucket: "b", endpoint: "http://minio:9000", region: "us-east-1", accessKeyId: "k", secretAccessKey: "s", forcePathStyle: true,
    });
    expect(configS3DepuisEnv({ S3_BUCKET: "b", S3_REGION: "ca-central-1" }).forcePathStyle).toBe(false);
  });
  it("refuse un bucket vide", () => {
    expect(() => configS3DepuisEnv({})).toThrow(/S3_BUCKET/);
  });
});

describe("pilote s3 (client simulé)", () => {
  it("put : objet privé (aucune ACL), type et longueur ; sans écrasement = If-None-Match", async () => {
    const c = fauxClient(() => ({}));
    const st = creerStockageS3(CONFIG, c);
    await st.put("a.png", Buffer.from("png"), "image/png");
    await st.put("b.png", Buffer.from("png"), null, { sansEcrasement: true });
    const [p1, p2] = c.recues as PutObjectCommand[];
    expect(p1).toBeInstanceOf(PutObjectCommand);
    expect(p1.input).toMatchObject({ Bucket: "crm-test", Key: "a.png", ContentType: "image/png", ContentLength: 3 });
    expect(p1.input.ACL).toBeUndefined();
    expect(p1.input.IfNoneMatch).toBeUndefined();
    expect(p2.input).toMatchObject({ Key: "b.png", IfNoneMatch: "*", ContentType: "application/octet-stream" });
  });

  it("conflit 412 → FichierExiste", async () => {
    const st = creerStockageS3(CONFIG, fauxClient(() => erreurS3("PreconditionFailed", 412)));
    await expect(st.put("a", Buffer.from("x"), null, { sansEcrasement: true })).rejects.toBeInstanceOf(FichierExiste);
  });

  it("objet absent → FichierIntrouvable / null / false", async () => {
    const st = creerStockageS3(CONFIG, fauxClient((c) => (c instanceof HeadObjectCommand ? erreurS3("NotFound", 404) : erreurS3("NoSuchKey", 404))));
    await expect(st.get("x")).rejects.toBeInstanceOf(FichierIntrouvable);
    expect(await st.stat("x")).toBeNull();
    expect(await st.exists("x")).toBe(false);
    expect(await st.delete("x")).toBe(false);
  });

  it("autre erreur : remontée telle quelle (jamais prise pour un fichier absent)", async () => {
    const st = creerStockageS3(CONFIG, fauxClient(() => erreurS3("AccessDenied", 403)));
    await expect(st.stat("x")).rejects.toThrow("AccessDenied");
  });

  it("plage d'octets → en-tête Range ; delete d'un objet présent", async () => {
    const c = fauxClient((cmd) =>
      cmd instanceof GetObjectCommand ? { Body: Readable.from([Buffer.from("345")]) } : cmd instanceof HeadObjectCommand ? { ContentLength: 3, LastModified: new Date(5000) } : {},
    );
    const st = creerStockageS3(CONFIG, c);
    await st.getStream("v.mp4", { debut: 3, fin: 5 });
    expect((c.recues[0] as GetObjectCommand).input.Range).toBe("bytes=3-5");
    expect(await st.stat("v.mp4")).toEqual({ taille: 3, modifieLeMs: 5000 });
    expect(await st.delete("v.mp4")).toBe(true);
    expect(c.recues.at(-1)).toBeInstanceOf(DeleteObjectCommand);
  });

  it("list : suit la pagination et ignore les « dossiers »", async () => {
    let page = 0;
    const c = fauxClient(() =>
      page++ === 0
        ? { Contents: [{ Key: "r/b", Size: 1, LastModified: new Date(1) }, { Key: "r/", Size: 0 }], IsTruncated: true, NextContinuationToken: "t" }
        : { Contents: [{ Key: "r/a", Size: 2, LastModified: new Date(2) }], IsTruncated: false },
    );
    const l = await creerStockageS3(CONFIG, c).list("r/");
    expect(l.map((e) => e.cle)).toEqual(["r/a", "r/b"]);
    expect((c.recues[1] as ListObjectsV2Command).input).toMatchObject({ Prefix: "r/", ContinuationToken: "t" });
  });

  it("clés invalides refusées avant tout appel réseau", async () => {
    const c = fauxClient(() => ({}));
    const st = creerStockageS3(CONFIG, c);
    await expect(st.get("../secret")).rejects.toBeInstanceOf(CleInvalide);
    await expect(st.put("/abs", Buffer.from("x"), null)).rejects.toBeInstanceOf(CleInvalide);
    expect(c.recues).toEqual([]);
  });

  it("URL signée : durée limitée (bornée à 7 jours), signature SigV4, aucune URL publique", async () => {
    const client = new S3Client({ region: "us-east-1", endpoint: "http://minio:9000", forcePathStyle: true, credentials: { accessKeyId: "a", secretAccessKey: "b" } });
    const st = creerStockageS3(CONFIG, client);
    const u = new URL(await st.getSignedUrl("dossier/f.pdf", 300));
    expect(u.pathname).toBe("/crm-test/dossier/f.pdf");
    expect(u.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(u.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    const longue = new URL(await st.getSignedUrl("f.pdf", 30 * 24 * 3600));
    expect(longue.searchParams.get("X-Amz-Expires")).toBe(String(TTL_MAX_SECONDES));
  });
});
