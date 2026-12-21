import { cache } from "react";
import { redirect } from "next/navigation";
import { auth, authBrut } from "@/auth";
import type { Role } from "@prisma/client";
import { accueilDuRole, rolesPour } from "@/lib/securite/permissions";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import type { SupportSession } from "@/lib/console/support-jeton";
import { acteurMcp } from "@/lib/mcp/acteur";

export interface SessionUser {
  id: string;
  name?: string | null;
  email?: string | null;
  role: Role;
  /** Organisation active (T7.9) ; absente des jetons d'avant T7.9 (= organisation opératrice). */
  orgId?: string;
  /** Heure de la connexion (ms) — console de la plateforme (module 13 R4). */
  connecteLe?: number;
  /** Session support en cours (module 13 R16) : l'utilisateur est la CIBLE, l'identité réelle est ici. */
  support?: SupportSession;
  /** Compte de la PLATEFORME (aucune organisation) : console seulement. */
  plateforme?: boolean;
}

/**
 * Module 13 R15/R17 : statut bloquant (SUSPENDUE / FERMEE) de l'organisation de la session, sinon null.
 * Opératrice (Exemple) : null sans aucune requête.
 */
async function blocageDeSession(orgId: string | undefined): Promise<"SUSPENDUE" | "FERMEE" | null> {
  if (!orgId || orgId === ORG_OPERATEUR_ID) return null;
  const { statutOrganisation, estStatutBloque } = await import("@/lib/organisation/statut");
  const s = await statutOrganisation(orgId);
  return estStatutBloque(s) ? (s as "SUSPENDUE" | "FERMEE") : null;
}

/**
 * Mémo PAR RENDU (React.cache, vitesse 2026-11-20) : gabarit, generateMetadata et page lisent la session une seule fois.
 * Hors rendu (actions serveur, routes d'API, tests) React.cache n'a pas de portée : appel direct à chaque fois — un
 * changement de session pendant une action est donc toujours vu.
 */
const parRendu: <F extends (...a: never[]) => unknown>(f: F) => F = typeof cache === "function" ? cache : (f) => f;

/** Utilisateur courant ou undefined (session d'une entreprise suspendue ou fermée = coupée : undefined). */
export const currentUser = parRendu(lireUtilisateurCourant);

async function lireUtilisateurCourant(): Promise<SessionUser | undefined> {
  // Pont MCP (plan 18) : identité vérifiée par le jeton du connecteur (lib/mcp/acteur.ts), jamais par le modèle.
  const mcp = acteurMcp();
  if (mcp) return mcp;
  const session = await auth();
  if (!session?.user) return undefined;
  if (await blocageDeSession(session.user.orgId)) return undefined;
  // Rôle relu dans l'appartenance (à chaque requête) : un rôle changé s'applique sans reconnexion, dès la requête suivante.
  // Session support ou compte de la plateforme : rôle du jeton (identité de la cible / aucune organisation).
  let role = session.user.role as Role;
  if (!session.user.support && !session.user.plateforme && session.user.id) {
    const r = await import("@/lib/organisation/session")
      .then((m) => m.roleMembre(session.user.id, session.user.orgId ?? ORG_OPERATEUR_ID))
      .catch(() => null);
    if (r && r !== "SOUS_TRAITANT") role = r as Role;
  }
  return {
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
    role,
    orgId: session.user.orgId,
    ...(typeof session.user.connecteLe === "number" ? { connecteLe: session.user.connecteLe } : {}),
    ...(session.user.support ? { support: session.user.support } : {}),
    ...(session.user.plateforme ? { plateforme: true } : {}),
  };
}

/** Exige un utilisateur connecté (sinon redirige vers /login). */
export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) {
    // Entreprise suspendue ou fermée (R15/R17) : la session est effacée et la page de connexion explique pourquoi.
    const s = await auth();
    const blocage = s?.user ? await blocageDeSession(s.user.orgId) : null;
    if (blocage) redirect(`/api/session/fin?raison=${blocage === "FERMEE" ? "fermee" : "suspendue"}`);
    // Compte du portail : jamais de session CRM (verrou n° 2, src/auth.ts) → renvoyé au portail.
    const brut = await authBrut();
    if ((brut?.user as { role?: string } | undefined)?.role === "SOUS_TRAITANT") redirect("/portail");
    redirect("/login");
  }
  return user;
}

