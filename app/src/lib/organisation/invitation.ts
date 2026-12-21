/**
 * Invitation du PROPRIÉTAIRE d'une nouvelle entreprise (module 13 R13, T13.5 partiel).
 *
 * Même mécanique que l'activation du portail des sous-traitants (lib/portail/activation.ts) : table JetonActivation,
 * jeton aléatoire de 32 octets dont SEULE l'empreinte sha256 est gardée, usage unique garanti par la base (UPDATE
 * conditionnel), expiration 72 h. Les deux usages ne se croisent pas : le portail n'accepte que les comptes
 * SOUS_TRAITANT, l'invitation que les comptes NON SOUS_TRAITANT membres ADMIN actifs de l'organisation du jeton.
 *
 * Courriels au nom de la plateforme « Battlefield » (R23), jamais de l'organisation opératrice.
 * Journal : AuditLog de l'organisation invitée (entité ORGANISATION), comme sa création.
 */
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import type { PrismaClient, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { sendEmailPlateforme } from "@/lib/gmail";
import { prismaPourOrg } from "./contexte";
import { prismaDeLigne } from "./ligne";
import { organisationDisponible } from "./statut";
import { courrielAvis, courrielInvitation, courrielInvitationEmploye, EXPEDITEUR_PLATEFORME, type Courriel } from "./invitation-courriel";
import { urlApp } from "@/lib/config/url-app";

/** 72 h (même durée que le lien du portail). */
export const DUREE_INVITATION_MS = 72 * 3600_000;
/** Règle de mot de passe existante (portail) : 12 caractères ou plus, confirmation identique. */
export const MOT_DE_PASSE_MIN = 12;

export const LIEN_INVALIDE = "Ce lien d'invitation n'est plus valide (déjà utilisé, remplacé ou expiré). Demandez une nouvelle invitation.";

export type EtatInvitation = "EN_ATTENTE" | "ACCEPTEE" | "EXPIREE";
export const LIBELLE_ETAT: Record<EtatInvitation, string> = { EN_ATTENTE: "en attente", ACCEPTEE: "acceptée", EXPIREE: "expirée" };

export const empreinteJeton = (jeton: string) => createHash("sha256").update(jeton, "utf8").digest("hex");
export const jetonBienForme = (jeton: unknown): jeton is string => typeof jeton === "string" && /^[A-Za-z0-9_-]{30,64}$/.test(jeton);

const baseUrl = () => urlApp();
export const lienInvitation = (jeton: string) => `${baseUrl()}/invitation/${jeton}`;
export const urlConnexion = () => `${baseUrl()}/login`;

/** Nouveau jeton : la valeur (pour le lien, jamais stockée) et son empreinte (stockée). */
export function nouveauJeton(maintenant = new Date()): { jeton: string; empreinte: string; expireLe: Date } {
  const jeton = randomBytes(32).toString("base64url");
  return { jeton, empreinte: empreinteJeton(jeton), expireLe: new Date(maintenant.getTime() + DUREE_INVITATION_MS) };
}

/** État d'un jeton : utilisé = acceptée ; sinon en attente jusqu'à l'expiration (un jeton remplacé expire aussitôt). */
export function etatInvitation(j: { expireLe: Date; utiliseLe: Date | null }, maintenant = new Date()): EtatInvitation {
  if (j.utiliseLe) return "ACCEPTEE";
  return j.expireLe > maintenant ? "EN_ATTENTE" : "EXPIREE";
}

export function erreurMotDePasse(mdp: string, confirmation: string): string | null {
  if (mdp.length < MOT_DE_PASSE_MIN) return `Le mot de passe doit avoir au moins ${MOT_DE_PASSE_MIN} caractères.`;
  if (mdp.length > 200) return "Mot de passe trop long.";
  if (mdp !== confirmation) return "Les deux mots de passe ne sont pas identiques.";
  return null;
}

/** Hash d'un mot de passe INCONNU de tous (aléatoire, jeté) : le compte ne sert qu'après l'acceptation. */
export const hashInutilisable = () => bcrypt.hash(randomBytes(32).toString("base64url"), 12);

/**
 * Émet un jeton pour `userId` dans l'organisation (client de l'organisation, éventuellement dans une transaction) ;
 * les jetons précédents non utilisés de ce compte DANS CETTE ORGANISATION sont annulés (expirent maintenant).
 */
export async function emettreJeton(db: PrismaClient, organizationId: string, userId: string, maintenant = new Date()): Promise<{ jeton: string; expireLe: Date }> {
  const { jeton, empreinte, expireLe } = nouveauJeton(maintenant);
  await db.jetonActivation.updateMany({ where: { organizationId, userId, utiliseLe: null, expireLe: { gt: maintenant } }, data: { expireLe: maintenant } });
  await db.jetonActivation.create({ data: { organizationId, userId, empreinte, expireLe } });
  return { jeton, expireLe };
}

/** Filtre des jetons d'INVITATION d'une organisation (exclut ceux du portail des sous-traitants). */
const filtreInvitation = (organizationId: string) => ({
  organizationId,
  user: { role: { not: "SOUS_TRAITANT" as const }, memberships: { some: { organizationId, role: "ADMIN" as const } } },
});

export interface Invitation {
  userId: string;
  nom: string;
  courriel: string;
  organizationId: string;
  organisation: string;
  /** Rôle dans l'organisation : ADMIN = propriétaire ; autre = employé invité (assistant de démarrage, R14). */
  role: Role;
  /**
   * Invitation d'un compte qui EXISTAIT déjà (appartenance encore inactive) : la personne l'accepte connectée à SON
   * compte (accepterInvitationCompteExistant), jamais en choisissant un mot de passe (décision du 2026-12-19).
   */
  compteExistant: boolean;
}

/**
 * L'invitation d'un lien valide (non utilisé, non expiré, compte actif, appartenance à l'organisation du jeton, jamais
 * SOUS_TRAITANT : ces jetons-là sont ceux du portail) ; sinon null. Propriétaire (ADMIN) ou employé (R14).
 * Appartenance active = nouveau compte (choix du mot de passe) ; inactive = compte existant invité (`compteExistant`).
 */
export async function invitationDuJeton(jeton: string, maintenant = new Date()): Promise<Invitation | null> {
  if (!jetonBienForme(jeton)) return null;
  const empreinte = empreinteJeton(jeton);
  // Sans session : l'organisation est celle de la ligne trouvée par l'empreinte (unique globale).
  const o = await prismaDeLigne("JetonActivation", "empreinte", empreinte);
  if (!o) return null;
  if (!(await organisationDisponible(o.orgId))) return null; // module 13 R15/R17 : entreprise suspendue ou fermée
  const j = await o.db.jetonActivation.findUnique({
    where: { empreinte },
    select: { organizationId: true, utiliseLe: true, expireLe: true, user: { select: { id: true, name: true, email: true, role: true, active: true } } },
  });
  if (!j || etatInvitation(j, maintenant) !== "EN_ATTENTE") return null;
  if (j.user.role === "SOUS_TRAITANT" || !j.user.active) return null;
  const m = await prisma.membership.findUnique({
    where: { userId_organizationId: { userId: j.user.id, organizationId: j.organizationId } },
    select: { role: true, actif: true, organization: { select: { nom: true } } },
  });
  if (!m || m.role === "SOUS_TRAITANT") return null;
  return { userId: j.user.id, nom: j.user.name, courriel: j.user.email, organizationId: j.organizationId, organisation: m.organization.nom, role: m.role, compteExistant: !m.actif };
}

/**
 * Acceptation : consomme le lien et pose le mot de passe. Usage unique GARANTI par la base (UPDATE conditionnel
 * utiliseLe IS NULL) : deux envois simultanés ne passent pas tous les deux. Ne connecte pas : renvoi vers /login,
 * où la 2FA est imposée au rôle ADMIN (lib/securite/deux-facteurs.ts).
 */
export async function accepterInvitation(
  jeton: string,
  motDePasse: string,
  confirmation: string,
  maintenant = new Date(),
): Promise<{ ok: true; courriel: string } | { ok: false; erreur: string }> {
  const err = erreurMotDePasse(motDePasse, confirmation);
  if (err) return { ok: false, erreur: err };
  const inv = await invitationDuJeton(jeton, maintenant);
  // Compte existant : jamais de mot de passe posé par un lien (C1) ; il accepte connecté à son compte.
  if (!inv || inv.compteExistant) return { ok: false, erreur: LIEN_INVALIDE };
  const hash = await bcrypt.hash(motDePasse, 12);
  const db = prismaPourOrg(prisma, inv.organizationId);
  const ok = await db.$transaction(async (tx) => {
    const pris = await tx.jetonActivation.updateMany({
      where: { empreinte: empreinteJeton(jeton), utiliseLe: null, expireLe: { gt: maintenant } },
      data: { utiliseLe: maintenant },
    });
    if (pris.count !== 1) return false;
    await tx.user.update({ where: { id: inv.userId }, data: { passwordHash: hash } });
    await tx.auditLog.create({
      data: {
        organizationId: inv.organizationId, entityType: "ORGANISATION", entityId: inv.organizationId, action: "UPDATE",
        userId: inv.userId, userName: inv.nom, summary: `Invitation acceptée : ${inv.nom} (${inv.courriel}) a choisi son mot de passe`,
      },
    });
    return true;
  });
  if (!ok) return { ok: false, erreur: LIEN_INVALIDE };
  return { ok: true, courriel: inv.courriel };
}

export const AUTRE_COMPTE = "Cette invitation est destinée à un autre compte : connectez-vous avec le courriel qui a reçu le lien, puis rouvrez-le.";

/**
 * Acceptation d'une invitation par un compte EXISTANT (décision du propriétaire 2026-12-19) : la personne, connectée à
 * SON compte (`userId` de la session), active elle-même son appartenance. Usage unique garanti par la base comme pour
 * accepterInvitation ; limite `utilisateurs` revérifiée ; aucun mot de passe touché.
 */
export async function accepterInvitationCompteExistant(
  jeton: string,
  userId: string,
  maintenant = new Date(),
): Promise<{ ok: true; organizationId: string; organisation: string } | { ok: false; erreur: string }> {
  const inv = await invitationDuJeton(jeton, maintenant);
  if (!inv || !inv.compteExistant) return { ok: false, erreur: LIEN_INVALIDE };
  if (inv.userId !== userId) return { ok: false, erreur: AUTRE_COMPTE };
  const { verifierPlaceUtilisateur } = await import("@/lib/acces/quotas");
  try {
    await verifierPlaceUtilisateur(inv.organizationId);
  } catch (err) {
    return { ok: false, erreur: (err as Error).message };
  }
  const db = prismaPourOrg(prisma, inv.organizationId);
  const ok = await db.$transaction(async (tx) => {
    const pris = await tx.jetonActivation.updateMany({
      where: { empreinte: empreinteJeton(jeton), utiliseLe: null, expireLe: { gt: maintenant } },
      data: { utiliseLe: maintenant },
    });
    if (pris.count !== 1) return false;
    await tx.membership.update({ where: { userId_organizationId: { userId, organizationId: inv.organizationId } }, data: { actif: true } });
    await tx.auditLog.create({
      data: {
        organizationId: inv.organizationId, entityType: "ORGANISATION", entityId: inv.organizationId, action: "UPDATE",
        userId, userName: inv.nom, summary: `Invitation acceptée : ${inv.nom} (${inv.courriel}) a rejoint l'entreprise`.slice(0, 500),
      },
    });
    return true;
  });
  if (!ok) return { ok: false, erreur: LIEN_INVALIDE };
  const { viderCacheAppartenance } = await import("./session");
  viderCacheAppartenance(userId);
  return { ok: true, organizationId: inv.organizationId, organisation: inv.organisation };
}

async function journaliser(organizationId: string, par: { id: string; name?: string | null; email?: string | null }, summary: string) {
  await prismaPourOrg(prisma, organizationId).auditLog.create({
    data: { organizationId, entityType: "ORGANISATION", entityId: organizationId, action: "UPDATE", userId: par.id, userName: par.name ?? par.email ?? "—", summary: summary.slice(0, 500) },
  });
}

/** Envoi au nom de la plateforme (hors production : bloqué et journalisé par lib/environnement.ts). false = échec. */
async function envoyer(to: string, c: Courriel): Promise<boolean> {
  try {
    await sendEmailPlateforme({ to, subject: c.subject, text: c.text, html: c.html, fromName: EXPEDITEUR_PLATEFORME });
    return true;
  } catch (e) {
    journal.error("[invitation] courriel non envoyé :", (e as Error).message);
    return false;
  }
}

/** Courriel d'invitation (nouveau compte) + journal de l'organisation. */
export async function envoyerInvitation(
  e: { organizationId: string; organisation: string; nom: string; courriel: string; jeton: string },
  par: { id: string; name?: string | null; email?: string | null },
): Promise<boolean> {
  const heures = Math.round(DUREE_INVITATION_MS / 3600_000);
  const envoye = await envoyer(e.courriel, courrielInvitation({ nom: e.nom, organisation: e.organisation, lien: lienInvitation(e.jeton), heures, urlConnexion: urlConnexion() }));
  await journaliser(e.organizationId, par, envoye
    ? `Invitation envoyée au propriétaire ${e.nom} (${e.courriel}), lien valide ${heures} h`
    : `Invitation NON envoyée au propriétaire ${e.courriel} (courriel en échec) : la renvoyer`);
  return envoye;
}

/** Compte existant devenu propriétaire : simple avis + journal. */
export async function envoyerAvis(
  e: { organizationId: string; organisation: string; nom: string; courriel: string },
  par: { id: string; name?: string | null; email?: string | null },
): Promise<boolean> {
  const envoye = await envoyer(e.courriel, courrielAvis({ nom: e.nom, organisation: e.organisation, urlConnexion: urlConnexion() }));
  await journaliser(e.organizationId, par, envoye
    ? `Avis envoyé au propriétaire (compte existant) ${e.nom} (${e.courriel})`
    : `Avis NON envoyé au propriétaire ${e.courriel} (courriel en échec)`);
  return envoye;
}

export interface StatutInvitation {
  etat: EtatInvitation;
  courriel: string;
  nom: string;
  expireLe: Date;
  utiliseLe: Date | null;
}

/** Dernière invitation de l'organisation (null = aucune : propriétaire existant ou créateur). */
export async function statutInvitation(organizationId: string, maintenant = new Date()): Promise<StatutInvitation | null> {
  const j = await prismaPourOrg(prisma, organizationId).jetonActivation.findFirst({
    where: filtreInvitation(organizationId),
    orderBy: { createdAt: "desc" },
    select: { expireLe: true, utiliseLe: true, user: { select: { email: true, name: true } } },
  });
  return j ? { etat: etatInvitation(j, maintenant), courriel: j.user.email, nom: j.user.name, expireLe: j.expireLe, utiliseLe: j.utiliseLe } : null;
}

/** Nouveau lien pour le propriétaire invité (l'ancien est annulé) et nouveau courriel. */
export async function renvoyerInvitation(
  organizationId: string,
  par: { id: string; name?: string | null; email?: string | null },
  maintenant = new Date(),
): Promise<{ ok: true; envoye: boolean; expireLe: Date } | { ok: false; error: string }> {
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { nom: true, estOperateur: true } });
  if (!org || org.estOperateur) return { ok: false, error: "Organisation introuvable." };
  const db = prismaPourOrg(prisma, organizationId);
  const dernier = await db.jetonActivation.findFirst({
    where: filtreInvitation(organizationId),
    orderBy: { createdAt: "desc" },
    select: { utiliseLe: true, user: { select: { id: true, name: true, email: true, active: true } } },
  });
  if (!dernier) return { ok: false, error: "Aucune invitation pour cette organisation (propriétaire déjà inscrit)." };
  if (dernier.utiliseLe) return { ok: false, error: "L'invitation a déjà été acceptée." };
  const m = await prisma.membership.findUnique({ where: { userId_organizationId: { userId: dernier.user.id, organizationId } }, select: { actif: true, role: true } });
  if (!dernier.user.active || !m?.actif || m.role !== "ADMIN") return { ok: false, error: "Le compte invité n'est plus administrateur actif de cette organisation." };
  const { jeton, expireLe } = await db.$transaction((tx) => emettreJeton(tx as unknown as PrismaClient, organizationId, dernier.user.id, maintenant));
  await journaliser(organizationId, par, `Invitation renouvelée pour ${dernier.user.email} : nouveau lien, l'ancien est annulé`);
  const envoye = await envoyerInvitation({ organizationId, organisation: org.nom, nom: dernier.user.name, courriel: dernier.user.email, jeton }, par);
  return { ok: true, envoye, expireLe };
}

