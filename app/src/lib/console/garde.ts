import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/session";
import { decisionConsole, type DecisionConsole, type RolePlateforme } from "./acces";

/**
 * Gardes SERVEUR de la console de la plateforme (module 13 R4). Toutes les pages, actions et routes de la console les
 * appellent (pas seulement le menu) : rôle de plateforme lu EN BASE à chaque fois (retrait immédiat), 2FA active,
 * session de 8 h au plus depuis la connexion, jamais pendant une session support.
 */

export interface AdminConsole extends SessionUser {
  platformRole: RolePlateforme;
}

/** Rôle de plateforme et état de la 2FA d'un compte (lus en base). */
export async function etatPlateforme(userId: string): Promise<{ platformRole: RolePlateforme | null; deuxFacteurs: boolean }> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { platformRole: true, active: true, deuxFacteurs: { select: { actifDepuis: true } } },
  });
  if (!u?.active) return { platformRole: null, deuxFacteurs: false };
  return { platformRole: u.platformRole, deuxFacteurs: !!u.deuxFacteurs?.actifDepuis };
}

export async function decisionPour(user: SessionUser, maintenant = Date.now()): Promise<{ decision: DecisionConsole; platformRole: RolePlateforme | null }> {
  if (user.support) return { decision: "refuse", platformRole: null };
  const e = await etatPlateforme(user.id);
  return { decision: decisionConsole({ ...e, connecteLe: user.connecteLe, enSupport: !!user.support }, maintenant), platformRole: e.platformRole };
}

function renvoyer(decision: Exclude<DecisionConsole, "ok">, user?: SessionUser): never {
  if (decision === "2fa") redirect("/admin/acces?raison=2fa");
  if (decision === "reconnexion") redirect("/admin/acces?raison=reconnexion");
  // Compte de la plateforme refusé (rôle retiré, compte désactivé) : /dashboard le renverrait vers /admin (boucle) → fin de session.
  if (user?.plateforme && !user.support) redirect("/api/session/fin?raison=acces");
  redirect("/dashboard");
}

/** Page ou route de la console : l'administrateur de la plateforme, sinon renvoi (rien n'est révélé). */
// lib/session (Auth.js) en import dynamique : ce module reste utilisable hors de Next (tests d'intégration, scripts).
async function utilisateurRequis(): Promise<SessionUser> {
  const { requireUser } = await import("@/lib/session");
  return requireUser();
}

export async function exigerConsole(): Promise<AdminConsole> {
  const user = await utilisateurRequis();
  return verifierConsole(user);
}

/** Même contrôle pour un utilisateur déjà résolu (action(), roles: "plateforme"). */
export async function verifierConsole(user: SessionUser): Promise<AdminConsole> {
  const { decision, platformRole } = await decisionPour(user);
  if (decision !== "ok" || !platformRole) renvoyer(decision === "ok" ? "refuse" : decision, user);
  return { ...user, platformRole };
}

/** Pour les routes API : null si refusé (la route répond 403 elle-même). */
export async function adminConsoleOuNull(): Promise<AdminConsole | null> {
  const { currentUser } = await import("@/lib/session");
  const user = await currentUser();
  if (!user) return null;
  const { decision, platformRole } = await decisionPour(user);
  return decision === "ok" && platformRole ? { ...user, platformRole } : null;
}

