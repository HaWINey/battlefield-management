/**
 * Téléversement par JETON (vidéothèque, phase 1 — 2026-12-01) : un fichier entre dans Fichiers sans session de
 * navigateur, en deux étapes. Sert à Claude (connecteur MCP : il ne peut pas passer des Mo en paramètre d'outil) ET à la
 * zone glisser-déposer des réglages de la vidéothèque : un seul chemin pour les deux.
 *
 *   1. preparerTeleversement (session ou acteur MCP) : nom, type, taille annoncés → lien d'envoi à usage unique.
 *   2. PUT /api/televersement/<uploadId>/<jeton> (sans session : le jeton fait l'accès) : octets bruts, d'un bloc, ou en
 *      morceaux à la suite (?debut=<octets déjà envoyés>) pour un fichier de plus de 90 Mo (tunnel Cloudflare).
 *   3. confirmerTeleversement (session ou acteur MCP) : taille, type RÉEL (premiers octets), sha256 ; vidéo : durée,
 *      dimensions, boîte moov mise en tête, image d'aperçu ; puis le Document est créé.
 *
 * Sécurité : jeton aléatoire de 32 octets dont seule l'empreinte est gardée ; lié à l'organisation, à l'utilisateur,
 * à la taille et au type annoncés ; 15 minutes ; fermé dès qu'un envoi d'un bloc commence ou que le dernier octet est
 * reçu (tout nouvel essai = 403). Rien n'entre dans Fichiers avant la confirmation. État sur le disque local
 * (uploads/.televersements), comme les envois par morceaux : aucune table.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, readdir, readFile, rename, rm, stat, statfs, truncate, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Role } from "@prisma/client";
import { journal } from "@/lib/journal";
import { prismaOrg } from "@/lib/organisation/db";
import { dossierDeTravail, nouvelleCle, stockage } from "@/lib/storage";
import { envoiFichierPermis } from "@/lib/securite/acces-projet";
import { creerDocumentTeleverse, nomInterne, type LiensDocument } from "./televersement";
import { OCTETS_SIGNATURE, moovEnTete, typeReel, typeVerifie, type MimePermis } from "./signature";
import { assurerFaststart, boitesDuFichier, extraireApercu, sonderVideo } from "./video-outils";
import {
  DUREE_CONFIRMATION_MS,
  DUREE_JETON_MS,
  MAX_OCTETS_JETON,
  commandeEnvoi,
  decisionSuite,
  demandeValide,
  empreinteJeton,
  jetonValide,
  nomApercu,
  nomDepuisUrl,
} from "./televersement-regles";
import { urlApp } from "@/lib/config/url-app";

export const NOM_DOSSIER_VIDEOTHEQUE = "Vidéothèque";
const MARGE_DISQUE = 10 * 1024 * 1024 * 1024;
const MENAGE_MS = 24 * 3_600_000;
const ID_VALIDE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const JETON_VALIDE = /^[0-9a-f]{64}$/;

interface Meta {
  orgId: string;
  userId: string;
  nom: string;
  mime: MimePermis;
  taille: number;
  sha256: string | null;
  liens: LiensDocument;
  empreinte: string;
  creeLe: number;
}

export interface Qui {
  id: string;
  role: Role;
}

/** Refus d'un envoi : `status` HTTP pour la route (403 = lien inconnu, expiré ou déjà utilisé). */
export class RefusTeleversement extends Error {
  constructor(message: string, public status: number, public attendu?: number) {
    super(message);
  }
}

const dossier = () => dossierDeTravail(".televersements");
const chemins = (d: string, id: string) => ({ meta: path.join(d, `${id}.json`), part: path.join(d, `${id}.part`), clos: path.join(d, `${id}.clos`), verrou: path.join(d, `${id}.verrou`) });

async function menage(d: string): Promise<void> {
  try {
    const limite = Date.now() - MENAGE_MS;
    for (const n of await readdir(d)) {
      const p = path.join(d, path.basename(n));
      const s = await stat(p).catch(() => null);
      if (s && s.mtimeMs < limite) await rm(p, { force: true });
    }
  } catch (e) {
    journal.error("[televersement] ménage :", (e as Error).message);
  }
}

