/**
 * Portail des sous-traitants — CÔTÉ OPERATRICE (employés du CRM) : attitrer / retirer un accès, confier des
 * tâches, approuver les déclarations, créer le compte, gérer la conformité, répondre aux signalements.
 * Appelé uniquement par des actions protégées (rôle ADMIN, + SUPERADMIN) — jamais par le portail.
 */
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit, type AuditUser } from "@/lib/audit";
import { sendEmail } from "@/lib/gmail";
import { getIdentite } from "@/lib/organisation/parametres";
import { membershipInitial } from "@/lib/organisation/membres";
import { creerJeton, DUREE_JETON_MS } from "./activation";
import { etatConformite, LIBELLE_VOYANT, type EtatConformite, type PieceConformite } from "./conformite";
import { dossierDuSousTraitant } from "./ecriture";
import { urlApp } from "@/lib/config/url-app";

export const NOM_DOSSIER_ATTITRE = "Partagé avec les sous-traitants";

const trace = (user: AuditUser, sousTraitantId: string, summary: string, action: "CREATE" | "UPDATE" | "DELETE" = "UPDATE") =>
  recordAudit({ entityType: "PORTAIL_SOUS_TRAITANT", entityId: sousTraitantId, action, user, summary: summary.slice(0, 500) });

const baseUrl = () => urlApp();
export const lienActivation = (jeton: string) => `${baseUrl()}/portail-activation/${jeton}`;

// ── Conformité ──────────────────────────────────────────────────────────────────────────────

export async function conformiteDe(sousTraitantId: string, maintenant = new Date()): Promise<EtatConformite> {
  const { db } = await prismaOrg();
  const pieces = await db.conformiteSousTraitant.findMany({
    where: { sousTraitantId },
    select: { type: true, statut: true, expireLe: true },
  });
  return etatConformite(pieces as PieceConformite[], maintenant);
}

export async function conformitesDe(ids: string[], maintenant = new Date()): Promise<Map<string, EtatConformite>> {
  const { db } = await prismaOrg();
  const pieces = await db.conformiteSousTraitant.findMany({
    where: { sousTraitantId: { in: ids } },
    select: { sousTraitantId: true, type: true, statut: true, expireLe: true },
  });
  return new Map(ids.map((id) => [id, etatConformite(pieces.filter((p) => p.sousTraitantId === id) as PieceConformite[], maintenant)]));
}

// ── Attribution ─────────────────────────────────────────────────────────────────────────────

/** Dossier attitré du projet (créé au besoin) : le SEUL dossier que le portail lira pour ce projet. */
export async function assurerDossierAttitre(projectId: string, user: AuditUser): Promise<string> {
  const { db, orgId } = await prismaOrg();
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`portail:dossier:${projectId}`}))`;
    const p = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { dossierSousTraitantsId: true } });
    if (p.dossierSousTraitantsId) return p.dossierSousTraitantsId;
    const f = await tx.folder.create({ data: { organizationId: orgId, nom: NOM_DOSSIER_ATTITRE, projectId, createdById: user.id }, select: { id: true } });
    await tx.project.update({ where: { id: projectId }, data: { dossierSousTraitantsId: f.id } });
    return f.id;
  });
}

export async function attribuer(
  user: AuditUser,
  e: { projectId: string; sousTraitantId: string; debut: Date; fin: Date | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { db, orgId } = await prismaOrg();
  const [projet, st] = await Promise.all([
    db.project.findUnique({ where: { id: e.projectId }, select: { name: true } }),
    db.sousTraitant.findUnique({ where: { id: e.sousTraitantId }, select: { nom: true } }),
  ]);
  if (!projet || !st) return { ok: false, error: "Projet ou sous-traitant introuvable." };
  if (e.fin && e.fin <= e.debut) return { ok: false, error: "La fin de l'accès doit suivre son début." };
  const deja = await db.attributionSousTraitant.findFirst({
    where: { projectId: e.projectId, sousTraitantId: e.sousTraitantId, retireLe: null, OR: [{ finAcces: null }, { finAcces: { gt: new Date() } }] },
    select: { id: true },
  });
  if (deja) return { ok: false, error: `${st.nom} est déjà attitré à ce projet.` };
  // La conformité est une INFORMATION, pas une barrière (décision d'Jean, 2026-11-10) : les papiers arrivent
  // souvent un mois après. Son état au moment d'attitrer est seulement noté au journal.
  const conf = await conformiteDe(e.sousTraitantId);
  await assurerDossierAttitre(e.projectId, user);
  await db.attributionSousTraitant.create({
    data: {
      organizationId: orgId,
      projectId: e.projectId,
      sousTraitantId: e.sousTraitantId,
      debutAcces: e.debut,
      finAcces: e.fin,
      creeParId: user.id,
    },
  });
  await trace(
    user,
    e.sousTraitantId,
    `${st.nom} attitré au projet « ${projet.name} » (du ${e.debut.toISOString().slice(0, 10)}${e.fin ? ` au ${e.fin.toISOString().slice(0, 10)}` : ""}) — conformité au moment d'attitrer : ${LIBELLE_VOYANT[conf.voyant]}${conf.raisons.length ? ` (${conf.raisons.join(" ; ")})` : ""}`,
    "CREATE",
  );
  return { ok: true };
}

