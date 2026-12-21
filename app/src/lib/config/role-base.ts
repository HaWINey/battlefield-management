import { journal } from "@/lib/journal";

/**
 * Contrôle de démarrage (audit 2e organisation, M4) : le rôle Postgres de la connexion de l'APPLICATION
 * (DATABASE_URL_APP, client `prisma`) ne doit PAS contourner le Row Level Security. Une ligne perdue dans .env, ou une
 * URL qui pointe vers le rôle propriétaire `crm`, ferait tourner toute l'app en superuser sans aucun signe : la 2e
 * barrière d'isolation entre compagnies disparaîtrait en silence.
 *  - production : rôle superuser ou bypassrls → alerte (alerterBug, une par 6 h) PUIS refus de démarrer ;
 *  - ailleurs (staging, test) : avertissement seulement ;
 *  - base injoignable au moment du contrôle : avertissement (l'entrypoint vient de migrer : rare), on ne bloque pas.
 */
export interface RoleBase {
  utilisateur: string;
  bypassrls: boolean;
  superuser: boolean;
}

export type VerdictRole = { ok: true } | { ok: false; bloquer: boolean; message: string };

/** Fonction pure : verdict sur le rôle lu. */
export function jugerRole(r: RoleBase | null, production: boolean): VerdictRole {
  if (!r) return { ok: false, bloquer: false, message: "[config] ⚠ rôle de la connexion de l'application introuvable dans pg_roles : contrôle RLS non fait." };
  if (!r.bypassrls && !r.superuser) return { ok: true };
  const pourquoi = [r.superuser ? "superuser" : null, r.bypassrls ? "bypassrls" : null].filter(Boolean).join(" + ");
  return {
    ok: false,
    bloquer: production,
    message:
      `[config] ✗ la connexion de l'application utilise le rôle « ${r.utilisateur} » (${pourquoi}) : le RLS est CONTOURNÉ. ` +
      "DATABASE_URL_APP doit viser le rôle crm_app (migrations-manuelles/2026-11-16-crm-app.sql).",
  };
}

type ClientRaw = { $queryRawUnsafe<T = unknown>(q: string): Promise<T> };

export async function lireRole(db: ClientRaw): Promise<RoleBase | null> {
  const [r] = await db.$queryRawUnsafe<{ u: string; bypass: boolean; superuser: boolean }[]>(
    "SELECT current_user::text AS u, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user",
  );
  return r ? { utilisateur: r.u, bypassrls: !!r.bypass, superuser: !!r.superuser } : null;
}

/**
 * Lit le rôle par le client de l'application et applique le verdict. Lève (refus de démarrer) en production si le
 * RLS est contourné. `alerter` : alerterBug par défaut (injectable pour les tests).
 */
export async function verifierRoleBase(
  db: ClientRaw,
  production: boolean,
  alerter: (cle: string, texte: string) => Promise<unknown> = async (cle, texte) => (await import("@/lib/notify-admin")).alerterBug(cle, texte),
): Promise<VerdictRole> {
  let role: RoleBase | null;
  try {
    role = await lireRole(db);
  } catch (e) {
    journal.warn("[config] ⚠ contrôle du rôle de la base impossible (base injoignable ?) : démarrage quand même.", e);
    return { ok: false, bloquer: false, message: "contrôle impossible" };
  }
  const v = jugerRole(role, production);
  if (v.ok) {
    journal.info(`[config] ✓ connexion de l'application : rôle ${role!.utilisateur}, RLS appliqué.`);
    return v;
  }
  if (!v.bloquer) {
    journal.warn(v.message);
    return v;
  }
  await Promise.resolve(alerter("config:role-rls", "le CRM refuse de démarrer : sa connexion de base contourne le RLS (DATABASE_URL_APP à corriger dans .env).")).catch(() => undefined);
  throw new Error(v.message);
}
