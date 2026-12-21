/**
 * Journal applicatif (côté serveur).
 *
 * Production : UNE ligne JSON par événement (`docker logs crm-app` reste lisible et devient
 * filtrable : `docker logs crm-app 2>&1 | grep '"niveau":"error"'`).
 * Développement / tests : texte lisible, via console.* (les tests qui espionnent console marchent).
 *
 *   journal.error("[jobs] échec", err)      journal.warn("[sms] désactivé")      journal.info("[worker] ok")
 *
 * Le préfixe « [module] » du message devient le champ `module`. Une Error est sérialisée
 * (message + pile courte). Ne JAMAIS y mettre de secret ni de mot de passe.
 */

type Niveau = "info" | "warn" | "error";

const PREFIXE = /^\[([^\]]{1,40})\]\s*/;

/**
 * Erreur → objet lisible. Garde `code` / `errno` (ECONNREFUSED, ETIMEDOUT…) et la `cause` sur 2 niveaux (L2B-44) :
 * un « fetch failed » de Node cache la vraie raison réseau dans `cause`.
 */
function serialiserErreur(e: Error, niveau = 0): Record<string, unknown> {
  const o: Record<string, unknown> = { message: e.message, nom: e.name };
  if (niveau === 0) o.pile = e.stack?.split("\n").slice(1, 6).map((l) => l.trim());
  const x = e as Error & { code?: unknown; errno?: unknown; cause?: unknown };
  if (x.code !== undefined && x.code !== null) o.code = x.code;
  if (x.errno !== undefined && x.errno !== null) o.errno = x.errno;
  if (x.cause !== undefined && x.cause !== null && niveau < 2) {
    o.cause = x.cause instanceof Error ? serialiserErreur(x.cause, niveau + 1) : serialiserSimple(x.cause);
  }
  return o;
}

function serialiserSimple(v: unknown): unknown {
  if (typeof v === "object" && v !== null) {
    try {
      JSON.stringify(v);
      return v;
    } catch {
      return String(v);
    }
  }
  return v;
}

function serialiser(v: unknown): unknown {
  return v instanceof Error ? serialiserErreur(v) : serialiserSimple(v);
}

function ecrire(niveau: Niveau, args: unknown[]): void {
  const sortie = niveau === "error" ? console.error : niveau === "warn" ? console.warn : console.log;
  if (process.env.NODE_ENV !== "production") {
    sortie(...args);
    return;
  }
  let message = typeof args[0] === "string" ? (args[0] as string) : "";
  const reste = typeof args[0] === "string" ? args.slice(1) : args;
  const m = message.match(PREFIXE);
  const nomModule = m?.[1];
  if (m) message = message.slice(m[0].length);
  const ligne: Record<string, unknown> = { t: new Date().toISOString(), niveau, ...(nomModule ? { module: nomModule } : {}), message };
  if (reste.length === 1) ligne.detail = serialiser(reste[0]);
  else if (reste.length > 1) ligne.detail = reste.map(serialiser);
  sortie(JSON.stringify(ligne));
}

export const journal = {
  info: (...args: unknown[]) => ecrire("info", args),
  warn: (...args: unknown[]) => ecrire("warn", args),
  error: (...args: unknown[]) => ecrire("error", args),
};

/**
 * Pour les opérations « au mieux » (mise à jour secondaire, nettoyage de fichier temporaire) :
 * l'échec ne doit pas interrompre le flux, mais il ne doit plus passer inaperçu.
 *   await prisma.x.update(...).catch(ignorerErreur("partenaires.reponses"))
 * Les fichiers déjà absents (ENOENT) ne sont pas signalés.
 */
export function ignorerErreur(contexte: string) {
  return (e: unknown): void => {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return;
    journal.warn(`[${contexte}] opération secondaire en échec (ignorée)`, e);
  };
}