export async function retirerAttribution(user: AuditUser, id: string): Promise<{ ok: boolean; error?: string; projectId?: string }> {
  const { db } = await prismaOrg();
  const a = await db.attributionSousTraitant.findUnique({
    where: { id },
    select: { retireLe: true, projectId: true, sousTraitantId: true, project: { select: { name: true } }, sousTraitant: { select: { nom: true } } },
  });
  if (!a) return { ok: false, error: "Attribution introuvable." };
  if (a.retireLe) return { ok: true, projectId: a.projectId };
  await db.attributionSousTraitant.update({ where: { id }, data: { retireLe: new Date(), retireParId: user.id } });
  await trace(user, a.sousTraitantId, `Accès de ${a.sousTraitant.nom} au projet « ${a.project.name} » RETIRÉ`);
  return { ok: true, projectId: a.projectId };
}

/** Tâches du projet confiées à ce sous-traitant : exactement `taskIds` (les autres lui sont retirées). */
export async function confierTaches(user: AuditUser, projectId: string, sousTraitantId: string, taskIds: string[]): Promise<void> {
  const { db } = await prismaOrg();
  const ids = [...new Set(taskIds)];
  await db.$transaction([
    db.scheduleTask.updateMany({ where: { projectId, sousTraitantId, id: { notIn: ids } }, data: { sousTraitantId: null } }),
    db.scheduleTask.updateMany({ where: { projectId, id: { in: ids } }, data: { sousTraitantId } }),
  ]);
  await trace(user, sousTraitantId, `Tâches confiées sur le projet ${projectId} : ${ids.length}`);
}

// ── Déclarations d'avancement ───────────────────────────────────────────────────────────────

/** Approuver = recopier l'avancement dans la tâche (seul chemin par lequel un sous-traitant fait bouger ScheduleTask). */
export async function approuverDeclaration(user: AuditUser, id: string): Promise<{ ok: boolean; error?: string; projectId?: string }> {
  const { db } = await prismaOrg();
  const d = await db.declarationAvancement.findUnique({
    where: { id },
    select: { statut: true, progression: true, terminee: true, sousTraitantId: true, scheduleTask: { select: { id: true, nom: true, projectId: true, progression: true } } },
  });
  if (!d) return { ok: false, error: "Déclaration introuvable." };
  if (d.statut !== "EN_ATTENTE") return { ok: false, error: "Cette déclaration a déjà été traitée." };
  const progression = d.terminee ? 100 : d.progression;
  await db.$transaction([
    db.declarationAvancement.update({ where: { id }, data: { statut: "APPROUVEE", decideParId: user.id, decideLe: new Date() } }),
    db.scheduleTask.update({ where: { id: d.scheduleTask.id }, data: { progression } }),
  ]);
  await recordAudit({
    entityType: "SCHEDULE_TASK",
    entityId: d.scheduleTask.id,
    action: "UPDATE",
    user,
    summary: `Avancement déclaré par le sous-traitant APPROUVÉ : « ${d.scheduleTask.nom} » ${d.scheduleTask.progression} % → ${progression} %`,
    changes: { progression: { from: String(d.scheduleTask.progression), to: String(progression) } },
  });
  return { ok: true, projectId: d.scheduleTask.projectId };
}

