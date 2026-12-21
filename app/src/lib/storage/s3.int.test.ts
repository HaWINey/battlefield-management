/**
 * Intégration du pilote s3 contre un VRAI MinIO jetable (scripts/tests-integration.sh avec
 * S3_TEST_ENDPOINT, S3_TEST_ACCESS_KEY_ID, S3_TEST_SECRET_ACCESS_KEY). Sans MinIO : ignoré.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { CreateBucketCommand, GetBucketPolicyStatusCommand, S3Client } from "@aws-sdk/client-s3";
import { creerStockageS3, type ConfigS3 } from "./s3";
import { suiteConformite } from "./conformite.test-helper";

const endpoint = process.env.S3_TEST_ENDPOINT;
const config: ConfigS3 = {
  bucket: `crm-test-${Date.now()}`,
  endpoint,
  region: "us-east-1",
  accessKeyId: process.env.S3_TEST_ACCESS_KEY_ID ?? "minioadmin",
  secretAccessKey: process.env.S3_TEST_SECRET_ACCESS_KEY ?? "minioadmin",
  forcePathStyle: true,
};

describe.skipIf(!endpoint)("pilote s3 — MinIO réel", () => {
  beforeAll(async () => {
    const client = new S3Client({ region: config.region, endpoint, forcePathStyle: true, credentials: { accessKeyId: config.accessKeyId!, secretAccessKey: config.secretAccessKey! } });
    await client.send(new CreateBucketCommand({ Bucket: config.bucket }));
  });

  suiteConformite(() => creerStockageS3(config), "conf/");

  it("URL signée lisible pendant sa durée de vie ; sans signature : refusé (bucket privé)", async () => {
    const st = creerStockageS3(config);
    await st.put("prive.txt", Buffer.from("secret"), "text/plain");
    const signee = await st.getSignedUrl("prive.txt", 60);
    const r = await fetch(signee);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("secret");
    const nue = new URL(signee);
    nue.search = "";
    expect((await fetch(nue)).status).toBe(403);
  });

  it("URL signée expirée : refusée", async () => {
    const st = creerStockageS3(config);
    await st.put("court.txt", Buffer.from("x"), "text/plain");
    const u = await st.getSignedUrl("court.txt", 1);
    await new Promise((r) => setTimeout(r, 2500));
    expect((await fetch(u)).status).toBe(403);
  });

  it("aucune politique publique sur le bucket", async () => {
    const client = new S3Client({ region: config.region, endpoint, forcePathStyle: true, credentials: { accessKeyId: config.accessKeyId!, secretAccessKey: config.secretAccessKey! } });
    const statut = await client.send(new GetBucketPolicyStatusCommand({ Bucket: config.bucket })).catch((e: { name?: string }) => e);
    // MinIO : pas de politique → NoSuchBucketPolicy ; ou IsPublic=false.
    const estPublic = (statut as { PolicyStatus?: { IsPublic?: boolean } }).PolicyStatus?.IsPublic ?? false;
    expect(estPublic).toBe(false);
  });
});
