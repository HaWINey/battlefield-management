/**
 * Lot 5 (L5-03, L5-05) — garde des ROUTES D'API du terrain (/api/terrain/rapport, imprevu, deficience, rattacher-photo)
 * appelées par la file hors ligne du téléphone (jamais une action serveur : son identifiant change à chaque build).
 *
 * Même garde que les actions qu'elles doublent (app/(app)/projets/terrain-actions.ts, `exigerTerrain`) :
 *  - session (utilisateur relu comme `requireUser` : rôle de l'appartenance, entreprise suspendue = refus) ;
 *  - rôle : liste « connecte » du rôle (`actionConnectePermise`, comme `action({ roles: "connecte" })`) ;
 *  - fonction « projets » incluse dans l'accès de l'organisation (`refusFonction`, comme `fonctionRefuseePourAction` :
 *    une écriture n'est jamais permise en lecture seule) ;
 *  - lecture des projets (`can(user, "lire", "projets")`) et projet visible (chargé de projet : les siens).
 * Plus strict : une session support est refusée (aucun envoi du terrain fait au nom d'un employé par la plateforme).
 * Réponses : 401 = pas de session (la file réessaie après reconnexion) ; 403 = refus (abandon signalé).
 */
import { NextResponse } from "next/server";
import { currentUser, type SessionUser } from "@/lib/session";
import { refusFonction } from "@/lib/acces/garde";
import { AccesRefuse, actionConnectePermise, can } from "@/lib/securite/permissions";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";

export const reponseErreur = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Utilisateur permis pour l'action `nomAction` (ex. « terrain-projet.rapport »), sinon la réponse de refus. */
export async function utilisateurTerrain(req: Request, nomAction: string): Promise<SessionUser | Response> {
  const user = await currentUser();
  if (!user) return reponseErreur("Non autorisé : reconnectez-vous.", 401);
  if (user.support) return reponseErreur("Session support : les envois du terrain ne sont pas permis.", 403);
  if (!actionConnectePermise(user.role, nomAction)) return reponseErreur("Accès refusé.", 403);
  const refus = await refusFonction("projets", req);
  if (refus) return refus;
  if (!can(user, "lire", "projets")) return reponseErreur("Accès refusé.", 403);
  return user;
}

/** Projet visible par l'utilisateur, sinon la réponse 403. */
export async function refusProjet(user: SessionUser, projectId: string | null | undefined): Promise<Response | null> {
  if (!projectId) return reponseErreur("Projet manquant.");
  try {
    await exigerProjetVisible(user, projectId);
    return null;
  } catch (e) {
    if (e instanceof AccesRefuse) return reponseErreur(e.message, 403);
    throw e;
  }
}

/** Corps JSON (objet) ou null. */
export async function lireCorps(req: Request): Promise<Record<string, unknown> | null> {
  const c = await req.json().catch(() => null);
  return c && typeof c === "object" && !Array.isArray(c) ? (c as Record<string, unknown>) : null;
}

export const texte = (v: unknown): string => (typeof v === "string" ? v : "");
export const texteOuNull = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
export const nombreOuNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