export async function refuserDeclaration(user: AuditUser, id: string, motif: string): Promise<{ ok: boolean; error?: string; projectId?: string }> {
  const { db } = await prismaOrg();
  if (!motif.trim()) return { ok: false, error: "Indiquez pourquoi (le sous-traitant le verra)." };
  const d = await db.declarationAvancement.findUnique({ where: { id }, select: { statut: true, sousTraitantId: true, scheduleTask: { select: { nom: true, projectId: true } } } });
  if (!d) return { ok: false, error: "Déclaration introuvable." };
  if (d.statut !== "EN_ATTENTE") return { ok: false, error: "Cette déclaration a déjà été traitée." };
  await db.declarationAvancement.update({ where: { id }, data: { statut: "REFUSEE", decideParId: user.id, decideLe: new Date(), motifRefus: motif.trim().slice(0, 500) } });
  await trace(user, d.sousTraitantId, `Avancement déclaré REFUSÉ (« ${d.scheduleTask.nom} ») : ${motif.trim().slice(0, 200)}`);
  return { ok: true, projectId: d.scheduleTask.projectId };
}

// ── Signalements ────────────────────────────────────────────────────────────────────────────

export async function repondreSignalement(user: AuditUser, id: string, texte: string): Promise<{ ok: boolean; error?: string; projectId?: string }> {
  const { db, orgId } = await prismaOrg();
  if (!texte.trim()) return { ok: false, error: "Écrivez une réponse." };
  const s = await db.signalementChantier.findUnique({ where: { id }, select: { projectId: true, sousTraitantId: true, titre: true } });
  if (!s) return { ok: false, error: "Signalement introuvable." };
  await db.signalementMessage.create({ data: { organizationId: orgId, signalementId: id, auteurId: user.id, deOperatrice: true, texte: texte.trim().slice(0, 4000) } });
  await trace(user, s.sousTraitantId, `Réponse au signalement « ${s.titre.slice(0, 80)} »`);
  return { ok: true, projectId: s.projectId };
}

export async function resoudreSignalement(user: AuditUser, id: string): Promise<{ ok: boolean; error?: string; projectId?: string }> {
  const { db } = await prismaOrg();
  const s = await db.signalementChantier.findUnique({ where: { id }, select: { projectId: true, sousTraitantId: true, titre: true } });
  if (!s) return { ok: false, error: "Signalement introuvable." };
  await db.signalementChantier.update({ where: { id }, data: { statut: "RESOLU", resoluLe: new Date(), resoluParId: user.id } });
  await trace(user, s.sousTraitantId, `Signalement réglé « ${s.titre.slice(0, 80)} »`);
  return { ok: true, projectId: s.projectId };
}

// ── Compte du portail ───────────────────────────────────────────────────────────────────────

