/**
 * Pilote « s3 » : S3 ou MinIO (compatible S3). Objets PRIVÉS (aucune ACL publique n'est posée) ;
 * lecture par l'app (flux relayé par les routes, avec leurs contrôles d'accès) ou par URL signée
 * à durée limitée. La clé de l'objet = la clé de stockage (mêmes noms qu'en local).
 *
 * Variables : S3_BUCKET (obligatoire), S3_ENDPOINT (MinIO : http://minio:9000), S3_REGION
 * (défaut us-east-1), S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_FORCE_PATH_STYLE (1/true pour MinIO).
 */
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl as presigner } from "@aws-sdk/s3-request-presigner";
import { normaliserCle, normaliserPrefixe } from "./cle";
import { FichierExiste, FichierIntrouvable, type Contenu, type EntreeListe, type InfosFichier, type OptionsPut, type Stockage } from "./types";

export interface ConfigS3 {
  bucket: string;
  endpoint?: string;
  region: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle: boolean;
}

/** Durée max d'une URL signée SigV4 : 7 jours. */
export const TTL_MAX_SECONDES = 7 * 24 * 3600;

export function configS3DepuisEnv(env: Record<string, string | undefined> = process.env): ConfigS3 {
  const bucket = env.S3_BUCKET?.trim();
  if (!bucket) throw new Error("STORAGE_DRIVER=s3 mais S3_BUCKET est vide.");
  return {
    bucket,
    endpoint: env.S3_ENDPOINT?.trim() || undefined,
    region: env.S3_REGION?.trim() || "us-east-1",
    accessKeyId: env.S3_ACCESS_KEY_ID?.trim() || undefined,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY?.trim() || undefined,
    forcePathStyle: /^(1|true|oui|yes)$/i.test(env.S3_FORCE_PATH_STYLE?.trim() ?? ""),
  };
}

/** Partie du client utilisée ici (remplaçable par les tests unitaires). */
export interface ClientS3 {
  send(commande: unknown): Promise<unknown>;
}

