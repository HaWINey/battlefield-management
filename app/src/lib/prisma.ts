import { AsyncLocalStorage } from "node:async_hooks";
import { Prisma, PrismaClient } from "@prisma/client";
import { estModeleScope, verifierContexte } from "./organisation/modeles";
import { TRANSACTION_ORG } from "./organisation/transaction-org";
import { noterRequete } from "./perf/mesure";

/**
 * Clients Prisma.
 *
 * `prisma` — client de l'APPLICATION. Connexion DATABASE_URL_APP si présente (rôle crm_app : non propriétaire,
 * filtré par Row Level Security), sinon DATABASE_URL (rôle crm, propriétaire : RLS contourné, comportement d'avant).
 * Chaque requête qui touche une table d'organisation s'exécute dans une transaction qui commence par
 * `set_config('app.org_id', <organisation>, true)` :
 *   - modèle scopé (ORG_SCOPED_MODELS) : organisation lue dans ses arguments (la garde ci-dessous l'exige) ;
 *   - modèle de plateforme qui INCLUT des relations (include / select imbriqué / _count) : organisation active
 *     (getOrgId()), car une relation peut être une table d'organisation ;
 *   - transaction interactive `$transaction(async (tx) => …)` : posée au début (organisation du client enveloppé
 *     par prismaPourOrg, sinon getOrgId()), puis reposée par la garde si une requête du tx vise une autre organisation ;
 *   - transaction en lot `$transaction([…])` : posée en tête du lot ; chaque requête du lot doit être de cette organisation.
 * Pour crm_app, une requête sur une table d'organisation SANS app.org_id lève une erreur en base (public.org_courante(),
 * migration 20261116220000) : un oubli se voit, il ne renvoie jamais 0 ligne en silence.
 * SQL brut ($queryRaw…) : AUCUNE pose automatique → `prismaPourOrg(prisma, org).$transaction((tx) => tx.$queryRaw…)`
 * pour une organisation, ou `prismaPlateforme` pour une requête volontairement multi-organisations.
 *
 * `prismaPlateforme` — client du PROPRIÉTAIRE (DATABASE_URL, rôle crm, RLS contourné), pour ce qui couvre TOUTES les
 * organisations par construction : réservation des jobs (FOR UPDATE SKIP LOCKED), santé, invariants, scripts.
 * L'utiliser exprès, jamais pour une page d'une organisation. Même garde ORG_SCOPED_MODELS que `prisma`.
 */

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaPlateforme: PrismaClient | undefined;
};

const LOG: Prisma.LogLevel[] = process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"];

interface EtatTransaction {
  tx: Prisma.TransactionClient;
  org: string | null;
}
const transactionEnCours = new AsyncLocalStorage<EtatTransaction>();
const lotEnCours = new AsyncLocalStorage<string | null>();
const resolutionEnCours = new AsyncLocalStorage<true>();

const orgDe = (o: unknown): string | null => {
  const v = (o as { organizationId?: unknown } | null | undefined)?.organizationId;
  return typeof v === "string" && v ? v : null;
};

/** Organisation portée par les arguments d'une opération sur un modèle scopé (null si aucune). Fonction pure. */
export function organisationDesArguments(args: unknown): string | null {
  const a = (args ?? {}) as Record<string, unknown>;
  if (Array.isArray(a.data)) return a.data.length ? orgDe(a.data[0]) : null;
  return orgDe(a.where) ?? orgDe(a.data) ?? orgDe(a.create);
}

/** Vrai si les arguments chargent des relations (include, select imbriqué, _count). Fonction pure. */
export function chargeDesRelations(args: unknown): boolean {
  const a = (args ?? {}) as Record<string, unknown>;
  if (a.include) return true;
  const s = a.select as Record<string, unknown> | undefined;
  return !!s && Object.values(s).some((v) => v !== null && typeof v === "object");
}

const poserOrg = (db: { $executeRaw: PrismaClient["$executeRaw"] }, org: string) =>
  db.$executeRaw`SELECT set_config('app.org_id', ${org}, true)`;

async function orgActive(): Promise<string | null> {
  // Import dynamique : contexte.ts → session.ts → prisma (cycle). Pendant la résolution de la session
  // (Membership, User : tables de plateforme sans relation d'organisation), aucune pose.
  const { getOrgId } = await import("./organisation/contexte");
  try {
    return await resolutionEnCours.run(true, () => getOrgId());
  } catch (e) {
    // Session SANS organisation (compte de la plateforme, console) : aucune pose. Une relation d'organisation chargée
    // quand même lèverait l'erreur de la base pour crm_app (fail closed) : rien n'est lu au hasard.
    if ((e as Error)?.name === "AccesOrganisationRefuse") return null;
    // Aucune organisation connue (mode strict du repli, lib/organisation/repli.ts) : même chose, aucune pose (fail closed).
    if ((e as Error)?.name === "ContexteOrganisationManquant") return null;
    throw e;
  }
}

/**
 * Exécute fn sans pose automatique d'organisation pour les modèles de PLATEFORME avec relations (résolution de la
 * session : Membership/User). Sans ça, la résolution (mémorisée par requête) attendrait getOrgId(), qui l'attend : interblocage.
 */
