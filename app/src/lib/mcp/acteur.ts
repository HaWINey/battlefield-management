import { AsyncLocalStorage } from "node:async_hooks";
import type { SessionUser } from "@/lib/session";

/**
 * Acteur du connecteur MCP (plan 18, pont générique, 2026-11-21).
 *
 * Le pont (lib/mcp/pont/) appelle les VRAIES actions serveur du CRM. Elles lisent l'utilisateur par currentUser()
 * (lib/session.ts), qui lit d'abord ce contexte. Il n'est posé QUE par serveur.ts, après vérification du jeton
 * OAuth (utilisateurDuJeton : compte actif, membre ADMIN/SUPERADMIN de l'organisation du jeton) ou du MCP_TOKEN.
 * Aucune donnée venue du modèle ne peut le remplir : l'identité vient du jeton, jamais des arguments.
 */
const contexte = new AsyncLocalStorage<SessionUser>();

export function avecActeurMcp<T>(user: SessionUser, fn: () => Promise<T>): Promise<T> {
  return contexte.run(Object.freeze({ ...user }), fn);
}

/** Acteur MCP en cours, ou undefined hors d'un appel du pont. */
export function acteurMcp(): SessionUser | undefined {
  return contexte.getStore();
}