/** Exige un des rôles donnés (le SUPERADMIN passe partout). */
export async function requireRole(...roles: Role[]): Promise<SessionUser> {
  const user = await requireUser();
  // Rôle insuffisant : accueil du rôle (/dashboard, /projets pour un chargé de projet, /terrain pour un vendeur PAP).
  if (user.role !== "SUPERADMIN" && !roles.includes(user.role)) redirect(accueilDuRole(user.role));
  return user;
}

/** Exige un rôle finance (factures, paiements, dépenses : matrice R10 — ADMIN, OFFICE, COMPTABLE ; SUPERADMIN passe). */
export async function requireFinance(): Promise<SessionUser> {
  return requireRole(...rolesPour("factures"));
}

/** Exige le droit d'écriture comptable (écriture manuelle, clôture, récurrents, banque : ADMIN, COMPTABLE). */
export async function requireComptabilite(): Promise<SessionUser> {
  return requireRole(...rolesPour("comptabilite.ecriture"));
}

/** Bureau et plus (SUPERADMIN/ADMIN/OFFICE) : peut éditer projets, devis, finances. */
export function isOfficeOrAbove(role: Role): boolean {
  return role === "SUPERADMIN" || role === "ADMIN" || role === "OFFICE";
}

/** Le terrain (FIELD) a un accès restreint : pas de finances ni gestion users. */
export function canEditFinance(role: Role): boolean {
  return role === "SUPERADMIN" || rolesPour("factures").includes(role);
}

/**
 * Un acteur peut-il modifier le compte cible ?
 * - SUPERADMIN : tout le monde.
 * - ADMIN : tout le monde SAUF les SUPERADMIN.
 * - autres : personne.
 */
export function canEditUser(actor: Role, target: Role): boolean {
  // Compte du portail : géré depuis la fiche du sous-traitant seulement (jamais promu en employé ici).
  if (target === "SOUS_TRAITANT") return false;
  if (actor === "SUPERADMIN") return true;
  if (actor === "ADMIN") return target !== "SUPERADMIN";
  return false;
}

/** Rôles qu'un acteur peut attribuer (seul un SUPERADMIN peut créer un SUPERADMIN).
 *  SOUS_TRAITANT n'y est JAMAIS : un compte du portail se crée depuis la fiche du sous-traitant. */
export function assignableRoles(actor: Role): Role[] {
  if (actor === "SUPERADMIN") return ["SUPERADMIN", "ADMIN", "OFFICE", "CHARGE_PROJET", "COMPTABLE", "FIELD", "VENDEUR_PAP"];
  if (actor === "ADMIN") return ["ADMIN", "OFFICE", "CHARGE_PROJET", "COMPTABLE", "FIELD", "VENDEUR_PAP"];
  return [];
}


/**
 * Outils de la plateforme branchés sur les comptes de Exemple (Terminal : hôte) :
 * SUPERADMIN ET organisation active = opératrice. Un SUPERADMIN dans une autre organisation ne doit jamais y accéder.
 */
export function estOperateurSession(user: { orgId?: string } | null | undefined): boolean {
  return (user?.orgId ?? ORG_OPERATEUR_ID) === ORG_OPERATEUR_ID;
}

/**
 * Approbations IA (/securite/approbations) : SUPERADMIN ; dans une organisation NON opératrice, aussi son ADMIN
 * (le connecteur Claude de cette entreprise y crée ses demandes). Chez Exemple : SUPERADMIN seulement, comme avant.
 */
export function peutApprouverActionsIa(user: { role: Role; orgId?: string }): boolean {
  return user.role === "SUPERADMIN" || (user.role === "ADMIN" && !estOperateurSession(user));
}