export function horsOrganisation<T>(fn: () => Promise<T>): Promise<T> {
  return resolutionEnCours.run(true, fn);
}

/** Garde ORG_SCOPED_MODELS (étape 7 R2) + repose d'app.org_id dans une transaction interactive. */
function garder(c: PrismaClient): void {
  // Middleware (et non $extends) : il voit les arguments injectés par prismaPourOrg (Proxy) AVANT la requête.
  c.$use(async (params, next) => {
    verifierContexte(params.model, params.action, params.args);
    if (params.runInTransaction && estModeleScope(params.model)) {
      const etat = transactionEnCours.getStore();
      const org = organisationDesArguments(params.args);
      if (etat && org && org !== etat.org) {
        await poserOrg(etat.tx, org);
        etat.org = org;
      }
    }
    // L10-01 : durée de chaque requête (journalisée seulement si lente ; modèle + opération, jamais les arguments).
    const t0 = performance.now();
    try {
      return await next(params);
    } finally {
      noterRequete(params.model, params.action, performance.now() - t0);
    }
  });
}

function creerApplication(): PrismaClient {
  const url = process.env.DATABASE_URL_APP;
  const base = new PrismaClient({ log: LOG, ...(url ? { datasourceUrl: url } : {}) });
  garder(base);

  const etendu = base.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, args, query }) {
          if (lotEnCours.getStore() !== undefined) {
            const lot = lotEnCours.getStore();
            const org = estModeleScope(model) ? organisationDesArguments(args) : null;
            if (org && lot && org !== lot) throw new Error(`Transaction en lot de l'organisation ${lot} : requête ${model} d'une autre organisation (${org}).`);
            return query(args);
          }
          let org: string | null = null;
          if (estModeleScope(model)) org = organisationDesArguments(args);
          else if (chargeDesRelations(args) && !resolutionEnCours.getStore()) org = await orgActive();
          if (!org) return query(args);
          const [, r] = await base.$transaction([poserOrg(base, org), query(args) as Prisma.PrismaPromise<unknown>]);
          return r;
        },
      },
    },
  });

  async function transaction(arg: unknown, options?: unknown, orgExplicite?: string): Promise<unknown> {
    const org = orgExplicite ?? (await orgActive());
    if (typeof arg === "function") {
      return base.$transaction(async (tx) => {
        if (org) await poserOrg(tx, org);
        return transactionEnCours.run({ tx, org }, () => (arg as (t: Prisma.TransactionClient) => Promise<unknown>)(tx));
      }, options as Parameters<PrismaClient["$transaction"]>[1]);
    }
    if (!Array.isArray(arg)) throw new Error("$transaction : fonction ou tableau attendu.");
    if (!org) return base.$transaction(arg as Prisma.PrismaPromise<unknown>[], options as { isolationLevel?: Prisma.TransactionIsolationLevel });
    const r = await lotEnCours.run(org, () =>
      base.$transaction([poserOrg(base, org), ...(arg as Prisma.PrismaPromise<unknown>[])], options as { isolationLevel?: Prisma.TransactionIsolationLevel }),
    );
    return r.slice(1);
  }

  return new Proxy(etendu as unknown as PrismaClient, {
    get(cible, prop) {
      if (prop === "$transaction") return (arg: unknown, options?: unknown) => transaction(arg, options);
      if (prop === TRANSACTION_ORG) return (org: string, arg: unknown, options?: unknown) => transaction(arg, options, org);
      if (prop === "$use") return base.$use.bind(base);
      const v = Reflect.get(cible, prop, cible) as unknown;
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(cible) : v;
    },
  });
}

function creerPlateforme(): PrismaClient {
  const c = new PrismaClient({ log: LOG });
  garder(c);
  return c;
}

export const prisma = globalForPrisma.prisma ?? creerApplication();

/** Rôle propriétaire (RLS contourné) : seulement pour ce qui couvre toutes les organisations (voir l'en-tête). */
export const prismaPlateforme: PrismaClient = process.env.DATABASE_URL_APP
  ? (globalForPrisma.prismaPlateforme ?? creerPlateforme())
  : prisma;

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
  if (process.env.DATABASE_URL_APP) globalForPrisma.prismaPlateforme = prismaPlateforme;
}

/**
 * SQL brut d'UNE organisation par le client de l'application : chaque appel s'exécute dans une transaction qui pose
 * d'abord app.org_id (RLS, rôle crm_app). Même signature que $queryRaw / $executeRaw (gabarit ou Prisma.sql).
 */
export function sqlOrg(org: string) {
  const enLot = <T>(p: Prisma.PrismaPromise<T>): Promise<T> =>
    ((prisma as unknown as Record<symbol, (o: string, a: unknown) => Promise<unknown[]>>)[TRANSACTION_ORG](org, [p])).then((r) => r[0] as T);
  return {
    $queryRaw<T = unknown>(requete: TemplateStringsArray | Prisma.Sql, ...valeurs: unknown[]): Promise<T> {
      return enLot(prisma.$queryRaw<T>(requete as TemplateStringsArray, ...valeurs));
    },
    $executeRaw(requete: TemplateStringsArray | Prisma.Sql, ...valeurs: unknown[]): Promise<number> {
      return enLot(prisma.$executeRaw(requete as TemplateStringsArray, ...valeurs));
    },
  };
}
