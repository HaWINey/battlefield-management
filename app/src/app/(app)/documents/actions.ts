"use server";

import { pagePermise } from "@/lib/securite/permissions";
import { EQUIPE } from "@/lib/equipe";
import { action } from "@/server/action";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { membreDe } from "@/lib/organisation/membres";
import { prismaOrg } from "@/lib/organisation/db";
import { requireUser } from "@/lib/session";
import type { SessionUser } from "@/lib/session";
import { effacerFichiersOrphelins } from "@/lib/fichiers/effacement";
import { dossiersEtAncetres, MAX_DOSSIERS_ARBORESCENCE, nomDossier } from "@/lib/fichiers/arborescence";

interface ActionResult {
  ok: boolean;
  error?: string;
  id?: string;
}

function estAdmin(user: SessionUser): boolean {
  return user.role === "SUPERADMIN" || user.role === "ADMIN";
}

const estBureau = (u: SessionUser) => estAdmin(u) || u.role === "OFFICE";

// Dossiers et fichiers (lot 4) : organisation active (étape 7).
const dbOrg = async () => (await prismaOrg()).db;

/** Lien d'un dossier vers un client / projet / prospect (tout le sous-arbre porte le même). */
interface Proprietaire {
  clientId: string | null;
  projectId: string | null;
  leadId: string | null;
}
const SANS_PROPRIETAIRE: Proprietaire = { clientId: null, projectId: null, leadId: null };
const selProprietaire = { clientId: true, projectId: true, leadId: true } as const;
const aProprietaire = (p: Proprietaire) => Boolean(p.clientId || p.projectId || p.leadId);
const memeProprietaire = (a: Proprietaire, b: Proprietaire) =>
  a.clientId === b.clientId && a.projectId === b.projectId && a.leadId === b.leadId;

/**
 * Renommer/supprimer/partager : admin ou créateur du dossier ; dossier d'un client : tout le bureau.
 * Audit 2e organisation (MODIF-53) : le dossier est d'abord relu dans l'organisation courante pour TOUS les rôles
 * (ADMIN compris) ; absent = false (avant, un ADMIN passait sans lecture et pouvait partager le dossier d'une autre).
 */
async function peutGererDossier(user: SessionUser, folderId: string): Promise<boolean> {
  const folder = await (await dbOrg()).folder.findUnique({
    where: { id: String(folderId) },
    select: { createdById: true, ...selProprietaire },
  });
  if (!folder) return false;
  if (estAdmin(user)) return true;
  if (estBureau(user) && aProprietaire(folder)) return true;
  return folder.createdById === user.id;
}

/** Le dossier existe-t-il dans l'organisation courante ? (message « Dossier introuvable. » plutôt que « Non autorisé ») */
async function dossierExiste(folderId: string | null | undefined): Promise<boolean> {
  if (!folderId) return true;
  return (await (await dbOrg()).folder.count({ where: { id: String(folderId) } })) > 0;
}

/**
 * Voir : admin, créateur, ou dossier partagé avec l'utilisateur — l'accès à un
 * dossier s'hérite de n'importe quel ancêtre (partage d'un dossier = partage
 * de tout son contenu).
 */
export async function peutVoirDossier(user: SessionUser, folderId: string): Promise<boolean> {
  // Audit 2e organisation : un ADMIN voit tout… mais seulement ce qui existe dans SON organisation.
  if (estAdmin(user)) return dossierExiste(folderId);
  let courant: string | null = folderId;
  for (let i = 0; courant && i < 20; i++) {
    const folder: ({ createdById: string | null; parentId: string | null; shares: { userId: string }[] } & Proprietaire) | null =
      await (await dbOrg()).folder.findUnique({
        where: { id: courant },
        select: { createdById: true, parentId: true, shares: { select: { userId: true } }, ...selProprietaire },
      });
    if (!folder) return false;
    // Dossier d'un client / projet / prospect : visible par tout le bureau, comme la fiche.
    if (estBureau(user) && aProprietaire(folder)) return true;
    if (folder.createdById === user.id || folder.shares.some((s) => s.userId === user.id)) return true;
    courant = folder.parentId;
  }
  return false;
}

const nomSchema = z.string().trim().min(1, "Le nom est requis").max(120, "Nom trop long");

