/**
 * Copie des fichiers du disque local (UPLOAD_DIR, défaut /app/uploads) vers le bucket S3 / MinIO.
 *
 *   scripts/crm-script.sh app/scripts/migrer-fichiers-vers-s3.ts            # ESSAI (défaut) : rien n'est écrit
 *   scripts/crm-script.sh app/scripts/migrer-fichiers-vers-s3.ts --appliquer
 *   options : --sans-caches (ignore .thumbs/ et .affichage/, régénérés au besoin) ; --parallele=4
 *
 * Cible : S3_BUCKET, S3_ENDPOINT, S3_REGION, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_FORCE_PATH_STYLE
 * (indépendant de STORAGE_DRIVER : on migre AVANT de basculer).
 *
 * Règles :
 *  - la clé de l'objet = le chemin relatif du fichier (mêmes noms qu'en base : rien ne change en base) ;
 *  - IDEMPOTENT : un objet déjà présent avec la même taille et la même somme SHA-256 est sauté ;
 *  - chaque copie est VÉRIFIÉE (taille + SHA-256 relus depuis le bucket) ;
 *  - les fichiers locaux ne sont JAMAIS supprimés ni modifiés ;
 *  - ignorés : .morceaux/ (envois en cours), temporaires .tmp-*, .migration-s3/ (journaux) ;
 *  - journal JSON du résultat (avec --appliquer : aussi écrit dans <UPLOAD_DIR>/.migration-s3/) ;
 *  - audit en lecture seule des colonnes qui stockent des noms de fichiers (clés relatives attendues).
 * Code de sortie : 0 = tout est bon ; 1 = écart / erreur de copie ; 2 = audit de la base impossible ou à revoir.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import { HeadBucketCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { PrismaClient } from "@prisma/client";
import { normaliserCle } from "../src/lib/storage/cle";
import { creerStockageLocal, racineLocale } from "../src/lib/storage/local";
import { configS3DepuisEnv, creerStockageS3, estAbsentS3 } from "../src/lib/storage/s3";

const args = process.argv.slice(2);
const APPLIQUER = args.includes("--appliquer");
const SANS_CACHES = args.includes("--sans-caches");
const PARALLELE = Math.max(1, Math.min(16, Number(args.find((a) => a.startsWith("--parallele="))?.split("=")[1] ?? 4) || 4));

const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif",
  ".heic": "image/heic", ".heif": "image/heif", ".pdf": "application/pdf", ".mp4": "video/mp4", ".mov": "video/quicktime",
  ".csv": "text/csv", ".md": "text/markdown", ".txt": "text/plain",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
const typeDe = (cle: string) => TYPES[path.extname(cle).toLowerCase()] ?? "application/octet-stream";

export function aIgnorer(cle: string, sansCaches = false): boolean {
  if (cle.startsWith(".morceaux/") || cle.startsWith(".migration-s3/")) return true;
  if (path.basename(cle).startsWith(".tmp-")) return true;
  if (sansCaches && (cle.startsWith(".thumbs/") || cle.startsWith(".affichage/"))) return true;
  return false;
}

async function sha256(flux: Readable): Promise<{ hex: string; taille: number }> {
  const h = createHash("sha256");
  let taille = 0;
  for await (const m of flux) {
    const b = m as Buffer;
    taille += b.length;
    h.update(b);
  }
  return { hex: h.digest("hex"), taille };
}

type Statut = "identique" | "a-copier" | "copie" | "ecart" | "erreur" | "cle-invalide";
interface Ligne { cle: string; taille: number; statut: Statut; detail?: string }

/** Audit en LECTURE SEULE : chaque nom de fichier enregistré en base doit être une clé relative valide. */
async function auditBase(): Promise<{ colonne: string; total: number; nonConformes: { valeur: string; proposition: string | null }[] }[]> {
  const prisma = new PrismaClient();
  try {
    const plats = (valeurs: (string | null | undefined)[]) => valeurs.filter((v): v is string => typeof v === "string" && v.length > 0);
    const [docs, devis, pointages, ententes, fournisseurs, messages, leads, rendus] = await Promise.all([
      prisma.document.findMany({ select: { cheminFichier: true } }),
      prisma.quote.findMany({ where: { OR: [{ pdfCustomPath: { not: null } }, { signaturePath: { not: null } }] }, select: { pdfCustomPath: true, signaturePath: true } }),
      prisma.timeClockEntry.findMany({ where: { OR: [{ clockInPhoto: { not: null } }, { clockOutPhoto: { not: null } }] }, select: { clockInPhoto: true, clockOutPhoto: true } }),
      prisma.ententePartenaire.findMany({ where: { signaturePath: { not: null } }, select: { signaturePath: true } }),
      prisma.supplierPriceRequest.findMany({ where: { fichier: { not: null } }, select: { fichier: true } }),
      prisma.sousTraitantMessage.findMany({ select: { piecesJointes: true } }),
      prisma.lead.findMany({ select: { qualificationData: true } }),
      prisma.visualiseurRendu.findMany({ select: { beforeKey: true, afterKey: true, previewKey: true } }),
    ]);
    const colonnes: [string, string[], boolean][] = [
      ["Document.cheminFichier", plats(docs.map((d) => d.cheminFichier)), true],
      ["Quote.pdfCustomPath", plats(devis.map((d) => d.pdfCustomPath)), true],
      ["Quote.signaturePath", plats(devis.map((d) => d.signaturePath)), true],
      ["TimeClockEntry.clockInPhoto", plats(pointages.map((p) => p.clockInPhoto)), true],
      ["TimeClockEntry.clockOutPhoto", plats(pointages.map((p) => p.clockOutPhoto)), true],
      ["EntentePartenaire.signaturePath", plats(ententes.map((e) => e.signaturePath)), true],
      ["SupplierPriceRequest.fichier", plats(fournisseurs.map((f) => f.fichier)), true],
      ["SousTraitantMessage.piecesJointes[].fichier", plats(messages.flatMap((m) => (Array.isArray(m.piecesJointes) ? (m.piecesJointes as { fichier?: string }[]).map((p) => p?.fichier) : []))), true],
      ["Lead.qualificationData.reference.signatureFichier", plats(leads.map((l) => (l.qualificationData as { reference?: { signatureFichier?: string } } | null)?.reference?.signatureFichier)), true],
      ["VisualiseurRendu.beforeKey/afterKey/previewKey", plats(rendus.flatMap((r) => [r.beforeKey, r.afterKey, r.previewKey])), false],
    ];
    return colonnes.map(([colonne, valeurs, plat]) => ({
      colonne,
      total: valeurs.length,
      nonConformes: valeurs
        .filter((v) => {
          try {
            normaliserCle(v);
            return plat ? v.includes("/") : !v.startsWith("visualiseur/");
          } catch {
            return true;
          }
        })
        .slice(0, 50)
        // Les colonnes « plates » sont lues par cleTeleversement (dernier segment, comme avant) :
        // une valeur absolue reste lisible ; la proposition indique la clé qui serait gardée.
        .map((valeur) => ({ valeur, proposition: plat ? path.basename(valeur) : null })),
    }));
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  const config = configS3DepuisEnv();
  const client = new S3Client({
    region: config.region, endpoint: config.endpoint, forcePathStyle: config.forcePathStyle,
    credentials: config.accessKeyId && config.secretAccessKey ? { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey } : undefined,
    requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED",
  });
  const cible = creerStockageS3(config, client);
  const local = creerStockageLocal();
  const debut = new Date();
  process.stdout.write(`${APPLIQUER ? "APPLICATION" : "ESSAI (rien n'est écrit ; --appliquer pour copier)"} : ${racineLocale()} → s3://${config.bucket}${config.endpoint ? ` (${config.endpoint})` : ""}\n`);

  await client.send(new HeadBucketCommand({ Bucket: config.bucket })); // bucket absent / accès refusé → arrêt net

  const fichiers = (await local.list("")).filter((f) => !aIgnorer(f.cle, SANS_CACHES));
  const lignes: Ligne[] = [];

  async function traiter(f: { cle: string; taille: number }): Promise<Ligne> {
    try {
      normaliserCle(f.cle);
    } catch {
      return { cle: f.cle, taille: f.taille, statut: "cle-invalide", detail: "nom de fichier inutilisable comme clé" };
    }
    try {
      const empreinte = await sha256(createReadStream(path.join(racineLocale(), f.cle)));
      type Distant = { ContentLength?: number; Metadata?: Record<string, string> };
      let distant: Distant | null = null;
      try {
        distant = (await client.send(new HeadObjectCommand({ Bucket: config.bucket, Key: f.cle }))) as Distant;
      } catch (e) {
        if (!estAbsentS3(e)) throw e;
      }
      if (distant && distant.ContentLength === empreinte.taille) {
        const shaDistant = distant.Metadata?.sha256 ?? (await sha256(await cible.getStream(f.cle))).hex;
        if (shaDistant === empreinte.hex) return { cle: f.cle, taille: empreinte.taille, statut: "identique" };
      }
      const raison = distant ? "présent mais différent (sera remplacé par la version locale)" : "absent du bucket";
      if (!APPLIQUER) return { cle: f.cle, taille: empreinte.taille, statut: "a-copier", detail: raison };

      await client.send(new PutObjectCommand({
        Bucket: config.bucket, Key: f.cle, Body: createReadStream(path.join(racineLocale(), f.cle)), ContentLength: empreinte.taille,
        ContentType: typeDe(f.cle), Metadata: { sha256: empreinte.hex },
      }));
      const relu = await sha256(await cible.getStream(f.cle));
      if (relu.taille !== empreinte.taille || relu.hex !== empreinte.hex) {
        return { cle: f.cle, taille: empreinte.taille, statut: "ecart", detail: `relu ${relu.taille} o / ${relu.hex.slice(0, 12)} ≠ local ${empreinte.taille} o / ${empreinte.hex.slice(0, 12)}` };
      }
      return { cle: f.cle, taille: empreinte.taille, statut: "copie", detail: raison };
    } catch (e) {
      return { cle: f.cle, taille: f.taille, statut: "erreur", detail: (e as Error).message };
    }
  }

  let i = 0;
  await Promise.all(Array.from({ length: PARALLELE }, async () => {
    while (i < fichiers.length) {
      const f = fichiers[i++];
      const l = await traiter(f);
      lignes.push(l);
      if (lignes.length % 200 === 0) process.stdout.write(`  … ${lignes.length}/${fichiers.length}\n`);
    }
  }));

  const audit = await auditBase().catch((e: Error) => [{ colonne: "(audit impossible)", total: 0, nonConformes: [{ valeur: e.message, proposition: null }] }]);

  const compte = (s: Statut) => lignes.filter((l) => l.statut === s).length;
  const octets = (s: Statut) => lignes.filter((l) => l.statut === s).reduce((t, l) => t + l.taille, 0);
  const bilan = {
    mode: APPLIQUER ? "appliquer" : "essai",
    debut: debut.toISOString(),
    fin: new Date().toISOString(),
    source: racineLocale(),
    cible: { bucket: config.bucket, endpoint: config.endpoint ?? null },
    fichiers: fichiers.length,
    identiques: compte("identique"),
    aCopier: compte("a-copier"),
    copies: compte("copie"),
    ecarts: compte("ecart"),
    erreurs: compte("erreur"),
    clesInvalides: compte("cle-invalide"),
    octetsACopier: octets("a-copier") + octets("copie"),
    fichiersLocauxSupprimes: 0,
    audit: audit.map((a) => ({ colonne: a.colonne, total: a.total, nonConformes: a.nonConformes.length, exemples: a.nonConformes.slice(0, 10) })),
    problemes: lignes.filter((l) => l.statut === "ecart" || l.statut === "erreur" || l.statut === "cle-invalide"),
  };

  process.stdout.write(`\n${JSON.stringify({ ...bilan, problemes: bilan.problemes.slice(0, 50) }, null, 2)}\n`);
  if (APPLIQUER) {
    const dossier = path.join(racineLocale(), ".migration-s3");
    await mkdir(dossier, { recursive: true });
    const fichier = path.join(dossier, `journal-${debut.toISOString().replace(/[:.]/g, "-")}.json`);
    await writeFile(fichier, JSON.stringify({ ...bilan, lignes: lignes.sort((a, b) => (a.cle < b.cle ? -1 : 1)) }, null, 2));
    process.stdout.write(`Journal : ${fichier}\n`);
  }
  const auditOk = audit.every((a) => a.nonConformes.length === 0);
  process.stdout.write(
    `\n${bilan.ecarts + bilan.erreurs + bilan.clesInvalides === 0 ? "✓" : "✗"} ${bilan.identiques} identiques, ${APPLIQUER ? `${bilan.copies} copiés` : `${bilan.aCopier} à copier`}, ${bilan.ecarts} écarts, ${bilan.erreurs} erreurs, ${bilan.clesInvalides} clés invalides ; audit base : ${auditOk ? "toutes les valeurs sont des clés relatives" : "valeurs à revoir (voir audit)"}.\n`,
  );
  // 1 = écart ou erreur de copie ; 2 = copie propre mais audit de la base impossible ou à revoir.
  process.exitCode = bilan.ecarts + bilan.erreurs + bilan.clesInvalides > 0 ? 1 : auditOk ? 0 : 2;
}

if (!process.env.VITEST) {
  main().catch((e) => {
    process.stderr.write(`✗ ${(e as Error).message}\n`);
    process.exit(1);
  });
}