/** Journal de l'organisation (entité ORGANISATION), le plus récent d'abord. */
export async function journalOrganisation(organizationId: string, n = 10) {
  return prismaPourOrg(prisma, organizationId).auditLog.findMany({
    where: { organizationId, entityType: "ORGANISATION", entityId: organizationId },
    orderBy: { createdAt: "desc" },
    take: n,
    select: { id: true, createdAt: true, userName: true, summary: true },
  });
}

// ── Employés (module 13 R14, assistant de démarrage) ─────────────────────────────────────────────────────────────

/** Rôles qu'un propriétaire peut donner à un employé invité (jamais SUPERADMIN ni SOUS_TRAITANT). */
export const ROLES_INVITABLES = ["ADMIN", "OFFICE", "CHARGE_PROJET", "COMPTABLE", "FIELD", "VENDEUR_PAP"] as const satisfies readonly Role[];
export type RoleInvitable = (typeof ROLES_INVITABLES)[number];

export class InvitationRefusee extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvitationRefusee";
  }
}

/** Journal d'une invitation : MÊME texte que le compte existe ou non, avec le nom SAISI (jamais le vrai nom d'un compte). */
const ligneInvitation = (e: { nom: string; courriel: string; role: Role }, envoye: boolean) => {
  const heures = Math.round(DUREE_INVITATION_MS / 3600_000);
  return envoye
    ? `Invitation envoyée à ${e.nom} (${e.courriel}), rôle ${e.role}, lien valide ${heures} h`
    : `Invitation NON envoyée à ${e.courriel} (courriel en échec) : renvoyer l'invitation`;
};

