/**
 * Fichiers du CRM (Document : photos et vidéos des chantiers, dossiers libres…) → bibliothèque de
 * médias de Postiz, pour les publier sur les réseaux.
 *
 *  - Envoi direct du fichier par l'API publique de Postiz (POST /upload, multipart « file »), par
 *    le réseau Docker (POSTIZ_API_URL) : rien n'a besoin d'être public sur Internet.
 *  - HEIC (iPhone) : la version affichable JPEG est envoyée (les réseaux refusent le HEIC).
 *  - Vidéo non MP4 (MOV d'iPhone…) : Postiz n'accepte que le MP4 → conversion ffmpeg dans un
 *    dossier temporaire (H.264 : simple changement de conteneur ; HEVC/autre : réencodage H.264).
 *  - Un fichier déjà envoyé n'est pas renvoyé : correspondance gardée dans AppSetting
 *    « postiz-media:<documentId> » = {id, path} (aucune migration).
 *  - L'ORIGINAL n'est que LU.
 */

import { getOrgId } from "@/lib/organisation/contexte";
import { exigerIntegration } from "@/lib/organisation/integrations";
import { execFile } from "node:child_process";
import { openAsBlob } from "node:fs";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { FichierIntrouvable, cleTeleversement, stockage } from "@/lib/storage";
import { estHeic, versionAffichable } from "@/lib/images/heic";

export interface MediaPostiz {
  id: string;
  path: string;
}

/** Postiz refuse au-delà ; les réseaux aussi (Reels/TikTok). */
const TAILLE_MAX = 1024 * 1024 * 1024;

const cle = (documentId: string) => `postiz-media:${documentId}`;

export function genreMedia(type: string | null | undefined, nom: string): "photo" | "video" | null {
  const t = (type ?? "").toLowerCase();
  if (t.startsWith("image/") || /\.(jpe?g|png|gif|webp|heic|heif)$/i.test(nom)) return "photo";
  if (t.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(nom)) return "video";
  return null;
}

function mimeDe(nom: string, type: string | null): string {
  if (type && !/heic|heif/i.test(type)) return type;
  const ext = path.extname(nom).toLowerCase();
  return (
    { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp",
      ".mp4": "video/mp4", ".mov": "video/quicktime", ".m4v": "video/mp4", ".webm": "video/webm" } as Record<string, string>
  )[ext] ?? "application/octet-stream";
}

const exec = promisify(execFile);

/** Postiz : photos ≤ 10 Mo, vidéos ≤ 1 Go (custom.upload.validation de Postiz). */
const PHOTO_MAX = 10 * 1024 * 1024;

/** Convertit une vidéo en MP4 (H.264 + AAC, faststart) dans `sortie`. H.264 = copie sans réencodage. */
async function versMp4(source: string, sortie: string): Promise<void> {
  const { stdout } = await exec("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name", "-of", "csv=p=0", source]);
  const h264 = stdout.trim() === "h264";
  await exec("ffmpeg", [
    "-nostdin", "-loglevel", "error", "-i", source,
    "-map", "0:v:0", "-map", "0:a:0?",
    ...(h264 ? ["-c:v", "copy"] : ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p"]),
    "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-map_metadata", "-1", sortie,
  ], { timeout: 30 * 60_000, maxBuffer: 10 * 1024 * 1024 });
}

/** Photo trop lourde pour Postiz → JPEG ≤ 4096 px, qualité décroissante jusqu'à passer sous 10 Mo. */
async function reduirePhoto(source: string, sortie: string): Promise<void> {
  const sharp = (await import("sharp")).default;
  for (const q of [88, 80, 70, 60]) {
    const jpeg = await sharp(source).rotate().resize({ width: 4096, height: 4096, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: q, mozjpeg: true }).toBuffer();
    if (jpeg.length <= PHOTO_MAX || q === 60) {
      await writeFile(sortie, jpeg);
      return;
    }
  }
}

/** Envoi en flux depuis le disque (openAsBlob) : une vidéo de 300 Mo n'est jamais chargée en mémoire. */
async function televerser(chemin: string, nom: string, mime: string): Promise<MediaPostiz> {
  // Opératrice : Postiz du .env (comme avant) ; autre organisation : SON Postiz (coffre, lot I0).
  const cfg = await exigerIntegration(await getOrgId(), "postiz");
  const cleApi = cfg.apiKey;
  if (!cleApi) throw new Error("POSTIZ_API_KEY manquant");
  const base = (cfg.apiUrl || "http://postiz:5000/api/public/v1").replace(/\/$/, "");
  const form = new FormData();
  form.append("file", await openAsBlob(chemin, { type: mime }), nom);
  const res = await fetch(`${base}/upload`, {
    method: "POST",
    headers: { Authorization: cleApi },
    body: form,
    signal: AbortSignal.timeout(20 * 60_000),
    cache: "no-store",
  });
  const texte = await res.text();
  if (!res.ok) throw new Error(`Postiz ${res.status} ${texte.slice(0, 300)}`);
  const m = JSON.parse(texte) as { id?: string; path?: string };
  if (!m.id || !m.path) throw new Error("Postiz : réponse d'envoi inattendue");
  return { id: m.id, path: m.path };
}

