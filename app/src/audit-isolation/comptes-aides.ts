/**
 * Audit « 2e organisation » — aides PROPRES au fichier comptes.int.test.ts (comptes, membres, rôles, changement de
 * compagnie, plateforme, contexte). N'ajoute rien au banc commun (banc.ts / aides.ts / mocks.ts) : contournements locaux.
 *
 *  - requeteJeton : requête avec un JETON tel qu'il est (orgId et rôle donnés), SANS la revérification de enTantQue, SANS
 *    organisation imposée et SANS vider le cache d'appartenance : c'est lib/organisation/session.ts qui décide seul
 *    (jeton forgé, jeton périmé après un retrait d'appartenance, cache de 30 s).
 *  - decisionMiddleware : la VRAIE décision du middleware (authConfig.callbacks.authorized de src/auth.config.ts).
 *  - etatCompte / restaurerCompte : instantané d'un compte global (User + Membership) et remise en état après un essai.
 */
import { NextRequest } from "next/server";
import { horsOrganisation, prisma, prismaPlateforme } from "@/lib/prisma";
import { viderCacheAppartenance } from "@/lib/organisation/session";
import { authConfig } from "@/auth.config";
import { dansRequete, type SessionSimulee } from "./mocks";
import type { ResultatAppel } from "./aides";

/** Requête d'un jeton (orgId, rôle) tel quel : aucune vérification ni organisation imposée, cache d'appartenance intact. */
export async function requeteJeton<T>(u: { id: string }, orgId: string, fn: () => Promise<T>, role?: string): Promise<T> {
  const x = await horsOrganisation(() => prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { id: true, name: true, email: true, role: true } }));
  const m = await horsOrganisation(() => prisma.membership.findUnique({ where: { userId_organizationId: { userId: u.id, organizationId: orgId } }, select: { role: true } }));
  const s: SessionSimulee = { id: x.id, name: x.name, email: x.email, role: role ?? m?.role ?? x.role, orgId };
  return dansRequete(s, fn);
}

/** true = l'appel a été refusé (exception, redirect(), notFound(), ou `{ ok: false }` rendu par l'action). */
export function refuse(r: ResultatAppel<unknown>): boolean {
  if (!r.ok) return true;
  const v = r.valeur as { ok?: unknown } | null | undefined;
  return typeof v === "object" && v !== null && v.ok === false;
}

/** Message lisible d'un résultat (pour les messages d'échec des tests). */
export function decrire(r: ResultatAppel<unknown>): string {
  return r.ok ? JSON.stringify(r.valeur)?.slice(0, 300) ?? "undefined" : `exception : ${r.redirection ? `redirection ${r.redirection}` : r.message.slice(0, 200)}`;
}

export function formulaire(champs: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, v);
  return f;
}

// ── Middleware ──────────────────────────────────────────────────────────────────

export type DecisionMw = "permis" | "refuse" | "renvoi";

/** Décision réelle du middleware pour une session (null = sans session) : permis, refus (4xx) ou renvoi (3xx). */
export async function decisionMiddleware(user: Record<string, unknown> | null, methode: string, chemin: string): Promise<DecisionMw> {
  const autorise = authConfig.callbacks.authorized as unknown as (p: { auth: unknown; request: NextRequest }) => unknown;
  const request = new NextRequest(new URL(chemin, "https://crm.example.com"), { method: methode });
  const r = await autorise({ auth: user ? { user: { id: "u-banc", ...user }, expires: "2099-01-01T00:00:00.000Z" } : null, request });
  if (r === true) return "permis";
  if (r instanceof Response && r.status >= 300 && r.status < 400) return "renvoi";
  return "refuse";
}

// ── Comptes ─────────────────────────────────────────────────────────────────────

export interface EtatCompte {
  compte: { passwordHash: string; active: boolean; name: string; role: string; platformRole: string | null };
  appartenances: { organizationId: string; role: string; actif: boolean }[];
}

export async function etatCompte(userId: string): Promise<EtatCompte> {
  const u = await prismaPlateforme.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true, active: true, name: true, role: true, platformRole: true } });
  const ms = await prisma.membership.findMany({ where: { userId }, select: { organizationId: true, role: true, actif: true }, orderBy: { organizationId: "asc" } });
  return { compte: { ...u, role: String(u.role), platformRole: u.platformRole ? String(u.platformRole) : null }, appartenances: ms.map((m) => ({ ...m, role: String(m.role) })) };
}

/** Appartenances hors des organisations données (celles de l'attaquant). */
export const horsDe = (e: EtatCompte, orgs: string[]) => e.appartenances.filter((m) => !orgs.includes(m.organizationId));

/**
 * Remet le compte dans son état d'avant : champs globaux, appartenances d'avant (rôle, actif), et SUPPRIME les
 * appartenances créées dans `orgsAttaquant`. Le cache d'appartenance du compte est vidé.
 */
export async function restaurerCompte(userId: string, avant: EtatCompte, orgsAttaquant: string[]): Promise<void> {
  const { platformRole: _p, ...champs } = avant.compte;
  void _p;
  await prismaPlateforme.user.update({ where: { id: userId }, data: { ...champs, role: champs.role as never } });
  const garder = new Set(avant.appartenances.map((m) => m.organizationId));
  await prisma.membership.deleteMany({ where: { userId, organizationId: { in: orgsAttaquant.filter((o) => !garder.has(o)) } } });
  for (const m of avant.appartenances) {
    await prisma.membership.update({ where: { userId_organizationId: { userId, organizationId: m.organizationId } }, data: { role: m.role as never, actif: m.actif } });
  }
  viderCacheAppartenance(userId);
}

/** Supprime les comptes créés par un essai (courriels donnés) : appartenances et jetons partent en cascade. */
export async function effacerComptes(courriels: string[]): Promise<void> {
  if (!courriels.length) return;
  await prismaPlateforme.user.deleteMany({ where: { email: { in: courriels.map((c) => c.toLowerCase()) } } });
}