/**
 * Invitation d'un compte qui EXISTE déjà sur la plateforme (décision du propriétaire 2026-12-19) : appartenance INACTIVE
 * (aucun accès, pas membre actif, invisible de utilisateurDeLOrganisation) + lien à usage unique 72 h envoyé AU
 * titulaire par le chemin d'invitation existant ; il l'accepte lui-même connecté à son compte. Compte qui ne peut pas
 * être invité (sous-traitant, plateforme, désactivé) : rien n'est créé ni envoyé, mais la réponse est la même (aucune
 * fuite d'existence). Rend `envoye` (true si rien à envoyer). L'appelant a vérifié la limite `utilisateurs`.
 */
async function inviterCompteExistant(
  organizationId: string,
  organisation: string,
  existant: { id: string; email: string; role: Role; active: boolean; platformRole: unknown },
  e: { nom: string; role: Role },
  par: { id: string; name?: string | null; email?: string | null },
): Promise<boolean> {
  if (existant.role === "SOUS_TRAITANT" || existant.platformRole || !existant.active) return true;
  await prisma.membership.upsert({
    where: { userId_organizationId: { userId: existant.id, organizationId } },
    create: { userId: existant.id, organizationId, role: e.role, actif: false },
    update: { role: e.role }, // appartenance inactive existante (invitation à renouveler) : reste inactive
  });
  const db = prismaPourOrg(prisma, organizationId);
  const { jeton } = await db.$transaction((tx) => emettreJeton(tx as unknown as PrismaClient, organizationId, existant.id));
  const heures = Math.round(DUREE_INVITATION_MS / 3600_000);
  return envoyer(existant.email, courrielInvitationEmploye({
    nom: e.nom, organisation, invitePar: par.name ?? par.email ?? "", lien: lienInvitation(jeton), heures, urlConnexion: urlConnexion(), compteExistant: true,
  }));
}