export async function creerCompte(
  user: AuditUser,
  e: { sousTraitantId: string; nom: string; courriel: string },
): Promise<{ ok: true; lien: string; expireLe: Date } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const courriel = e.courriel.trim().toLowerCase();
  const nom = e.nom.trim();
  if (!nom) return { ok: false, error: "Le nom est requis." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(courriel)) return { ok: false, error: "Courriel invalide." };
  const st = await db.sousTraitant.findUnique({ where: { id: e.sousTraitantId }, select: { nom: true } });
  if (!st) return { ok: false, error: "Sous-traitant introuvable." };
  if (await prisma.user.findUnique({ where: { email: courriel }, select: { id: true } })) {
    return { ok: false, error: "Ce courriel est déjà celui d'un compte du CRM." };
  }
  // Mot de passe INCONNU de tous (aléatoire, jeté) : le compte ne sert qu'après le choix du mot de passe.
  const passwordHash = await bcrypt.hash(randomBytes(32).toString("base64url"), 12);
  const u = await prisma.user.create({
    data: { name: nom, email: courriel, passwordHash, role: "SOUS_TRAITANT", sousTraitantId: e.sousTraitantId, memberships: await membershipInitial("SOUS_TRAITANT") },
    select: { id: true },
  });
  await dossierDuSousTraitant(e.sousTraitantId);
  const { jeton, expireLe } = await creerJeton(u.id);
  await trace(user, e.sousTraitantId, `Compte du portail créé pour ${nom} (${courriel}) — lien d'activation émis`, "CREATE");
  return { ok: true, lien: lienActivation(jeton), expireLe };
}

/** Le sous-traitant du compte appartient à l'organisation active (T7.11 : User est de la plateforme). */
async function sousTraitantDeLOrganisation(sousTraitantId: string): Promise<boolean> {
  const { db } = await prismaOrg();
  return !!(await db.sousTraitant.findUnique({ where: { id: sousTraitantId }, select: { id: true } }));
}

/** Nouveau lien (l'ancien devient invalide) ; envoyé par courriel si demandé. */
export async function nouveauLien(user: AuditUser, userId: string, envoyer: boolean): Promise<{ ok: true; lien: string; expireLe: Date; envoye: boolean } | { ok: false; error: string }> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true, role: true, active: true, sousTraitantId: true } });
  if (!u || u.role !== "SOUS_TRAITANT" || !u.sousTraitantId || !(await sousTraitantDeLOrganisation(u.sousTraitantId))) return { ok: false, error: "Compte du portail introuvable." };
  if (!u.active) return { ok: false, error: "Ce compte est désactivé : réactivez-le d'abord." };
  const { jeton, expireLe } = await creerJeton(userId);
  const lien = lienActivation(jeton);
  let envoye = false;
  if (envoyer) {
    const heures = Math.round(DUREE_JETON_MS / 3600_000);
    const id = await getIdentite();
    await sendEmail({
      to: u.email,
      subject: `Votre accès au portail des sous-traitants de ${id.nom}`,
      text: `Bonjour ${u.name},\n\n${id.nom} vous donne accès à son portail des sous-traitants : vos chantiers, vos tâches, les plans et les mesures.\n\nChoisissez votre mot de passe ici (lien valide ${heures} h, une seule fois) :\n${lien}\n\nEnsuite, connectez-vous avec ce courriel sur ${baseUrl()}/login.\n\n— ${id.signature}`,
      html: `<p>Bonjour ${u.name.replace(/[<>&]/g, "")},</p><p>${id.nom.replace(/[<>&]/g, "")} vous donne accès à son portail des sous-traitants : vos chantiers, vos tâches, les plans et les mesures.</p><p><a href="${lien}">Choisir mon mot de passe</a> (lien valide ${heures} h, une seule fois).</p><p>Ensuite, connectez-vous avec ce courriel sur ${baseUrl()}/login.</p><p>— ${id.signature.replace(/[<>&]/g, "")}</p>`,
      // Accès au portail = transactionnel : un désabonnement des demandes de prix ne doit pas le bloquer (annexe A).
      envoi: { categorie: "CLIENT_TRANSACTION", source: "accès au portail sous-traitant" },
    });
    envoye = true;
  }
  await trace(user, u.sousTraitantId, `Nouveau lien d'activation pour ${u.name}${envoye ? " (envoyé par courriel)" : ""}`);
  return { ok: true, lien, expireLe, envoye };
}