export const createFolder = action({ nom: "documents.createFolder", roles: "connecte" }, () => async (user, nom: string, parentId: string | null): Promise<ActionResult> => {
  const parsed = nomSchema.safeParse(nom);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message };
  if (parentId && !(await dossierExiste(parentId))) return { ok: false, error: "Dossier introuvable." };
  if (parentId && !(await peutVoirDossier(user, parentId)))
    return { ok: false, error: "Dossier parent inaccessible" };
  // Un sous-dossier d'un dossier de client appartient au même client.
  const proprietaire = parentId
    ? ((await (await dbOrg()).folder.findUnique({ where: { id: parentId }, select: selProprietaire })) ?? SANS_PROPRIETAIRE)
    : SANS_PROPRIETAIRE;
  const { db, orgId } = await prismaOrg();
  const folder = await db.folder.create({
    data: { organizationId: orgId, nom: parsed.data, parentId, createdById: user.id, ...proprietaire },
  });
  revalidatePath("/documents");
  return { ok: true, id: folder.id };
});

/**
 * Recrée l'arborescence d'un dossier téléversé sous `parentId` (null = racine).
 * `dossiers` = chemins relatifs de DOSSIERS (ancêtres ajoutés ici).
 * `pour` (sans parent) : l'arborescence appartient à ce client / projet / prospect et
 * s'affiche sur sa fiche dans Fichiers ; sans `pour` ni parent → racine de « Mes dossiers ».
 * Avec un parent, les dossiers héritent du client du parent (`pour` ignoré).
 * Renvoie chemin → id du dossier créé. Rien n'est réutilisé ni fusionné : un
 * nouvel envoi du même dossier crée une nouvelle copie (jamais d'écrasement).
 */
export const creerArborescence = action({ nom: "documents.creerArborescence", roles: "connecte" }, () => async (user, parentId: string | null, dossiers: string[], pour?: { clientId?: string; projectId?: string; leadId?: string }): Promise<{ ok: boolean; error?: string; ids?: Record<string, string> }> => {
  let proprietaire = SANS_PROPRIETAIRE;
  if (parentId) {
    if (!(await dossierExiste(parentId))) return { ok: false, error: "Dossier introuvable." };
    if (!(await peutVoirDossier(user, parentId))) return { ok: false, error: "Dossier parent inaccessible" };
    proprietaire = (await (await dbOrg()).folder.findUnique({ where: { id: parentId }, select: selProprietaire })) ?? SANS_PROPRIETAIRE;
  } else if (pour && (pour.clientId || pour.projectId || pour.leadId)) {
    if (!estBureau(user)) return { ok: false, error: "Non autorisé" };
    // Un seul lien : le projet d'abord (il mène au client), sinon le client, sinon le prospect.
    if (pour.projectId) {
      if (!(await (await dbOrg()).project.count({ where: { id: pour.projectId } }))) return { ok: false, error: "Projet introuvable" };
      proprietaire = { ...SANS_PROPRIETAIRE, projectId: pour.projectId };
    } else if (pour.clientId) {
      if (!(await (await prismaOrg()).db.client.count({ where: { id: pour.clientId } }))) return { ok: false, error: "Client introuvable" };
      proprietaire = { ...SANS_PROPRIETAIRE, clientId: pour.clientId };
    } else if (pour.leadId) {
      if (!(await (await prismaOrg()).db.lead.count({ where: { id: pour.leadId } }))) return { ok: false, error: "Prospect introuvable" };
      proprietaire = { ...SANS_PROPRIETAIRE, leadId: pour.leadId };
    }
  }
  const liste = dossiersEtAncetres(dossiers);
  if (liste.length > MAX_DOSSIERS_ARBORESCENCE) {
    return { ok: false, error: `Trop de sous-dossiers (${liste.length}) : ${MAX_DOSSIERS_ARBORESCENCE} au maximum par envoi.` };
  }
  const ids: Record<string, string> = {};
  const { db, orgId } = await prismaOrg();
  await db.$transaction(async (tx) => {
    for (const chemin of liste) {
      const parent = chemin.includes("/") ? ids[chemin.slice(0, chemin.lastIndexOf("/"))] : parentId;
      const f = await tx.folder.create({ data: { organizationId: orgId, nom: nomDossier(chemin), parentId: parent ?? null, createdById: user.id, ...proprietaire } });
      ids[chemin] = f.id;
    }
  });
  revalidatePath("/documents");
  return { ok: true, ids };
});