const RE_COURRIEL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Compte existant (courriel déjà inscrit) proposé dans `organizationId` par un administrateur (Réglages → Utilisateurs,
 * toute entreprise, Exemple comprise) : déjà membre actif = refus (sa propre équipe, aucune fuite) ; sinon limite
 * `utilisateurs` (QuotaDepasse, comme pour un nouveau compte) puis invitation par acceptation + journal neutre.
 * null = aucun compte avec ce courriel (l'appelant crée le compte comme avant).
 */
export async function inviterSiCompteExistant(
  organizationId: string,
  e: { nom: string; courriel: string; role: Role },
  par: { id: string; name?: string | null; email?: string | null },
): Promise<{ envoye: boolean } | null> {
  const courriel = e.courriel.trim().toLowerCase();
  const existant = await prisma.user.findUnique({ where: { email: courriel }, select: { id: true, email: true, role: true, active: true, platformRole: true } });
  if (!existant) return null;
  const m = await prisma.membership.findUnique({ where: { userId_organizationId: { userId: existant.id, organizationId } }, select: { actif: true } });
  if (m?.actif) throw new InvitationRefusee("Cette personne est déjà membre de l'entreprise.");
  const { verifierPlaceUtilisateur } = await import("@/lib/acces/quotas");
  await verifierPlaceUtilisateur(organizationId);
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { nom: true } });
  const envoye = await inviterCompteExistant(organizationId, org?.nom ?? "", existant, e, par);
  await journaliser(organizationId, par, ligneInvitation({ nom: e.nom, courriel, role: e.role }, envoye));
  return { envoye };
}