export async function activerOuDesactiver(user: AuditUser, userId: string, actif: boolean): Promise<{ ok: boolean; error?: string }> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, role: true, sousTraitantId: true } });
  if (!u || u.role !== "SOUS_TRAITANT" || !u.sousTraitantId || !(await sousTraitantDeLOrganisation(u.sousTraitantId))) return { ok: false, error: "Compte du portail introuvable." };
  await prisma.user.update({ where: { id: userId }, data: { active: actif } });
  await trace(user, u.sousTraitantId, `Compte du portail de ${u.name} ${actif ? "RÉACTIVÉ" : "DÉSACTIVÉ"}`);
  return { ok: true };
}

// ── Conformité (côté Exemple) ──────────────────────────────────────────────────────────────────

export async function ajouterPiece(
  user: AuditUser,
  e: { sousTraitantId: string; type: "RBQ" | "CNESST" | "ASSURANCE"; numero: string | null; assureur: string | null; expireLe: Date },
): Promise<void> {
  const { db, orgId } = await prismaOrg();
  await db.conformiteSousTraitant.create({
    data: {
      organizationId: orgId,
      sousTraitantId: e.sousTraitantId,
      type: e.type,
      numero: e.numero?.trim() || null,
      assureur: e.assureur?.trim() || null,
      expireLe: e.expireLe,
      statut: "VALIDE",
      soumisParId: user.id,
      verifieParId: user.id,
      verifieLe: new Date(),
    },
  });
  await trace(user, e.sousTraitantId, `Pièce de conformité ${e.type} ajoutée et validée (échéance ${e.expireLe.toISOString().slice(0, 10)})`, "CREATE");
}

/** Valider une pièce reçue : c'est Exemple qui saisit l'échéance (celle déclarée par le sous-traitant n'est qu'une suggestion). */
export async function validerPiece(user: AuditUser, id: string, expireLe: Date, numero: string | null): Promise<{ ok: boolean; error?: string; sousTraitantId?: string }> {
  const { db } = await prismaOrg();
  const p = await db.conformiteSousTraitant.findUnique({ where: { id }, select: { sousTraitantId: true, type: true } });
  if (!p) return { ok: false, error: "Pièce introuvable." };
  await db.conformiteSousTraitant.update({
    where: { id },
    data: { statut: "VALIDE", expireLe, numero: numero?.trim() || undefined, verifieParId: user.id, verifieLe: new Date(), motifRefus: null },
  });
  await trace(user, p.sousTraitantId, `Pièce de conformité ${p.type} VALIDÉE (échéance ${expireLe.toISOString().slice(0, 10)})`);
  return { ok: true, sousTraitantId: p.sousTraitantId };
}

export async function refuserPiece(user: AuditUser, id: string, motif: string): Promise<{ ok: boolean; error?: string; sousTraitantId?: string }> {
  const { db } = await prismaOrg();
  if (!motif.trim()) return { ok: false, error: "Indiquez pourquoi (le sous-traitant le verra)." };
  const p = await db.conformiteSousTraitant.findUnique({ where: { id }, select: { sousTraitantId: true, type: true } });
  if (!p) return { ok: false, error: "Pièce introuvable." };
  await db.conformiteSousTraitant.update({ where: { id }, data: { statut: "REFUSE", motifRefus: motif.trim().slice(0, 300), verifieParId: user.id, verifieLe: new Date() } });
  await trace(user, p.sousTraitantId, `Pièce de conformité ${p.type} REFUSÉE : ${motif.trim().slice(0, 200)}`);
  return { ok: true, sousTraitantId: p.sousTraitantId };
}

// ── Loi 25 : suppression d'un sous-traitant ─────────────────────────────────────────────────