function creerClient(c: ConfigS3): S3Client {
  return new S3Client({
    region: c.region,
    endpoint: c.endpoint,
    forcePathStyle: c.forcePathStyle,
    credentials: c.accessKeyId && c.secretAccessKey ? { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey } : undefined,
    // Somme de contrôle seulement quand l'opération l'exige : compatible avec les MinIO plus anciens.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

const statutHttp = (e: unknown) => (e as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
const nomErreur = (e: unknown) => (e as { name?: string; Code?: string })?.name ?? (e as { Code?: string })?.Code;
export const estAbsentS3 = (e: unknown) => statutHttp(e) === 404 || ["NoSuchKey", "NotFound"].includes(nomErreur(e) ?? "");
const estConflitS3 = (e: unknown) => statutHttp(e) === 412 || nomErreur(e) === "PreconditionFailed";

function versReadable(body: unknown): Readable {
  if (body instanceof Readable) return body;
  if (body && typeof (body as { getReader?: unknown }).getReader === "function") return Readable.fromWeb(body as never);
  throw new Error("Réponse S3 sans corps lisible");
}

export function creerStockageS3(config: ConfigS3, client: ClientS3 = creerClient(config)): Stockage {
  const Bucket = config.bucket;

  async function envoyer(cle: string, Body: Buffer | Uint8Array | Readable, ContentLength: number, type: string | null | undefined, options?: OptionsPut) {
    try {
      await client.send(
        new PutObjectCommand({
          Bucket,
          Key: normaliserCle(cle),
          Body,
          ContentLength,
          ContentType: type || "application/octet-stream",
          ...(options?.sansEcrasement ? { IfNoneMatch: "*" } : {}),
        }),
      );
    } catch (e) {
      if (options?.sansEcrasement && estConflitS3(e)) throw new FichierExiste(cle);
      throw e;
    }
  }

  async function lireObjet(cle: string, Range?: string): Promise<Readable> {
    try {
      const r = (await client.send(new GetObjectCommand({ Bucket, Key: normaliserCle(cle), Range }))) as { Body?: unknown };
      return versReadable(r.Body);
    } catch (e) {
      if (estAbsentS3(e)) throw new FichierIntrouvable(cle);
      throw e;
    }
  }

  async function lister(prefixe: string): Promise<EntreeListe[]> {
    const Prefix = normaliserPrefixe(prefixe) || undefined;
    const sortie: EntreeListe[] = [];
    let ContinuationToken: string | undefined;
    do {
      const r = (await client.send(new ListObjectsV2Command({ Bucket, Prefix, ContinuationToken }))) as {
        Contents?: { Key?: string; Size?: number; LastModified?: Date }[];
        IsTruncated?: boolean;
        NextContinuationToken?: string;
      };
      for (const o of r.Contents ?? []) {
        if (o.Key && !o.Key.endsWith("/")) sortie.push({ cle: o.Key, taille: o.Size ?? 0, modifieLeMs: o.LastModified ? o.LastModified.getTime() : 0 });
      }
      ContinuationToken = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (ContinuationToken);
    return sortie.sort((a, b) => (a.cle < b.cle ? -1 : a.cle > b.cle ? 1 : 0));
  }

  const s: Stockage = {
    pilote: "s3",

    async put(cle, contenu: Contenu, type, options) {
      if (!(contenu instanceof Readable)) {
        await envoyer(cle, contenu, contenu.byteLength, type, options);
        return;
      }
      // Flux de longueur inconnue : on le pose d'abord sur le disque (PutObject exige la longueur).
      const dossier = await mkdtemp(path.join(tmpdir(), "stockage-"));
      try {
        const tmp = path.join(dossier, "contenu");
        await pipeline(contenu, createWriteStream(tmp));
        await s.putFichier(cle, tmp, type, options);
      } finally {
        await rm(dossier, { recursive: true, force: true });
      }
    },

    async putFichier(cle, source, type, options) {
      const { size } = await stat(source);
      await envoyer(cle, createReadStream(source), size, type, options);
      if (options?.deplacer) await rm(source, { force: true });
    },

    async get(cle) {
      const flux = await lireObjet(cle);
      const morceaux: Buffer[] = [];
      for await (const m of flux) morceaux.push(Buffer.isBuffer(m) ? m : Buffer.from(m as Uint8Array));
      return Buffer.concat(morceaux);
    },

    async getStream(cle, plage) {
      return lireObjet(cle, plage ? `bytes=${plage.debut}-${plage.fin}` : undefined);
    },

    async exists(cle) {
      return (await s.stat(cle)) !== null;
    },

    async delete(cle) {
      // DeleteObject réussit aussi pour une clé absente : on regarde avant pour répondre juste.
      const present = await s.exists(cle);
      if (present) await client.send(new DeleteObjectCommand({ Bucket, Key: normaliserCle(cle) }));
      return present;
    },

    async deletePrefix(prefixe) {
      if (normaliserPrefixe(prefixe) === "") throw new Error("deletePrefix : un préfixe vide effacerait tout");
      const cles = (await lister(prefixe)).map((e) => e.cle);
      for (let i = 0; i < cles.length; i += 1000) {
        await client.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects: cles.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true } }));
      }
    },

    async stat(cle): Promise<InfosFichier | null> {
      try {
        const r = (await client.send(new HeadObjectCommand({ Bucket, Key: normaliserCle(cle) }))) as { ContentLength?: number; LastModified?: Date };
        return { taille: r.ContentLength ?? 0, modifieLeMs: r.LastModified ? r.LastModified.getTime() : 0 };
      } catch (e) {
        if (estAbsentS3(e)) return null;
        throw e;
      }
    },

    list: lister,

    async getSignedUrl(cle, ttlSecondes) {
      const expiresIn = Math.max(1, Math.min(TTL_MAX_SECONDES, Math.trunc(ttlSecondes)));
      return presigner(client as S3Client, new GetObjectCommand({ Bucket, Key: normaliserCle(cle) }), { expiresIn });
    },

    async versFichierLocal(cle) {
      const flux = await lireObjet(cle);
      const dossier = await mkdtemp(path.join(tmpdir(), "stockage-"));
      const chemin = path.join(dossier, path.basename(cle)); // garde l'extension (pdftoppm, ffmpeg…)
      try {
        await pipeline(flux, createWriteStream(chemin));
      } catch (e) {
        await rm(dossier, { recursive: true, force: true });
        throw e;
      }
      return { chemin, nettoyer: () => rm(dossier, { recursive: true, force: true }) };
    },
  };
  return s;
}
