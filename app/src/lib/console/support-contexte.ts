import { AsyncLocalStorage } from "node:async_hooks";
import type { SupportSession } from "./support-jeton";

/**
 * Session support en cours (module 13 R16) pour le code serveur appelé pendant une action : le journal de l'entreprise
 * (recordAudit) inscrit alors l'identité RÉELLE. Posée par action() (src/server/action.ts) ; à défaut, lue dans la
 * session de la requête (routes API).
 */
const contexte = new AsyncLocalStorage<SupportSession>();

export function avecSupport<T>(s: SupportSession, fn: () => Promise<T>): Promise<T> {
  return contexte.run(s, fn);
}

export async function supportCourant(): Promise<SupportSession | null> {
  const s = contexte.getStore();
  if (s) return s;
  try {
    const { headers } = await import("next/headers");
    headers(); // hors requête : lève → pas de session support
  } catch {
    return null;
  }
  try {
    const { auth } = await import("@/auth");
    return (await auth())?.user?.support ?? null;
  } catch {
    return null;
  }
}

/** Nom inscrit dans le journal de l'entreprise pour une action faite en session support. */
export function nomJournalSupport(s: SupportSession): string {
  return `${s.reelNom} (session support, pour ${s.cibleNom})`;
}