/**
 * Fichiers à effacer AVANT de supprimer un sous-traitant : ceux de ses dossiers (conformité…) et ses
 * pièces de conformité. Les PHOTOS de chantier qu'il a envoyées restent au projet (elles appartiennent
 * au chantier du client, pas à lui) : leur lien sousTraitantId devient vide.
 */
export async function documentsPersonnelsDe(sousTraitantId: string): Promise<{ id: string; cheminFichier: string }[]> {
  const { db } = await prismaOrg();
  const dossiers = await db.folder.findMany({ where: { sousTraitantId }, select: { id: true } });
  const ids = new Set(dossiers.map((d) => d.id));
  // Sous-dossiers (le lien sousTraitantId peut manquer sur un sous-dossier créé à la main).
  for (let i = 0, front = [...ids]; i < 10 && front.length; i++) {
    const enfants = await db.folder.findMany({ where: { parentId: { in: front } }, select: { id: true } });
    front = enfants.map((e) => e.id).filter((id) => !ids.has(id));
    front.forEach((id) => ids.add(id));
  }
  const pieces = await db.conformiteSousTraitant.findMany({ where: { sousTraitantId, documentId: { not: null } }, select: { documentId: true } });
  return db.document.findMany({
    where: { OR: [{ folderId: { in: [...ids] } }, { id: { in: pieces.map((p) => p.documentId!) } }] },
    select: { id: true, cheminFichier: true },
  });
}

// ── Partager un document du projet avec les sous-traitants attitrés ─────────────────────────
//
// « Partager » = DÉPLACER le document dans le dossier attitré du projet (folderId), sans toucher à son
// projectId : il reste sur la fiche du projet, et le portail continue de lire UNIQUEMENT le dossier
// attitré (vues portail.dossier → portail.document). « Retirer du partage » remet le dossier d'avant,
// noté dans AuditLog (changes.dossier.from) au moment du partage. Aucune colonne ajoutée.

/** Catégories qui demandent une confirmation avant d'être partagées. */
export const CATEGORIES_A_CONFIRMER = ["SOUMISSION", "FACTURE"] as const;
export const resumePartage = (nom: string) => `Document « ${nom.slice(0, 200)} » partagé avec les sous-traitants`;
export const resumeRetrait = (nom: string) => `Document « ${nom.slice(0, 200)} » retiré du partage avec les sous-traitants`;

/** Dossier attitré du projet + ses sous-dossiers (ce que lit le portail), ou [] s'il n'existe pas. */
export async function arbreDossierAttitre(projectId: string): Promise<string[]> {
  const { db } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id: projectId }, select: { dossierSousTraitantsId: true } });
  if (!p?.dossierSousTraitantsId) return [];
  const ids = [p.dossierSousTraitantsId];
  // Même profondeur que la vue portail.dossier (10 niveaux).
  for (let i = 0, front = [...ids]; i < 10 && front.length; i++) {
    const enfants = await db.folder.findMany({ where: { parentId: { in: front } }, select: { id: true } });
    front = enfants.map((e) => e.id).filter((id) => !ids.includes(id));
    ids.push(...front);
  }
  return ids;
}

type ResultatPartage = { ok: true; deja?: boolean } | { ok: false; error: string; confirmer?: boolean };

export async function partagerDocument(user: AuditUser, projectId: string, documentId: string, confirme: boolean): Promise<ResultatPartage> {
  const { db } = await prismaOrg();
  const doc = await db.document.findUnique({ where: { id: documentId }, select: { id: true, nom: true, projectId: true, folderId: true, categorie: true } });
  const arbre = await arbreDossierAttitre(projectId);
  if (!doc || (doc.projectId !== projectId && !(doc.folderId && arbre.includes(doc.folderId)))) return { ok: false, error: "Document introuvable sur ce projet." };
  if (doc.folderId && arbre.includes(doc.folderId)) return { ok: true, deja: true };
  if ((CATEGORIES_A_CONFIRMER as readonly string[]).includes(doc.categorie) && !confirme) {
    return { ok: false, confirmer: true, error: "Ce document est une soumission ou une facture : confirmez le partage." };
  }
  const dossier = await assurerDossierAttitre(projectId, user);
  await db.document.update({ where: { id: doc.id }, data: { folderId: dossier } });
  await recordAudit({
    entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: resumePartage(doc.nom),
    changes: { document: { from: doc.id, to: doc.id }, dossier: { from: doc.folderId ?? "", to: dossier } },
  });
  return { ok: true };
}