/** Envoie un Document du CRM dans la bibliothèque de Postiz (ou retrouve l'envoi précédent). */
export async function documentVersPostiz(documentId: string, opts: { forcer?: boolean } = {}): Promise<MediaPostiz & { deja: boolean; nom: string }> {
  const doc = await (await prismaOrg()).db.document.findUnique({ where: { id: documentId }, select: { id: true, nom: true, cheminFichier: true, type: true } });
  if (!doc) throw new Error(`Fichier introuvable : ${documentId}`);
  const genre = genreMedia(doc.type, doc.nom);
  if (!genre) throw new Error(`« ${doc.nom} » n'est ni une photo ni une vidéo`);

  if (!opts.forcer) {
    const deja = await (await reglagesOrg()).lire(cle(doc.id));
    if (deja !== null) {
      try {
        const m = JSON.parse(deja) as MediaPostiz;
        if (m.id && m.path) return { ...m, deja: true, nom: doc.nom };
      } catch {
        // valeur abîmée : on renvoie
      }
    }
  }

  const st = stockage();
  let cleSource = cleTeleversement(doc.cheminFichier);
  let nom = path.basename(doc.nom);
  let mime = mimeDe(doc.nom, doc.type);
  if (estHeic(doc.type, doc.nom)) {
    cleSource = await versionAffichable(doc.cheminFichier);
    nom = `${nom.replace(/\.(heic|heif)$/i, "")}.jpg`;
    mime = "image/jpeg";
  }
  const infos = await st.stat(cleSource);
  if (!infos) throw new FichierIntrouvable(cleSource);
  const taille = infos.taille;
  if (taille > TAILLE_MAX) throw new Error(`« ${doc.nom} » dépasse 1 Go`);

  // Original jamais modifié : toute conversion va dans un dossier temporaire, effacé après l'envoi.
  const source = await st.versFichierLocal(cleSource);
  let chemin = source.chemin;
  const dossier = await mkdtemp(path.join(tmpdir(), "postiz-")).catch(async (e) => {
    await source.nettoyer();
    throw e;
  });
  try {
    if (genre === "video" && mime !== "video/mp4") {
      const sortie = path.join(dossier, "video.mp4");
      await versMp4(chemin, sortie);
      chemin = sortie;
      nom = `${nom.replace(/\.[^./]+$/, "")}.mp4`;
      mime = "video/mp4";
    } else if (genre === "photo" && (taille > PHOTO_MAX || !["image/jpeg", "image/png", "image/gif", "image/webp"].includes(mime))) {
      const sortie = path.join(dossier, "photo.jpg");
      await reduirePhoto(chemin, sortie);
      chemin = sortie;
      nom = `${nom.replace(/\.[^./]+$/, "")}.jpg`;
      mime = "image/jpeg";
    }
    if ((await stat(chemin)).size > TAILLE_MAX) throw new Error(`« ${doc.nom} » dépasse 1 Go après conversion`);
    const m = await televerser(chemin, nom, mime);
    await (await reglagesOrg()).ecrire(cle(doc.id), JSON.stringify(m));
    return { ...m, deja: false, nom: doc.nom };
  } finally {
    await rm(dossier, { recursive: true, force: true });
    await source.nettoyer();
  }
}

export interface FichierMedia {
  id: string;
  nom: string;
  genre: "photo" | "video";
  taille: number | null;
  date: string;
  categorie: string;
  projet: string | null;
  client: string | null;
  dossier: string | null;
  dejaDansPostiz: string | null;
}

/** Photos et vidéos du CRM, les plus récentes d'abord (prisLe, sinon date d'ajout). */
export async function chercherFichiersMedias(f: {
  recherche?: string;
  projetId?: string;
  clientId?: string;
  dossierId?: string;
  genre?: "photo" | "video";
  depuis?: Date;
  limite?: number;
}): Promise<FichierMedia[]> {
  const q = f.recherche?.trim();
  const genres = f.genre === "photo" ? ["image/"] : f.genre === "video" ? ["video/"] : ["image/", "video/"];
  const docs = await (await prismaOrg()).db.document.findMany({
    where: {
      AND: [
        { OR: genres.map((g) => ({ type: { startsWith: g } })) },
        f.projetId ? { projectId: f.projetId } : {},
        f.clientId ? { clientId: f.clientId } : {},
        f.dossierId ? { folderId: f.dossierId } : {},
        f.depuis ? { createdAt: { gte: f.depuis } } : {},
        q
          ? {
              OR: [
                { nom: { contains: q, mode: "insensitive" } },
                { project: { name: { contains: q, mode: "insensitive" } } },
                { client: { name: { contains: q, mode: "insensitive" } } },
                { folder: { nom: { contains: q, mode: "insensitive" } } },
              ],
            }
          : {},
      ],
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(200, Math.max(1, f.limite ?? 30)),
    select: {
      id: true, nom: true, type: true, taille: true, categorie: true, createdAt: true, prisLe: true,
      project: { select: { name: true } }, client: { select: { name: true } }, folder: { select: { nom: true } },
    },
  });
  const envois = await (await reglagesOrg()).parCles(docs.map((d) => cle(d.id)));
  const parCle = new Map(envois.map((e) => [e.key, e.value]));
  return docs.map((d) => {
    let deja: string | null = null;
    const v = parCle.get(cle(d.id));
    if (v) try { deja = (JSON.parse(v) as MediaPostiz).path ?? null; } catch { deja = null; }
    return {
      id: d.id,
      nom: d.nom,
      genre: genreMedia(d.type, d.nom) ?? "photo",
      taille: d.taille,
      date: (d.prisLe ?? d.createdAt).toISOString(),
      categorie: d.categorie,
      projet: d.project?.name ?? null,
      client: d.client?.name ?? null,
      dossier: d.folder?.nom ?? null,
      dejaDansPostiz: deja,
    };
  });
}
