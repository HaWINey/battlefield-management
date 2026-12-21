import { journal } from "@/lib/journal";
/**
 * Téléversement de fichiers — partagé par /api/upload (envoi d'un coup) et
 * /api/upload/morceaux (gros fichiers envoyés par morceaux).
 *
 * Pourquoi des morceaux : le tunnel Cloudflare refuse toute requête de plus de
 * ~100 Mo. Un fichier plus gros est donc découpé par le navigateur en morceaux de
 * 4 Mo, ajoutés UN PAR UN, dans l'ordre, à un fichier temporaire
 * (uploads/.morceaux/<id>.part). Ajout seulement : un morceau renvoyé (nouvel
 * essai après une coupure) est reconnu et ignoré, un morceau sauté est refusé —
 * le fichier ne peut donc jamais contenir de trou. À la fin, taille vérifiée,
 * puis rangé au stockage (lib/storage : renommage sur disque en local) comme un téléversement ordinaire.
 */
import { open, readdir, readFile, rm, stat, statfs, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { dossierDeTravail, nouvelleCle, stockage } from "@/lib/storage";
import { extractTakenAt } from "@/lib/exif";
import { classifyDocument } from "@/lib/doc-classify";
import { nomSeul } from "@/lib/fichiers/arborescence";
import { dejaRecu, estConflitIdClient, MESSAGE_AUTRE } from "@/lib/hors-ligne/serveur";
import { premierIntrouvable } from "@/lib/organisation/exiger";
import { estEspacePlein } from "@/lib/acces/erreurs";

/** 4 Mo : rafales courtes, pour ne pas saturer la connexion de l'ordinateur qui envoie. */
export const TAILLE_MORCEAU = 4 * 1024 * 1024;
/** Plafond par fichier (garde-fou disque, pas une limite du tunnel). */
export const MAX_FICHIER_OCTETS = 5 * 1024 * 1024 * 1024;
/** On refuse de commencer si le disque n'aurait plus cette marge après le fichier. */
const MARGE_DISQUE = 10 * 1024 * 1024 * 1024;
/** Envois abandonnés (onglet fermé…) effacés après ce délai. */
const DUREE_VIE_MS = 24 * 3_600_000;

const CATS = ["FACTURE", "SOUMISSION", "RAPPORT", "PHOTO", "AUTRE"] as const;

export interface LiensDocument {
  clientId: string | null;
  projectId: string | null;
  scheduleTaskId: string | null;
  dailyLogId: string | null;
  folderId: string | null;
  leadId: string | null;
  categorie: (typeof CATS)[number] | null;
}

/** Liens d'un téléversement, depuis un FormData ou un objet JSON (valeurs vides → null). */
export function lireLiens(lire: (cle: string) => unknown): LiensDocument {
  const texte = (cle: string) => {
    const v = lire(cle);
    return typeof v === "string" && v.length > 0 ? v : null;
  };
  const categorieForcee = lire("categorie");
  return {
    clientId: texte("clientId"),
    projectId: texte("projectId"),
    scheduleTaskId: texte("scheduleTaskId"),
    dailyLogId: texte("dailyLogId"),
    folderId: texte("folderId"),
    leadId: texte("leadId"),
    categorie: CATS.find((c) => c === categorieForcee) ?? null,
  };
}

/** Nom interne d'un nouveau fichier : identifiant aléatoire + extension d'origine. */
export function nomInterne(nomOriginal: string): string {
  return `${randomUUID()}${path.extname(nomOriginal)}`;
}

/**
 * Audit 2e organisation (C4) : chaque lien reçu (client, projet, tâche, journal, dossier, prospect, soumission) doit
 * exister dans l'organisation du client `db`, AVANT d'écrire le fichier ou le Document. Postgres ne vérifie pas
 * l'organisation d'une clé étrangère : sans ce contrôle, un Document de B pointait vers un dossier de A (et entrait
 * dans le portail des sous-traitants de A). Rend le message « … introuvable. » du premier lien absent, ou null.
 */
export async function lienIntrouvable(db: PrismaClient, l: Omit<LiensDocument, "categorie">, quoteId?: string | null): Promise<string | null> {
  return premierIntrouvable(db, [
    ["client", l.clientId, "Client"],
    ["project", l.projectId, "Projet"],
    ["scheduleTask", l.scheduleTaskId, "Tâche"],
    ["dailyLog", l.dailyLogId, "Journal de chantier"],
    ["folder", l.folderId, "Dossier"],
    ["lead", l.leadId, "Prospect"],
    ["quote", quoteId, "Soumission"],
  ]);
}

/** Lève ErreurEnvoi 404 si un lien n'est pas dans l'organisation de `db`. */
export async function exigerLiensDansOrg(db: PrismaClient, l: Omit<LiensDocument, "categorie">, quoteId?: string | null): Promise<void> {
  const manque = await lienIntrouvable(db, l, quoteId);
  if (manque) throw new ErreurEnvoi(manque, 404);
}

/**
 * Quota du forfait (module 13 R9) vérifié AVANT d'accepter un envoi : taille max par fichier, puis espace restant.
 * Organisation sans limite (Exemple) : rien. EspacePlein → ErreurEnvoi 413 (message du quota).
 */
export async function exigerPlaceStockage(orgId: string, taille: number): Promise<void> {
  const { regleStockage } = await import("@/lib/acces/stockage");
  const regle = await regleStockage(orgId);
  if (!regle) return;
  try {
    await regle.verifier(taille, 0);
  } catch (e) {
    if (estEspacePlein(e)) throw new ErreurEnvoi((e as Error).message, 413);
    throw e;
  }
}

/**
 * Fichier déposé dans un dossier de client / projet / prospect sans autre lien : il prend le lien
 * du dossier (il apparaît sur la fiche et part avec le client).
 */
async function avecLienDuDossier(l: LiensDocument, db: PrismaClient): Promise<LiensDocument> {
  if (!l.folderId || l.clientId || l.projectId || l.leadId) return l;
  const f = await db.folder.findUnique({ where: { id: l.folderId }, select: { clientId: true, projectId: true, leadId: true } });
  if (!f) return l;
  if (f.projectId) return { ...l, projectId: f.projectId };
  if (f.clientId) return { ...l, clientId: f.clientId };
  if (f.leadId) return { ...l, leadId: f.leadId };
  return l;
}

/** Crée le Document d'un fichier DÉJÀ rangé au stockage sous `storedName`. */
export async function creerDocumentTeleverse(e: {
  storedName: string;
  nom: string;
  type: string | null;
  taille: number;
  liens: LiensDocument;
  userId: string;
  /** Contenu (petit fichier) ou chemin local (gros fichier) pour lire la date EXIF des photos. */
  source?: Buffer | string;
  /** Date EXIF déjà lue (envoi par morceaux : lue avant de ranger le fichier). */
  prisLe?: Date | null;
  /** Organisation du document (défaut : organisation active). */
  orgId?: string;
  /** Lot 5 (L5-02) : clé d'idempotence du téléphone, déjà validée (lib/hors-ligne/serveur.ts `lireIdClient`). */
  idClient?: string | null;
}) {
  // Photos : date de prise de vue depuis l'EXIF (la chronologie s'en sert).
  const prisLe = e.prisLe !== undefined ? e.prisLe : e.type?.startsWith("image/") && e.source !== undefined ? await extractTakenAt(e.source) : null;
  const { db, orgId } = e.orgId ? { db: prismaPourOrg(prisma, e.orgId), orgId: e.orgId } : await prismaOrg();
  // Dernier garde (les routes vérifient AVANT d'écrire le fichier) : aucun Document vers un objet d'une autre organisation.
  await exigerLiensDansOrg(db, e.liens);
  const { categorie, ...liens } = await avecLienDuDossier(e.liens, db);
  try {
    return await db.document.create({
      data: {
        organizationId: orgId,
        nom: e.nom,
        cheminFichier: e.storedName,
        type: e.type,
        taille: e.taille,
        categorie: categorie ?? classifyDocument(e.nom, e.type),
        prisLe,
        ...liens,
        uploadedById: e.userId,
        ...(e.idClient ? { idClient: e.idClient } : {}),
      },
    });
  } catch (err) {
    // Deux envois simultanés de la même clé : l'autre vient d'être enregistré. Le fichier en double est effacé et
    // le Document déjà créé est rendu (ou refus s'il vient d'un autre employé).
    if (!e.idClient || !estConflitIdClient(err)) throw err;
    await stockage(orgId).delete(e.storedName).catch((x) => journal.warn("[televersement] fichier en double non effacé :", (x as Error).message));
    const d = await dejaRecu(db, "document", e.idClient, e.userId);
    const doc = d.etat === "deja" ? await db.document.findUnique({ where: { id: d.id } }) : null;
    if (!doc) throw new ErreurEnvoi(MESSAGE_AUTRE, 409);
    return doc;
  }
}

// ── Envoi par morceaux ───────────────────────────────────────────────────────

/** Début et longueur attendus du morceau n° `index`, ou null s'il n'existe pas. */
export function bornesMorceau(index: number, taille: number): { debut: number; longueur: number } | null {
  if (!Number.isInteger(index) || index < 0) return null;
  const debut = index * TAILLE_MORCEAU;
  if (debut >= taille) return null;
  return { debut, longueur: Math.min(TAILLE_MORCEAU, taille - debut) };
}

/**
 * Que faire d'un morceau reçu, vu la taille ACTUELLE du fichier temporaire :
 * l'écrire (c'est le suivant), l'ignorer (déjà reçu : nouvel essai), ou refuser
 * (il en manque un avant — jamais de trou).
 */
export function decisionMorceau(tailleActuelle: number, debut: number, longueur: number): "ecrire" | "deja-recu" | "hors-ordre" {
  if (tailleActuelle === debut) return "ecrire";
  if (tailleActuelle >= debut + longueur) return "deja-recu";
  return "hors-ordre";
}

export function erreurDebut(nom: unknown, taille: unknown): string | null {
  if (typeof nom !== "string" || nom.trim().length === 0 || nom.length > 255) return "Nom de fichier invalide.";
  if (typeof taille !== "number" || !Number.isInteger(taille) || taille <= 0) return "Taille de fichier invalide.";
  if (taille > MAX_FICHIER_OCTETS) return `Fichier trop gros : ${MAX_FICHIER_OCTETS / 1024 ** 3} Go au maximum.`;
  return null;
}

const ID_VALIDE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface MetaEnvoi {
  userId: string;
  /** Audit 2e organisation (C5) : organisation où l'envoi a commencé ; la fin se fait dans la même (sinon 404). */
  orgId?: string;
  nom: string;
  type: string | null;
  taille: number;
  liens: LiensDocument;
  creeLe: number;
  /** Lot 5 (L5-02) : clé d'idempotence du téléphone, reportée sur le Document à la fin. */
  idClient?: string | null;
}

/** Dossier de travail LOCAL des envois en cours (uploads/.morceaux), même en pilote s3. */
async function dossierMorceaux(): Promise<string> {
  return dossierDeTravail(".morceaux");
}

/** Efface les envois abandonnés depuis plus de 24 h. Ne lance jamais. */
async function menageAbandonnes(dossier: string): Promise<void> {
  try {
    const limite = Date.now() - DUREE_VIE_MS;
    for (const n of await readdir(dossier)) {
      const p = path.join(dossier, path.basename(n));
      const s = await stat(p).catch(() => null);
      if (s && s.mtimeMs < limite) await rm(p, { force: true });
    }
  } catch (e) {
    journal.error("[morceaux] ménage :", (e as Error).message);
  }
}

export class ErreurEnvoi extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function chargerEnvoi(id: string, userId: string) {
  if (!ID_VALIDE.test(id)) throw new ErreurEnvoi("Envoi inconnu.", 404);
  const dossier = await dossierMorceaux();
  const metaChemin = path.join(dossier, `${id}.json`);
  const partChemin = path.join(dossier, `${id}.part`);
  const brut = await readFile(metaChemin, "utf8").catch(() => null);
  if (!brut) throw new ErreurEnvoi("Envoi inconnu ou expiré : recommencez le téléversement.", 404);
  const meta = JSON.parse(brut) as MetaEnvoi;
  if (meta.userId !== userId) throw new ErreurEnvoi("Envoi inconnu.", 404);
  return { meta, metaChemin, partChemin };
}

/** Organisation active + son client ; un envoi commencé dans une autre organisation est inconnu ici. */
async function orgDeLEnvoi(meta: MetaEnvoi) {
  const o = await prismaOrg();
  if (meta.orgId && meta.orgId !== o.orgId) throw new ErreurEnvoi("Envoi inconnu.", 404);
  return o;
}

export async function commencerEnvoi(e: { nom: unknown; taille: unknown; type: unknown; liens: LiensDocument; userId: string; idClient?: string | null }) {
  const erreur = erreurDebut(e.nom, e.taille);
  if (erreur) throw new ErreurEnvoi(erreur, 400);
  const taille = e.taille as number;
  // Audit 2e organisation (C4, C5) : liens dans l'organisation, puis quota du forfait (taille annoncée), AVANT d'ouvrir
  // l'envoi et avant la garde du disque (le quota de l'entreprise passe avant le disque du serveur).
  const { db, orgId } = await prismaOrg();
  await exigerLiensDansOrg(db, e.liens);
  await exigerPlaceStockage(orgId, taille);
  const dossier = await dossierMorceaux();
  await menageAbandonnes(dossier);
  const disque = await statfs(dossier);
  if (disque.bavail * disque.bsize < taille + MARGE_DISQUE) {
    throw new ErreurEnvoi("Espace disque insuffisant sur le serveur pour ce fichier.", 507);
  }
  const id = randomUUID();
  await writeFile(path.join(dossier, `${id}.part`), Buffer.alloc(0), { flag: "wx" });
  const meta: MetaEnvoi = {
    userId: e.userId,
    orgId,
    nom: nomSeul((e.nom as string).trim()),
    type: typeof e.type === "string" && e.type.length > 0 ? e.type.slice(0, 200) : null,
    taille,
    liens: e.liens,
    creeLe: Date.now(),
    idClient: e.idClient ?? null,
  };
  await writeFile(path.join(dossier, `${id}.json`), JSON.stringify(meta), { flag: "wx" });
  return { id, tailleMorceau: TAILLE_MORCEAU };
}

export async function recevoirMorceau(id: string, userId: string, index: number, contenu: Buffer) {
  const { meta, partChemin } = await chargerEnvoi(id, userId);
  const bornes = bornesMorceau(index, meta.taille);
  if (!bornes) throw new ErreurEnvoi("Morceau hors du fichier.", 400);
  if (contenu.length !== bornes.longueur) throw new ErreurEnvoi("Morceau incomplet : renvoyez-le.", 400);
  const actuelle = (await stat(partChemin)).size;
  const decision = decisionMorceau(actuelle, bornes.debut, bornes.longueur);
  if (decision === "hors-ordre") throw new ErreurEnvoi("Morceau reçu dans le désordre : recommencez le téléversement.", 409);
  if (decision === "ecrire") {
    const fh = await open(partChemin, "r+");
    try {
      await fh.write(contenu, 0, contenu.length, bornes.debut);
    } finally {
      await fh.close();
    }
  }
  return { recu: bornes.debut + bornes.longueur };
}

export async function terminerEnvoi(id: string, userId: string) {
  const { meta, metaChemin, partChemin } = await chargerEnvoi(id, userId);
  const actuelle = (await stat(partChemin)).size;
  if (actuelle !== meta.taille) throw new ErreurEnvoi("Fichier incomplet : recommencez le téléversement.", 409);
  // Liens revérifiés à la fin (supprimés entre-temps, ou autre organisation) ; quota revérifié par putFichier.
  const { db, orgId } = await orgDeLEnvoi(meta);
  await exigerLiensDansOrg(db, meta.liens);
  const storedName = await nouvelleCle(nomInterne(meta.nom), orgId);
  const prisLe = meta.type?.startsWith("image/") ? await extractTakenAt(partChemin) : null;
  try {
    await stockage(orgId).putFichier(storedName, partChemin, meta.type, { deplacer: true });
  } catch (e) {
    if (estEspacePlein(e)) throw new ErreurEnvoi((e as Error).message, 413);
    throw e;
  }
  await rm(metaChemin, { force: true });
  return creerDocumentTeleverse({
    orgId,
    storedName,
    nom: meta.nom,
    type: meta.type,
    taille: meta.taille,
    liens: meta.liens,
    userId,
    prisLe,
    idClient: meta.idClient ?? null,
  });
}

/**
 * Envoi par morceaux terminé, SANS créer de Document : pour un module qui range le fichier lui-même (import de
 * l'historique). Taille vérifiée ; `nettoyer` efface le fichier temporaire et ses métadonnées.
 */
export async function envoiTermine(id: string, userId: string): Promise<{ nom: string; type: string | null; taille: number; cheminLocal: string; nettoyer: () => Promise<void> }> {
  const { meta, metaChemin, partChemin } = await chargerEnvoi(id, userId);
  const actuelle = (await stat(partChemin)).size;
  if (actuelle !== meta.taille) throw new ErreurEnvoi("Fichier incomplet : recommencez le téléversement.", 409);
  return {
    nom: meta.nom, type: meta.type, taille: meta.taille, cheminLocal: partChemin,
    nettoyer: async () => { await rm(partChemin, { force: true }); await rm(metaChemin, { force: true }); },
  };
}

export async function abandonnerEnvoi(id: string, userId: string) {
  const { metaChemin, partChemin } = await chargerEnvoi(id, userId);
  await rm(partChemin, { force: true });
  await rm(metaChemin, { force: true });
}