export const renameFolder = action({ nom: "documents.renameFolder", roles: "connecte" }, () => async (user, id: string, nom: string): Promise<ActionResult> => {
  const parsed = nomSchema.safeParse(nom);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message };
  if (!(await peutGererDossier(user, id))) return { ok: false, error: "Non autorisé" };
  await (await dbOrg()).folder.update({ where: { id }, data: { nom: parsed.data } });
  revalidatePath("/documents");
  return { ok: true, id };
});

/** Le dossier et tous ses descendants (parcours niveau par niveau, plafonné). */
async function sousArbre(id: string): Promise<string[]> {
  const tous = [id];
  let niveau = [id];
  for (let profondeur = 0; niveau.length && profondeur < 50 && tous.length < 10_000; profondeur++) {
    const enfants = await (await dbOrg()).folder.findMany({ where: { parentId: { in: niveau } }, select: { id: true } });
    niveau = enfants.map((e) => e.id).filter((x) => !tous.includes(x));
    tous.push(...niveau);
  }
  return tous;
}

/** Ce que la suppression d'un dossier emporterait (pour la confirmation). */
export const contenuDossier = action({ nom: "documents.contenuDossier", roles: "connecte" }, () => async (user, id: string): Promise<{ ok: boolean; error?: string; dossiers?: number; fichiers?: number }> => {
  if (!(await peutGererDossier(user, id))) return { ok: false, error: "Non autorisé" };
  const ids = await sousArbre(id);
  const fichiers = await (await dbOrg()).document.count({ where: { folderId: { in: ids } } });
  return { ok: true, dossiers: ids.length - 1, fichiers };
});

/**
 * Supprime un dossier AVEC tout son contenu, comme un explorateur : sous-dossiers et fichiers
 * (en base, puis sur le disque ; récupérables 90 j sur le NAS). Un compte terrain ne peut pas
 * emporter ainsi des fichiers ajoutés par d'autres (même règle que deleteDocument).
 */
export const deleteFolder = action({ nom: "documents.deleteFolder", roles: "connecte" }, () => async (user, id: string): Promise<ActionResult & { fichiers?: number }> => {
  if (!(await peutGererDossier(user, id))) return { ok: false, error: "Non autorisé" };
  const ids = await sousArbre(id);
  const docs = await (await dbOrg()).document.findMany({
    where: { folderId: { in: ids } },
    select: { id: true, cheminFichier: true, uploadedById: true, clientId: true, projectId: true },
  });
  if (!estBureau(user) && docs.some((d) => d.uploadedById !== user.id)) {
    return { ok: false, error: "Ce dossier contient des fichiers ajoutés par d'autres personnes : demandez au bureau de le supprimer." };
  }
  const db = await dbOrg();
  await db.$transaction([
    db.document.deleteMany({ where: { id: { in: docs.map((d) => d.id) } } }),
    db.folder.delete({ where: { id } }), // sous-dossiers, partages et liens : en cascade
  ]);
  await effacerFichiersOrphelins(docs.map((d) => ({ docId: d.id, nomInterne: d.cheminFichier })));
  for (const c of new Set(docs.map((d) => d.clientId).filter(Boolean))) revalidatePath(`/clients/${c}`);
  for (const p of new Set(docs.map((d) => d.projectId).filter(Boolean))) revalidatePath(`/projets/${p}`);
  revalidatePath("/documents");
  return { ok: true, fichiers: docs.length };
});

/** Remplace la liste des utilisateurs avec qui le dossier est partagé. */
export const shareFolder = action({ nom: "documents.shareFolder", roles: "connecte" }, () => async (user, id: string, userIds: string[]): Promise<ActionResult> => {
  if (!(await dossierExiste(id))) return { ok: false, error: "Dossier introuvable." };
  if (!(await peutGererDossier(user, id))) return { ok: false, error: "Non autorisé" };
  const { db, orgId } = await prismaOrg();
  // Audit 2e organisation (E7) : un id qui n'a AUCUNE appartenance (active ou non) à cette organisation = refus
  // (avant : ignoré en silence et « ok »). Les membres inactifs et les comptes du portail restent écartés sans refus.
  const demandes = [...new Set((userIds ?? []).map(String))];
  const connus = new Set((await db.membership.findMany({ where: { organizationId: orgId, userId: { in: demandes } }, select: { userId: true } })).map((m) => m.userId));
  if (demandes.some((u) => !connus.has(u))) return { ok: false, error: "Utilisateur introuvable." };
  // Jamais un compte du portail : un sous-traitant ne reçoit des documents QUE par le dossier attitré du projet.
  const valides = await prisma.user.findMany({
    where: { id: { in: demandes }, active: true, ...EQUIPE, ...membreDe(orgId) },
    select: { id: true },
  });
  await db.$transaction([
    db.folderShare.deleteMany({ where: { folderId: id } }),
    db.folderShare.createMany({
      data: valides.map((u) => ({ organizationId: orgId, folderId: id, userId: u.id })),
      skipDuplicates: true,
    }),
  ]);
  revalidatePath("/documents");
  return { ok: true, id };
});

