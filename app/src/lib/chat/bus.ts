import { EventEmitter } from "node:events";

/**
 * Bus temps réel du chat, EN MÉMOIRE du processus Next : le CRM tourne dans UN seul conteneur,
 * donc tous les flux SSE (/api/chat/flux) y sont abonnés. ⚠️ Si un jour plusieurs instances
 * tournent en parallèle, remplacer par Postgres LISTEN/NOTIFY (même interface).
 *
 * Un événement ne transporte que des identifiants et des données déjà autorisées pour ses
 * destinataires (membres du canal).
 */
export type EvenementChat =
  | { t: "message"; canalId: string; messageId: string; parentId: string | null; auteurId: string | null }
  | { t: "maj"; canalId: string; messageId: string }
  | { t: "canal"; canalId: string }
  | { t: "lu"; canalId: string }
  /** Cloche des notifications (lib/notifications/cloche.ts) : « relis tes notifications ». */
  | { t: "notif" };

const g = globalThis as unknown as { __busChat?: EventEmitter };
const bus = g.__busChat ?? (g.__busChat = new EventEmitter().setMaxListeners(0));

export function emettre(userIds: Iterable<string>, evt: EvenementChat) {
  for (const id of new Set(userIds)) bus.emit(`u:${id}`, evt);
}

export function abonner(userId: string, fn: (evt: EvenementChat) => void): () => void {
  bus.on(`u:${userId}`, fn);
  return () => bus.off(`u:${userId}`, fn);
}