async function lireMeta(d: string, id: string): Promise<Meta | null> {
  if (!ID_VALIDE.test(id)) return null;
  const brut = await readFile(chemins(d, id).meta, "utf8").catch(() => null);
  if (!brut) return null;
  try {
    return JSON.parse(brut) as Meta;
  } catch {
    return null;
  }
}

const existe = (p: string) => stat(p).then(() => true, () => false);
const base = () => urlApp();

// --- Où ranger le fichier ---------------------------------------------------------------------------------------

/** Dossier « Vidéothèque » de l'organisation (racine de Fichiers), créé au besoin. */
export async function dossierVideotheque(userId: string): Promise<string> {
  const { db, orgId } = await prismaOrg();
  const f = await db.folder.findFirst({ where: { nom: NOM_DOSSIER_VIDEOTHEQUE, parentId: null, clientId: null, projectId: null, leadId: null }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (f) return f.id;
  return (await db.folder.create({ data: { organizationId: orgId, nom: NOM_DOSSIER_VIDEOTHEQUE, createdById: userId }, select: { id: true } })).id;
}

export interface Rangement {
  dossierId?: string | null;
  clientId?: string | null;
  projectId?: string | null;
  leadId?: string | null;
}

/**
 * Liens du futur Document. Rien de précisé → dossier « Vidéothèque ». Un dossier, un client, un projet ou un lead
 * précisé doit exister dans l'organisation active (prismaOrg) et être permis à l'utilisateur.
 */
async function liensDe(r: Rangement, qui: Qui): Promise<{ ok: true; liens: LiensDocument } | { ok: false; error: string }> {
  const propre = (v: string | null | undefined) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const liens: LiensDocument = { clientId: propre(r.clientId), projectId: propre(r.projectId), leadId: propre(r.leadId), folderId: propre(r.dossierId), scheduleTaskId: null, dailyLogId: null, categorie: null };
  const db = (await prismaOrg()).db;
  if (liens.folderId && !(await db.folder.findUnique({ where: { id: liens.folderId }, select: { id: true } }))) return { ok: false, error: "Dossier introuvable." };
  if (liens.clientId && !(await db.client.findUnique({ where: { id: liens.clientId }, select: { id: true } }))) return { ok: false, error: "Client introuvable." };
  if (liens.projectId && !(await db.project.findUnique({ where: { id: liens.projectId }, select: { id: true } }))) return { ok: false, error: "Projet introuvable." };
  if (liens.leadId && !(await db.lead.findUnique({ where: { id: liens.leadId }, select: { id: true } }))) return { ok: false, error: "Lead introuvable." };
  if (!(await envoiFichierPermis(qui, liens))) return { ok: false, error: "Accès refusé : ton rôle ne permet pas de ranger un fichier à cet endroit." };
  if (!liens.folderId && !liens.clientId && !liens.projectId && !liens.leadId) liens.folderId = await dossierVideotheque(qui.id);
  return { ok: true, liens };
}

// --- 1. Préparer ------------------------------------------------------------------------------------------------

export type ResultatPreparation =
  | { ok: true; uploadId: string; uploadUrl: string; methode: "PUT"; expireLe: string; commande: string; suite: string }
  | { ok: false; error: string };

export async function preparerTeleversement(e: { nom?: unknown; mime?: unknown; taille?: unknown; sha256?: unknown } & Rangement, qui: Qui): Promise<ResultatPreparation> {
  const v = demandeValide(e);
  if (!v.ok) return v;
  const l = await liensDe(e, qui);
  if (!l.ok) return l;
  const { orgId } = await prismaOrg();
  // Forfait de l'organisation (taille par fichier, espace restant) : refus tout de suite plutôt qu'après l'envoi.
  const { regleStockage } = await import("@/lib/acces/stockage");
  await (await regleStockage(orgId))?.verifier(v.demande.taille, 0);
  const d = await dossier();
  await menage(d);
  const disque = await statfs(d);
  if (disque.bavail * disque.bsize < v.demande.taille + MARGE_DISQUE) return { ok: false, error: "Espace disque insuffisant sur le serveur pour ce fichier." };

  const uploadId = randomUUID();
  const jeton = randomBytes(32).toString("hex");
  const creeLe = Date.now();
  const c = chemins(d, uploadId);
  const meta: Meta = { orgId, userId: qui.id, ...v.demande, liens: l.liens, empreinte: empreinteJeton(jeton), creeLe };
  await writeFile(c.part, Buffer.alloc(0), { flag: "wx" });
  await writeFile(c.meta, JSON.stringify(meta), { flag: "wx", mode: 0o600 });
  const uploadUrl = `${base()}/api/televersement/${uploadId}/${jeton}`;
  return {
    ok: true,
    uploadId,
    uploadUrl,
    methode: "PUT",
    expireLe: new Date(creeLe + DUREE_JETON_MS).toISOString(),
    commande: commandeEnvoi(v.demande.nom, uploadUrl, v.demande.taille),
    suite: "Lancer la commande depuis le dossier du fichier, puis appeler la confirmation avec uploadId. Le lien ne sert qu'une fois et expire dans 15 minutes.",
  };
}

// --- 2. Recevoir (route publique) -------------------------------------------------------------------------------

/** Écrit le flux dans le fichier à partir de `position`, sans jamais dépasser `max` octets. Renvoie les octets écrits, ou « trop ». */
async function ecrireFlux(corps: ReadableStream<Uint8Array>, chemin: string, position: number, max: number): Promise<number | "trop"> {
  const fh = await open(chemin, "r+");
  const lecteur = corps.getReader();
  let n = 0;
  try {
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      if (n + value.length > max) {
        await lecteur.cancel().catch(() => undefined);
        return "trop";
      }
      await fh.write(value, 0, value.length, position + n);
      n += value.length;
    }
    return n;
  } finally {
    await fh.close();
  }
}

const REFUS_LIEN = "Lien d'envoi invalide, expiré ou déjà utilisé.";

/**
 * Reçoit les octets. `debut` null = envoi d'un seul bloc (le lien est fermé dès le début : un 2e essai = 403) ;
 * sinon morceau à la suite (refusé s'il n'est pas le suivant ; le lien se ferme au dernier octet).
 * Taille différente de celle annoncée → refus, fichier effacé, lien fermé.
 */
export async function recevoirTeleversement(uploadId: string, jeton: string, e: { debut: number | null; longueurAnnoncee: number | null; corps: ReadableStream<Uint8Array> | null }): Promise<{ recu: number; complet: boolean }> {
  const d = await dossier();
  const meta = JETON_VALIDE.test(jeton) ? await lireMeta(d, uploadId) : null;
  if (!meta || !jetonValide(jeton, meta.empreinte)) throw new RefusTeleversement(REFUS_LIEN, 403);
  const c = chemins(d, uploadId);
  if (Date.now() > meta.creeLe + DUREE_JETON_MS || (await existe(c.clos))) throw new RefusTeleversement(REFUS_LIEN, 403);
  if (!e.corps) throw new RefusTeleversement("Corps vide : envoyer les octets du fichier (curl --data-binary @fichier).", 400);
  const fermer = () => writeFile(c.clos, "", { flag: "wx" }).then(() => true, () => false);
  const jeter = async (message: string) => {
    await fermer();
    await rm(c.part, { force: true });
    return new RefusTeleversement(message, 400);
  };

  if (e.debut === null) {
    // Un seul bloc : le lien est consommé AVANT de lire le corps (deux envois simultanés : un seul passe).
    if (!(await fermer())) throw new RefusTeleversement(REFUS_LIEN, 403);
    if (e.longueurAnnoncee !== null && e.longueurAnnoncee !== meta.taille) {
      await rm(c.part, { force: true });
      throw new RefusTeleversement(`Taille différente de celle annoncée (${meta.taille} octets attendus, ${e.longueurAnnoncee} envoyés). Recommencer la préparation.`, 400);
    }
    const n = await ecrireFlux(e.corps, c.part, 0, meta.taille).catch(() => -1);
    if (n !== meta.taille) {
      await rm(c.part, { force: true });
      throw new RefusTeleversement(`Taille différente de celle annoncée (${meta.taille} octets attendus). Recommencer la préparation.`, 400);
    }
    return { recu: n, complet: true };
  }

  // Morceaux : un seul à la fois.
  if (!Number.isInteger(e.debut) || e.debut < 0) throw new RefusTeleversement("Paramètre debut invalide.", 400);
  try {
    await writeFile(c.verrou, "", { flag: "wx" });
  } catch {
    throw new RefusTeleversement("Un morceau de cet envoi est déjà en cours de réception.", 409);
  }
  try {
    const deja = (await stat(c.part)).size;
    const decision = decisionSuite(deja, e.debut, meta.taille);
    if (decision === "complet") throw new RefusTeleversement(REFUS_LIEN, 403);
    if (decision === "hors-ordre") throw new RefusTeleversement(`Morceau hors de l'ordre : le suivant doit commencer à l'octet ${deja}.`, 409, deja);
    let n: number | "trop";
    try {
      n = await ecrireFlux(e.corps, c.part, deja, meta.taille - deja);
    } catch (err) {
      // Connexion coupée au milieu d'un morceau : on revient à l'état d'avant, le morceau peut être renvoyé.
      await truncate(c.part, deja).catch(() => undefined);
      throw err;
    }
    if (n === "trop") throw await jeter(`Taille différente de celle annoncée (plus de ${meta.taille} octets). Recommencer la préparation.`);
    const recu = deja + n;
    if (recu === meta.taille) await fermer();
    return { recu, complet: recu === meta.taille };
  } finally {
    await rm(c.verrou, { force: true });
  }
}

// --- 3. Confirmer -----------------------------------------------------------------------------------------------

export type ResultatFichier =
  | { ok: true; documentId: string; posterId: string | null; nom: string; type: MimePermis; taille: number; duree: number | null; dimensions: { largeur: number; hauteur: number } | null; faststart: "deja" | "corrige" | "inchange" | null; dossierId: string | null }
  | { ok: false; error: string };

async function sha256Fichier(chemin: string): Promise<string> {
  const h = createHash("sha256");
  for await (const m of createReadStream(chemin)) h.update(m as Buffer);
  return h.digest("hex");
}

async function premiersOctets(chemin: string): Promise<Buffer> {
  const fh = await open(chemin, "r");
  try {
    const b = Buffer.alloc(OCTETS_SIGNATURE);
    const { bytesRead } = await fh.read(b, 0, OCTETS_SIGNATURE, 0);
    return b.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

/**
 * Fichier local complet → Document (et image d'aperçu pour une vidéo). Le fichier local est consommé (déplacé au
 * stockage, ou effacé en cas de refus). Passe par stockage() : quota et taille maximale du forfait s'appliquent.
 */
async function rangerFichier(e: { chemin: string; nom: string; type: MimePermis; sha256: string | null; liens: LiensDocument; userId: string }): Promise<ResultatFichier> {
  const refus = async (error: string): Promise<ResultatFichier> => {
    await rm(e.chemin, { force: true });
    return { ok: false, error };
  };
  if (e.sha256 && (await sha256Fichier(e.chemin)) !== e.sha256) return refus("Fichier refusé : son empreinte sha256 n'est pas celle annoncée (fichier abîmé pendant l'envoi ?).");

  let infos: Awaited<ReturnType<typeof sonderVideo>> = null;
  let faststart: "deja" | "corrige" | "inchange" | null = null;
  const apercu = `${e.chemin}.apercu.jpg`;
  let apercuPret = false;
  if (e.type.startsWith("video/")) {
    infos = await sonderVideo(e.chemin);
    if (!infos) return refus("Vidéo illisible : aucune piste vidéo lue par ffprobe.");
    if (moovEnTete(await boitesDuFichier(e.chemin)) === true) faststart = "deja";
    else faststart = (await assurerFaststart(e.chemin, e.type as "video/mp4" | "video/quicktime")) ? "corrige" : "inchange";
    apercuPret = await extraireApercu(e.chemin, apercu, infos.duree);
  }

  try {
    const taille = (await stat(e.chemin)).size;
    const cle = await nouvelleCle(nomInterne(e.nom));
    await stockage().putFichier(cle, e.chemin, e.type, { deplacer: true });
    const doc = await creerDocumentTeleverse({ storedName: cle, nom: e.nom, type: e.type, taille, liens: e.liens, userId: e.userId, prisLe: null });
    let posterId: string | null = null;
    if (apercuPret) {
      try {
        const tailleApercu = (await stat(apercu)).size;
        const cleApercu = await nouvelleCle(nomInterne("apercu.jpg"));
        await stockage().putFichier(cleApercu, apercu, "image/jpeg", { deplacer: true });
        posterId = (await creerDocumentTeleverse({ storedName: cleApercu, nom: nomApercu(e.nom), type: "image/jpeg", taille: tailleApercu, liens: { ...e.liens, categorie: "PHOTO" }, userId: e.userId, prisLe: null })).id;
      } catch (err) {
        // L'aperçu est un plus : la vidéo est déjà rangée, on ne la refuse pas pour son image.
        journal.warn("[televersement] image d'aperçu non rangée :", (err as Error).message);
      }
    }
    return {
      ok: true, documentId: doc.id, posterId, nom: e.nom, type: e.type, taille,
      duree: infos?.duree ?? null, dimensions: infos ? { largeur: infos.largeur, hauteur: infos.hauteur } : null, faststart, dossierId: doc.folderId,
    };
  } finally {
    await rm(apercu, { force: true });
    await rm(e.chemin, { force: true });
  }
}

export async function confirmerTeleversement(uploadId: string, qui: Qui): Promise<ResultatFichier> {
  const d = await dossier();
  const meta = await lireMeta(d, uploadId);
  const { orgId } = await prismaOrg();
  // Même organisation ET même personne que la préparation ; sinon l'envoi « n'existe pas ».
  if (!meta || meta.orgId !== orgId || meta.userId !== qui.id || Date.now() > meta.creeLe + DUREE_CONFIRMATION_MS) {
    return { ok: false, error: "Envoi inconnu ou expiré : refaire la préparation." };
  }
  const c = chemins(d, uploadId);
  if (await existe(c.verrou)) return { ok: false, error: "L'envoi est encore en cours : réessayer dans un instant." };
  const recu = (await stat(c.part).catch(() => null))?.size ?? 0;
  if (recu !== meta.taille) {
    return { ok: false, error: recu === 0 ? "Aucun fichier reçu pour cet envoi (ou envoi refusé) : lancer la commande d'envoi, ou refaire la préparation." : `Fichier incomplet : ${recu} octets reçus sur ${meta.taille}.` };
  }
  const nettoyer = () => Promise.all([rm(c.meta, { force: true }), rm(c.clos, { force: true }), rm(c.part, { force: true })]);
  const v = typeVerifie(meta.mime, await premiersOctets(c.part));
  if (!v.ok) {
    await nettoyer();
    return v;
  }
  // Fermé pour de bon avant de ranger : une 2e confirmation du même envoi ne trouve plus rien.
  await writeFile(c.clos, "", { flag: "a" });
  const fichier = `${c.part}.confirme`;
  try {
    await rename(c.part, fichier);
  } catch {
    return { ok: false, error: "Cet envoi est déjà confirmé." };
  }
  try {
    return await rangerFichier({ chemin: fichier, nom: meta.nom, type: v.type, sha256: meta.sha256, liens: meta.liens, userId: qui.id });
  } finally {
    await nettoyer();
  }
}

// --- Importer d'un lien -----------------------------------------------------------------------------------------

const DELAI_IMPORT_MS = 60_000;

/**
 * Même résultat à partir d'un lien https PUBLIC : hôte résolu en adresses publiques seulement (aucun réseau privé ni
 * local : lib/marque/site-sur.ts), redirections revérifiées une à une, 300 Mo et 60 secondes au plus.
 */
export async function importerDepuisUrl(e: { url?: unknown; nom?: unknown } & Rangement, qui: Qui): Promise<ResultatFichier> {
  const brute = typeof e.url === "string" ? e.url.trim() : "";
  if (!/^https:\/\//i.test(brute)) return { ok: false, error: "Lien refusé : il doit commencer par https://." };
  const l = await liensDe(e, qui);
  if (!l.ok) return l;
  const { UrlRefusee, verifierUrl } = await import("@/lib/marque/site-sur");
  const d = await dossier();
  await menage(d);
  const chemin = path.join(d, `${randomUUID()}.import`);
  const ctrl = new AbortController();
  const minuterie = setTimeout(() => ctrl.abort(), DELAI_IMPORT_MS);
  try {
    let url = brute;
    let reponse: Response | null = null;
    let finale: URL | null = null;
    for (let saut = 0; saut <= 3 && !reponse; saut++) {
      const u = await verifierUrl(url);
      if (u.protocol !== "https:") throw new UrlRefusee("seulement https");
      const r = await fetch(u, { redirect: "manual", signal: ctrl.signal, headers: { "user-agent": "Mozilla/5.0 (compatible; BattlefieldFichiers/1.0)", accept: "*/*" } });
      if (r.status >= 300 && r.status < 400) {
        const loc = r.headers.get("location");
        if (!loc) throw new UrlRefusee("redirection sans destination");
        url = new URL(loc, u).toString();
        continue;
      }
      if (!r.ok || !r.body) throw new UrlRefusee(`réponse ${r.status}`);
      reponse = r;
      finale = u;
    }
    if (!reponse || !finale || !reponse.body) throw new UrlRefusee("trop de redirections");
    const annonce = Number(reponse.headers.get("content-length"));
    if (Number.isFinite(annonce) && annonce > MAX_OCTETS_JETON) return { ok: false, error: `Fichier trop gros : au plus ${MAX_OCTETS_JETON / (1024 * 1024)} Mo.` };
    await writeFile(chemin, Buffer.alloc(0), { flag: "wx" });
    const n = await ecrireFlux(reponse.body as ReadableStream<Uint8Array>, chemin, 0, MAX_OCTETS_JETON);
    if (n === "trop") return { ok: false, error: `Fichier trop gros : au plus ${MAX_OCTETS_JETON / (1024 * 1024)} Mo.` };
    if (n === 0) return { ok: false, error: "Le lien ne renvoie aucun contenu." };
    const type = typeReel(await premiersOctets(chemin));
    if (!type) return { ok: false, error: "Fichier refusé : le lien ne mène ni à une vidéo MP4 / MOV ni à une image JPEG / PNG (une page YouTube n'est pas un fichier vidéo)." };
    const { orgId } = await prismaOrg();
    const { regleStockage } = await import("@/lib/acces/stockage");
    await (await regleStockage(orgId))?.verifier(n, 0);
    const nom = nomDepuisUrl(finale, type, typeof e.nom === "string" ? e.nom : null);
    return await rangerFichier({ chemin, nom, type, sha256: null, liens: l.liens, userId: qui.id });
  } catch (err) {
    if (err instanceof UrlRefusee) return { ok: false, error: err.message };
    if ((err as Error).name === "AbortError" || ctrl.signal.aborted) return { ok: false, error: "Téléchargement trop long (plus de 60 secondes) : téléverser le fichier à la place." };
    const code = (err as { code?: string } | null)?.code;
    if (code === "ESPACE_PLEIN" || code === "QUOTA_DEPASSE") throw err;
    journal.warn("[televersement] import d'un lien échoué :", (err as Error).message);
    return { ok: false, error: "Téléchargement impossible depuis ce lien." };
  } finally {
    clearTimeout(minuterie);
    await rm(chemin, { force: true });
  }
}