/** Déplace des documents vers un dossier (ou à la racine si null). */
export const moveDocuments = action({ nom: "documents.moveDocuments", roles: "connecte" }, () => async (user, ids: string[], folderId: string | null): Promise<ActionResult> => {
  if (ids.length === 0) return { ok: false, error: "Aucun fichier sélectionné" };
  // Audit 2e organisation (M2) : dossier de destination et fichiers relus dans l'organisation courante.
  if (!(await dossierExiste(folderId))) return { ok: false, error: "Dossier introuvable." };
  if (folderId && !(await peutVoirDossier(user, folderId)))
    return { ok: false, error: "Dossier de destination inaccessible" };
  const uniques = [...new Set(ids.map(String))];
  if ((await (await dbOrg()).document.count({ where: { id: { in: uniques } } })) !== uniques.length) return { ok: false, error: "Fichier introuvable." };
  await (await dbOrg()).document.updateMany({ where: { id: { in: ids } }, data: { folderId } });
  if (folderId) await lierAuProprietaireDuDossier(ids, folderId);
  revalidatePath("/documents");
  return { ok: true };
});

/**
 * Fichiers rangés dans un dossier de client : ceux qui ne sont liés à rien prennent le lien du
 * dossier (ils apparaissent alors sur la fiche et partent avec le client). Un fichier déjà lié
 * à un client, un projet ou un prospect garde son lien.
 */
async function lierAuProprietaireDuDossier(ids: string[], folderId: string) {
  const p = await (await dbOrg()).folder.findUnique({ where: { id: folderId }, select: selProprietaire });
  if (!p || !aProprietaire(p)) return;
  await (await dbOrg()).document.updateMany({
    where: { id: { in: ids }, clientId: null, projectId: null, leadId: null },
    data: p.projectId ? { projectId: p.projectId } : p.clientId ? { clientId: p.clientId } : { leadId: p.leadId },
  });
}

/** Change manuellement la catégorie d'un document (corrige le classement auto). */
export const setDocumentCategorie = action({ nom: "documents.setDocumentCategorie", roles: "connecte" }, () => async (_user, id: string, categorie: "FACTURE" | "SOUMISSION" | "RAPPORT" | "PHOTO" | "AUTRE"): Promise<ActionResult> => {
  await (await dbOrg()).document.update({ where: { id }, data: { categorie } });
  revalidatePath("/documents");
  return { ok: true, id };
});

// ── Navigateur de fichiers (2026-10) ──────────────────────────────────────────

/** Renommer un fichier : bureau, ou la personne qui l'a ajouté. L'extension est gardée si on l'omet. */
export const renameDocument = action({ nom: "documents.renameDocument", roles: "connecte" }, () => async (user, id: string, nom: string): Promise<ActionResult> => {
  const parsed = nomSchema.safeParse(nom);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message };
  const doc = await (await dbOrg()).document.findUnique({ where: { id }, select: { nom: true, uploadedById: true } });
  if (!doc) return { ok: false, error: "Fichier introuvable" };
  if (!estBureau(user) && doc.uploadedById !== user.id) return { ok: false, error: "Non autorisé" };
  const ext = doc.nom.match(/\.[A-Za-z0-9]{1,8}$/)?.[0] ?? "";
  const nouveau = ext && !/\.[A-Za-z0-9]{1,8}$/.test(parsed.data) ? `${parsed.data}${ext}` : parsed.data;
  await (await dbOrg()).document.update({ where: { id }, data: { nom: nouveau } });
  revalidatePath("/documents");
  return { ok: true, id };
});

/**
 * Classe des fichiers à un emplacement du navigateur (glisser-déposer ou « Classer dans… ») :
 * dossier libre → folderId ; client / prospect → lien (+ catégorie si on dépose dans une
 * sous-section) ; catégorie → catégorie. Ne supprime rien, ne touche à aucun autre lien.
 */
