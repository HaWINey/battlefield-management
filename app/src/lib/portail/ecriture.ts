/**
 * ÉCRITURES du portail des sous-traitants — le SEUL module du portail qui utilise la connexion
 * d'écriture du CRM. Tout ce qu'un sous-traitant écrit est EN ATTENTE ou séparé :
 *   - déclaration d'avancement : table à part, JAMAIS ScheduleTask (l'approbation, côté Exemple, recopie) ;
 *   - photos : dossier interne « à valider » du projet (jamais le dossier attitré) ;
 *   - pièces de conformité : « à vérifier », sans effet sur le voyant tant que Exemple n'a pas validé ;
 *   - prix : PrixSousTraitant « à valider » ;
 *   - signalements : fil à part, jamais le chat interne.
 * Chaque fonction reçoit des objets DÉJÀ vérifiés par la lecture (compte actif, projet / tâche attitrés).
 * Modèles permis ici (vérifié par sources.test.ts) : declarationAvancement, document, folder,
 * conformiteSousTraitant, signalementChantier, signalementMessage, prixSousTraitant, sousTraitant (nom seulement).
 */
import { randomUUID } from "node:crypto";
import { prismaDeLigne } from "@/lib/organisation/ligne";
import { nouvelleCle, stockage } from "@/lib/storage";
import type { ComptePortail } from "./db";
import type { ProjetPortail, SignalementPortail, TachePortail } from "./lecture";
import { tracerPortail } from "./trace";
import { alerterOperatrice } from "./alerte";

export const NOM_DOSSIER_RECUS = "Photos des sous-traitants — à valider";
export const NOM_DOSSIER_RACINE_ST = "Sous-traitants";

const st = (c: ComptePortail) => {
  if (!c.sous_traitant_id) throw new Error("Compte sans sous-traitant");
  return c.sous_traitant_id;
};

/**
 * Client de l'organisation du sous-traitant (étape 7, lot 4) : le portail n'a pas de session d'organisation,
 * c'est la fiche du sous-traitant qui la donne (jamais l'organisation active à l'aveugle).
 */
async function orgDuSousTraitant(sousTraitantId: string) {
  const r = await prismaDeLigne("SousTraitant", "id", sousTraitantId);
  if (!r) throw new Error("Sous-traitant introuvable");
  return r;
}

/** Fichier rangé dans l'espace de l'organisation du sous-traitant (étape 7 R7 : « <id>/… », Exemple : racine). */
async function ecrireFichier(contenu: Buffer, extension: string, sousTraitantId: string): Promise<string> {
  const { orgId } = await orgDuSousTraitant(sousTraitantId);
  const nom = await nouvelleCle(`portail-${randomUUID()}${extension}`, orgId);
  await stockage(orgId).put(nom, contenu, null, { sansEcrasement: true });
  return nom;
}

// ── Avancement ─────────────────────────────────────────────────────────────────────────────

export async function enregistrerDeclaration(
  compte: ComptePortail,
  tache: TachePortail,
  d: { progression: number; terminee: boolean; note: string | null },
): Promise<void> {
  const progression = d.terminee ? 100 : Math.max(0, Math.min(100, Math.round(d.progression)));
  const { db, orgId } = await orgDuSousTraitant(st(compte));
  const decl = await db.declarationAvancement.create({
    data: {
      organizationId: orgId,
      scheduleTaskId: tache.id,
      sousTraitantId: st(compte),
      auteurId: compte.id,
      progression,
      terminee: d.terminee,
      note: d.note?.trim().slice(0, 2000) || null,
    },
    select: { id: true },
  });
  await tracerPortail(compte, `avancement déclaré « ${tache.nom} » : ${d.terminee ? "terminée" : `${progression} %`} (à approuver, ${decl.id})`);
}

// ── Photos ─────────────────────────────────────────────────────────────────────────────────

/** Dossier INTERNE des photos reçues d'un projet (jamais partagé : le portail ne le lit pas). */
async function dossierRecus(compte: ComptePortail, projetId: string): Promise<string> {
  const { db, orgId } = await orgDuSousTraitant(st(compte));
  const existant = await db.folder.findFirst({
    where: { projectId: projetId, parentId: null, nom: NOM_DOSSIER_RECUS, sousTraitantId: null },
    select: { id: true },
  });
  if (existant) return existant.id;
  const cree = await db.folder.create({ data: { organizationId: orgId, nom: NOM_DOSSIER_RECUS, projectId: projetId }, select: { id: true } });
  return cree.id;
}

export async function enregistrerPhoto(
  compte: ComptePortail,
  projet: ProjetPortail,
  p: { nom: string; jpeg: Buffer; prisLe: Date | null },
): Promise<void> {
  const cheminFichier = await ecrireFichier(p.jpeg, ".jpg", st(compte));
  const folderId = await dossierRecus(compte, projet.id);
  const { db, orgId } = await orgDuSousTraitant(st(compte));
  const doc = await db.document.create({
    data: {
      organizationId: orgId,
      nom: p.nom,
      cheminFichier,
      type: "image/jpeg",
      taille: p.jpeg.length,
      categorie: "PHOTO",
      projectId: projet.id,
      folderId,
      uploadedById: compte.id,
      sousTraitantId: st(compte),
      prisLe: p.prisLe,
    },
    select: { id: true },
  });
  await tracerPortail(compte, `photo envoyée « ${p.nom} » sur « ${projet.nom} » (${doc.id})`);
}

// ── Conformité ─────────────────────────────────────────────────────────────────────────────