export async function retirerPartage(user: AuditUser, projectId: string, documentId: string): Promise<ResultatPartage> {
  const { db } = await prismaOrg();
  const doc = await db.document.findUnique({ where: { id: documentId }, select: { id: true, nom: true, projectId: true, folderId: true } });
  const arbre = await arbreDossierAttitre(projectId);
  if (!doc || (doc.projectId && doc.projectId !== projectId)) return { ok: false, error: "Document introuvable sur ce projet." };
  if (!doc.folderId || !arbre.includes(doc.folderId)) return { ok: true, deja: true };
  // Dossier d'avant le DERNIER partage de ce document (s'il existe encore et n'est pas partagé).
  const dernier = await db.auditLog.findFirst({
    where: { entityType: "PROJECT", entityId: projectId, summary: { startsWith: "Document « " }, changes: { path: ["document", "to"], equals: doc.id } },
    orderBy: { createdAt: "desc" },
    select: { summary: true, changes: true },
  });
  const avantNote = dernier?.summary.endsWith("partagé avec les sous-traitants")
    ? ((dernier.changes as { dossier?: { from?: string } } | null)?.dossier?.from ?? "")
    : "";
  const avant = avantNote && !arbre.includes(avantNote) && (await db.folder.findUnique({ where: { id: avantNote }, select: { id: true } })) ? avantNote : null;
  // Déposé directement dans le dossier attitré (sans projet) : on le rattache au projet pour qu'il reste sur la fiche.
  await db.document.update({ where: { id: doc.id }, data: { folderId: avant, ...(doc.projectId ? {} : { projectId }) } });
  await recordAudit({
    entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: resumeRetrait(doc.nom),
    changes: { document: { from: doc.id, to: doc.id }, dossier: { from: doc.folderId, to: avant ?? "" } },
  });
  return { ok: true };
}

// ── Données des écrans (côté Exemple) ──────────────────────────────────────────────────────────