export const classerDocuments = action({ nom: "documents.classerDocuments", roles: "connecte" }, () => async (user, ids: string[], emplacement: string): Promise<ActionResult> => {
  const { lireEmplacement, depotPour } = await import("@/lib/fichiers/emplacements");
  const depot = depotPour(lireEmplacement(emplacement));
  if (!depot) return { ok: false, error: "On ne peut pas ranger de fichier à cet endroit." };
  const liste = [...new Set(ids)].slice(0, 500);
  if (liste.length === 0) return { ok: false, error: "Aucun fichier sélectionné" };
  const bureau = estBureau(user);
  if (!bureau) {
    if (!("folderId" in depot)) return { ok: false, error: "Non autorisé" };
    const autres = await (await dbOrg()).document.count({ where: { id: { in: liste }, NOT: { uploadedById: user.id } } });
    if (autres > 0) return { ok: false, error: "Vous ne pouvez déplacer que vos propres fichiers." };
  }
  let data: { folderId?: string | null; clientId?: string; leadId?: string; categorie?: "FACTURE" | "SOUMISSION" | "RAPPORT" | "PHOTO" | "AUTRE" };
  if ("folderId" in depot) {
    if (depot.folderId && !(await peutVoirDossier(user, depot.folderId))) return { ok: false, error: "Dossier inaccessible" };
    data = { folderId: depot.folderId };
  } else if ("clientId" in depot) {
    if (!(await (await prismaOrg()).db.client.count({ where: { id: depot.clientId } }))) return { ok: false, error: "Client introuvable" };
    data = { clientId: depot.clientId, ...(depot.categorie ? { categorie: depot.categorie } : {}) };
  } else if ("leadId" in depot) {
    if (!(await (await prismaOrg()).db.lead.count({ where: { id: depot.leadId } }))) return { ok: false, error: "Prospect introuvable" };
    data = { leadId: depot.leadId, ...(depot.categorie ? { categorie: depot.categorie } : {}) };
  } else {
    data = { categorie: depot.categorie };
  }
  const r = await (await dbOrg()).document.updateMany({ where: { id: { in: liste } }, data });
  if (data.folderId) await lierAuProprietaireDuDossier(liste, data.folderId);
  revalidatePath("/documents");
  return { ok: true, id: String(r.count) };
});

/** Déplace un dossier libre dans un autre (ou à la racine) — jamais dans lui-même ni un descendant. */
export const moveFolder = action({ nom: "documents.moveFolder", roles: "connecte" }, () => async (user, id: string, parentId: string | null): Promise<ActionResult> => {
  if (!(await dossierExiste(id)) || !(await dossierExiste(parentId))) return { ok: false, error: "Dossier introuvable." };
  if (!(await peutGererDossier(user, id))) return { ok: false, error: "Non autorisé" };
  if (parentId) {
    if (!(await peutVoirDossier(user, parentId))) return { ok: false, error: "Dossier de destination inaccessible" };
    let c: string | null = parentId;
    for (let i = 0; c && i < 30; i++) {
      if (c === id) return { ok: false, error: "Impossible de mettre un dossier dans lui-même." };
      c = (await (await dbOrg()).folder.findUnique({ where: { id: c }, select: { parentId: true } }))?.parentId ?? null;
    }
    // Un dossier de client reste chez ce client (et un dossier libre ne passe pas chez un client) :
    // le lien du sous-arbre ne change jamais par un déplacement.
    const [moi, dest] = await Promise.all([
      (await dbOrg()).folder.findUnique({ where: { id }, select: selProprietaire }),
      (await dbOrg()).folder.findUnique({ where: { id: parentId }, select: selProprietaire }),
    ]);
    if (!moi || !dest || !memeProprietaire(moi, dest)) {
      return { ok: false, error: "Ce dossier ne peut être déplacé que parmi les dossiers du même client (ou parmi « Mes dossiers »)." };
    }
  }
  await (await dbOrg()).folder.update({ where: { id }, data: { parentId } });
  revalidatePath("/documents");
  return { ok: true, id };
});

/** « Classer dans… » : destinations correspondant à la recherche. */
export async function chercherDestinations(q: string) {
  const user = await requireUser();
  // Rôles sans la page Fichiers (chargé de projet, comptable) : aucune destination (noms de clients, dossiers).
  if (!pagePermise(user.role, "/documents")) return [];
  const { destinationsClassement } = await import("@/lib/fichiers/explorateur");
  return destinationsClassement(user, String(q ?? "").slice(0, 80));
}