/**
 * Invite un employé dans l'organisation (NON opératrice) : nouveau compte (mot de passe inutilisable) + Membership + lien
 * à usage unique 72 h par courriel « Battlefield » ; compte EXISTANT : invitation à accepter (inviterCompteExistant),
 * jamais membre d'office. Réponse, statut et journal IDENTIQUES dans les deux cas (aucune fuite d'existence ni du vrai
 * nom). Limite `utilisateurs` (R9). Même mécanique que l'invitation du propriétaire (JetonActivation, empreinte seulement).
 */
export async function inviterMembre(
  organizationId: string,
  e: { nom: unknown; courriel: unknown; role: unknown },
  par: { id: string; name?: string | null; email?: string | null },
): Promise<{ statut: "invite"; envoye: boolean; userId: string }> {
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { nom: true, estOperateur: true } });
  if (!org || org.estOperateur) throw new InvitationRefusee("Organisation introuvable.");
  const nom = typeof e.nom === "string" ? e.nom.trim().slice(0, 120) : "";
  const courriel = typeof e.courriel === "string" ? e.courriel.trim().toLowerCase().slice(0, 200) : "";
  const role = (ROLES_INVITABLES as readonly string[]).includes(e.role as string) ? (e.role as RoleInvitable) : null;
  if (nom.length < 2) throw new InvitationRefusee("Nom requis.");
  if (!RE_COURRIEL.test(courriel)) throw new InvitationRefusee("Courriel invalide.");
  if (!role) throw new InvitationRefusee("Rôle invalide.");
  const existant = await prisma.user.findUnique({ where: { email: courriel }, select: { id: true, email: true, role: true, active: true, platformRole: true } });
  if (existant) {
    const m = await prisma.membership.findUnique({ where: { userId_organizationId: { userId: existant.id, organizationId } }, select: { actif: true } });
    if (m?.actif) throw new InvitationRefusee("Cette personne est déjà membre de l'entreprise.");
  }
  const { verifierPlaceUtilisateur } = await import("@/lib/acces/quotas");
  try {
    await verifierPlaceUtilisateur(organizationId);
  } catch (err) {
    throw new InvitationRefusee((err as Error).message);
  }
  if (existant) {
    const envoye = await inviterCompteExistant(organizationId, org.nom, existant, { nom, role }, par);
    await journaliser(organizationId, par, ligneInvitation({ nom, courriel, role }, envoye));
    return { statut: "invite", envoye, userId: existant.id };
  }
  const hash = await hashInutilisable();
  const user = await prisma.user.create({ data: { email: courriel, name: nom, passwordHash: hash, role, memberships: { create: [{ organizationId, role }] } }, select: { id: true } });
  const db = prismaPourOrg(prisma, organizationId);
  const { jeton } = await db.$transaction((tx) => emettreJeton(tx as unknown as PrismaClient, organizationId, user.id));
  const heures = Math.round(DUREE_INVITATION_MS / 3600_000);
  const envoye = await envoyer(courriel, courrielInvitationEmploye({ nom, organisation: org.nom, invitePar: par.name ?? par.email ?? "", lien: lienInvitation(jeton), heures, urlConnexion: urlConnexion() }));
  await journaliser(organizationId, par, ligneInvitation({ nom, courriel, role }, envoye));
  return { statut: "invite", envoye, userId: user.id };
}