export async function donneesCarteProjet(projectId: string) {
  const { db } = await prismaOrg();
  const maintenant = new Date();
  const [attributions, sousTraitants, taches, declarations, signalements, projet] = await Promise.all([
    db.attributionSousTraitant.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, debutAcces: true, finAcces: true, retireLe: true, motifNonConforme: true, createdAt: true, sousTraitantId: true,
        sousTraitant: { select: { nom: true, contactNom: true, specialite: true, comptes: { select: { id: true, active: true } } } },
        creePar: { select: { name: true } },
      },
    }),
    db.sousTraitant.findMany({ orderBy: { nom: "asc" }, select: { id: true, nom: true, contactNom: true, specialite: true, ville: true } }),
    db.scheduleTask.findMany({ where: { projectId }, orderBy: [{ dateDebut: "asc" }, { ordre: "asc" }], select: { id: true, nom: true, sousTraitantId: true } }),
    db.declarationAvancement.findMany({
      where: { scheduleTask: { projectId }, statut: "EN_ATTENTE" },
      orderBy: { createdAt: "asc" },
      select: { id: true, progression: true, terminee: true, note: true, createdAt: true, sousTraitant: { select: { nom: true } }, scheduleTask: { select: { nom: true, progression: true } } },
    }),
    db.signalementChantier.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { id: true, titre: true, statut: true, createdAt: true, sousTraitant: { select: { nom: true } }, messages: { orderBy: { createdAt: "asc" }, select: { id: true, deOperatrice: true, texte: true, createdAt: true } } },
    }),
    db.project.findUnique({ where: { id: projectId }, select: { dossierSousTraitantsId: true } }),
  ]);
  // Compteur = tout ce que le portail montre (dossier attitré ET ses sous-dossiers).
  const arbre = projet?.dossierSousTraitantsId ? await arbreDossierAttitre(projectId) : [];
  const nbDocuments = arbre.length ? await db.document.count({ where: { folderId: { in: arbre } } }) : 0;
  const conf = await conformitesDe(sousTraitants.map((s) => s.id), maintenant);
  const estActive = (a: { retireLe: Date | null; debutAcces: Date; finAcces: Date | null }) =>
    !a.retireLe && a.debutAcces <= maintenant && (!a.finAcces || a.finAcces > maintenant);
  return {
    attributions: attributions.map((a) => ({
      ...a,
      etat: a.retireLe ? "retiree" : estActive(a) ? "active" : a.debutAcces > maintenant ? "a-venir" : "terminee",
      conformite: conf.get(a.sousTraitantId) ?? null,
    })),
    // Liste du choix « Attitrer » : voyant et raisons seulement (le détail par pièce n'y est pas affiché).
    sousTraitants: sousTraitants.map((s) => {
      const { voyant, raisons } = conf.get(s.id)!;
      return { ...s, conformite: { voyant, raisons } };
    }),
    taches,
    declarations,
    signalements,
    dossier: projet?.dossierSousTraitantsId ? { id: projet.dossierSousTraitantsId, nbDocuments } : null,
  };
}

export async function donneesCarteSousTraitant(sousTraitantId: string) {
  const { db } = await prismaOrg();
  const [comptes, pieces, attributions] = await Promise.all([
    prisma.user.findMany({
      where: { sousTraitantId, role: "SOUS_TRAITANT" },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, email: true, active: true, createdAt: true, jetonsActivation: { orderBy: { createdAt: "desc" }, take: 1, select: { utiliseLe: true, expireLe: true } } },
    }),
    db.conformiteSousTraitant.findMany({
      where: { sousTraitantId },
      orderBy: { createdAt: "desc" },
      select: { id: true, type: true, numero: true, assureur: true, expireLe: true, statut: true, motifRefus: true, createdAt: true, documentId: true, soumisPar: { select: { name: true, role: true } } },
    }),
    db.attributionSousTraitant.findMany({
      where: { sousTraitantId },
      orderBy: { createdAt: "desc" },
      select: { id: true, debutAcces: true, finAcces: true, retireLe: true, project: { select: { id: true, name: true } } },
    }),
  ]);
  const conformite = etatConformite(pieces as PieceConformite[]);
  return { comptes, pieces, attributions, conformite };
}

export async function tableauDesAcces() {
  const { db } = await prismaOrg();
  const maintenant = new Date();
  const a = await db.attributionSousTraitant.findMany({
    orderBy: [{ retireLe: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
    take: 500,
    select: {
      id: true, debutAcces: true, finAcces: true, retireLe: true, motifNonConforme: true, createdAt: true,
      project: { select: { id: true, name: true } },
      sousTraitant: { select: { id: true, nom: true, comptes: { select: { name: true, email: true, active: true } } } },
      creePar: { select: { name: true } },
      retirePar: { select: { name: true } },
    },
  });
  const conformites = await conformitesDe([...new Set(a.map((x) => x.sousTraitant.id))], maintenant);
  return a.map((x) => ({
    ...x,
    conformite: conformites.get(x.sousTraitant.id) ?? null,
    etat: x.retireLe ? "retiree" : x.debutAcces > maintenant ? "a-venir" : x.finAcces && x.finAcces <= maintenant ? "terminee" : "active",
  }));
}