/** Dossier « Sous-traitants › Contact — Entreprise » du sous-traitant (créé au besoin). */
export async function dossierDuSousTraitant(sousTraitantId: string): Promise<string> {
  const { db, orgId } = await orgDuSousTraitant(sousTraitantId);
  const existant = await db.folder.findFirst({ where: { sousTraitantId }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (existant) return existant.id;
  const s = await db.sousTraitant.findUniqueOrThrow({ where: { id: sousTraitantId }, select: { nom: true, contactNom: true } });
  const racine =
    (await db.folder.findFirst({
      where: { nom: NOM_DOSSIER_RACINE_ST, parentId: null, clientId: null, projectId: null, leadId: null, sousTraitantId: null },
      select: { id: true },
    })) ?? (await db.folder.create({ data: { organizationId: orgId, nom: NOM_DOSSIER_RACINE_ST }, select: { id: true } }));
  const nom = s.contactNom?.trim() ? `${s.contactNom.trim()} — ${s.nom}` : s.nom;
  const cree = await db.folder.create({ data: { organizationId: orgId, nom: nom.slice(0, 120), parentId: racine.id, sousTraitantId }, select: { id: true } });
  return cree.id;
}

export async function enregistrerPieceConformite(
  compte: ComptePortail,
  p: {
    type: "RBQ" | "CNESST" | "ASSURANCE";
    numero: string | null;
    assureur: string | null;
    expireLe: Date | null;
    nomOriginal: string;
    contenu: Buffer;
    mime: "application/pdf" | "image/jpeg";
    extension: ".pdf" | ".jpg";
  },
): Promise<void> {
  const sousTraitantId = st(compte);
  const cheminFichier = await ecrireFichier(p.contenu, p.extension, sousTraitantId);
  const folderId = await dossierDuSousTraitant(sousTraitantId);
  const base = (p.nomOriginal.split(/[\\/]/).pop() ?? "attestation").replace(/\.[^.]*$/, "").slice(0, 80) || "attestation";
  const { db, orgId } = await orgDuSousTraitant(sousTraitantId);
  const doc = await db.document.create({
    data: {
      organizationId: orgId,
      nom: `${base}${p.extension}`,
      cheminFichier,
      type: p.mime,
      taille: p.contenu.length,
      categorie: "AUTRE",
      folderId,
      uploadedById: compte.id,
      sousTraitantId,
    },
    select: { id: true },
  });
  await db.conformiteSousTraitant.create({
    data: {
      organizationId: orgId,
      sousTraitantId,
      type: p.type,
      numero: p.numero?.trim().slice(0, 80) || null,
      assureur: p.assureur?.trim().slice(0, 120) || null,
      expireLe: p.expireLe,
      documentId: doc.id,
      soumisParId: compte.id,
      // statut : A_VERIFIER (défaut) — sans effet sur le voyant tant que Exemple ne l'a pas validée.
    },
    select: { id: true },
  });
  await tracerPortail(compte, `pièce de conformité envoyée (${p.type}), à vérifier`);
  await alerterOperatrice(orgId, `${compte.nom} a envoyé une pièce de conformité (${p.type}) à vérifier.`);
}

// ── Prix ───────────────────────────────────────────────────────────────────────────────────

export async function enregistrerPrix(
  compte: ComptePortail,
  p: { libelle: string; unite: string; prix: number | null; prixMin: number | null; prixMax: number | null; note: string | null },
): Promise<void> {
  const { db, orgId } = await orgDuSousTraitant(st(compte));
  await db.prixSousTraitant.create({
    data: {
      organizationId: orgId,
      sousTraitantId: st(compte),
      libelle: p.libelle.trim().slice(0, 160),
      unite: p.unite.trim().slice(0, 40),
      prix: p.prix,
      prixMin: p.prixMin,
      prixMax: p.prixMax,
      note: p.note?.trim().slice(0, 500) || null,
      source: "PORTAIL",
      statut: "A_VALIDER",
    },
    select: { id: true },
  });
  await tracerPortail(compte, `prix soumis « ${p.libelle.trim().slice(0, 80)} » (à valider)`);
}

// ── Signalements ───────────────────────────────────────────────────────────────────────────

export async function creerSignalement(compte: ComptePortail, projet: ProjetPortail, titre: string, texte: string): Promise<string> {
  const { db, orgId } = await orgDuSousTraitant(st(compte));
  const s = await db.signalementChantier.create({
    data: {
      organizationId: orgId,
      projectId: projet.id,
      sousTraitantId: st(compte),
      auteurId: compte.id,
      titre: titre.trim().slice(0, 160),
      messages: { create: { organizationId: orgId, auteurId: compte.id, deOperatrice: false, texte: texte.trim().slice(0, 4000) } },
    },
    select: { id: true },
  });
  await tracerPortail(compte, `problème signalé sur « ${projet.nom} » : « ${titre.trim().slice(0, 80)} »`);
  await alerterOperatrice(orgId, `${compte.nom} signale un problème sur « ${projet.nom} » : ${titre.trim().slice(0, 120)}`);
  return s.id;
}

export async function ajouterMessageSignalement(compte: ComptePortail, s: SignalementPortail, texte: string): Promise<void> {
  const { db, orgId } = await orgDuSousTraitant(st(compte));
  await db.signalementMessage.create({
    data: { organizationId: orgId, signalementId: s.id, auteurId: compte.id, deOperatrice: false, texte: texte.trim().slice(0, 4000) },
    select: { id: true },
  });
  await tracerPortail(compte, `message ajouté au signalement « ${s.titre.slice(0, 80)} »`);
  await alerterOperatrice(orgId, `${compte.nom} a répondu au signalement « ${s.titre.slice(0, 120)} ».`);
}
