import { AsyncLocalStorage } from "node:async_hooks";
import type { PrismaClient } from "@prisma/client";
import { ORG_OPERATEUR_ID } from "./parametres";
import { ORG_SCOPED_MODELS, ContexteOrganisationManquant } from "./modeles";
import { TRANSACTION_ORG } from "./transaction-org";

/**
 * Contexte d'organisation (étape 0 R12, étape 7 R2, R5). getOrgId() = organisation active de la
 * session (Membership, T7.9), sinon l'organisation opératrice (voir getOrgId).
 *
 * Les modèles de ORG_SCOPED_MODELS (lib/organisation/modeles.ts) se lisent et s'écrivent par
 * prismaPourOrg(db, orgId) : l'extension injecte where.organizationId / data.organizationId. Sans
 * organisation, la garde de lib/prisma lève ContexteOrganisationManquant (jamais de requête
 * « toutes entreprises » par accident). Écritures IMBRIQUÉES (relation: { create: … }) : l'extension
 * ne les voit pas, l'appelant y met organizationId lui-même.
 */
export { ORG_SCOPED_MODELS, ContexteOrganisationManquant } from "./modeles";
type ModeleScope = (typeof ORG_SCOPED_MODELS)[number];

// Organisation imposée par un point d'entrée SANS session (étape 7, lot 5) : page publique signée,
// webhook, intake. La ligne trouvée (ou le canal) donne l'organisation ; tout ce qui s'exécute dans
// avecOrganisation(orgId, fn) — y compris les prismaOrg() des fonctions appelées — la voit.
const orgImposee = new AsyncLocalStorage<string>();

/**
 * Organisation active, par ordre : (1) celle imposée par avecOrganisation (entrée sans session, lot 5) ;
 * (2) celle de la session (T7.9, R5 : JWT, Membership actif vérifié — sinon AccesOrganisationRefuse) ;
 * (3) SANS session CRM et HORS de tout avecOrganisation (jobs, webhooks, worker, MCP, scripts, tests qui l'ont
 * oublié) : REPLI IMPLICITE (audit 2e organisation, M3), réglé par ORG_REPLI_OPERATRICE (lib/organisation/repli.ts) :
 * « strict » → ContexteOrganisationManquant ; « journal » (défaut hors tests) → l'opératrice comme avant + un
 * avertissement « [organisation] repli implicite sur l'opératrice » avec la pile de l'appelant. Un point d'entrée
 * propre à Exemple le dit EXPLICITEMENT : tacheOperatrice(…) ou avecOrganisation(await orgDu…(), …) (canaux.ts).
 * Jeton d'avant T7.9 (sans orgId) : opératrice (c'est une session). Import dynamique : contexte.ts reste sans
 * dépendance à Next/Auth.js pour les modules qui l'importent.
 */
export async function getOrgId(): Promise<string> {
  const imposee = orgImposee.getStore();
  if (imposee) return imposee;
  const { organisationDeLaSession } = await import("./session");
  const deLaSession = await organisationDeLaSession();
  if (deLaSession) return deLaSession;
  const { modeRepli, pileCourte, journaliserRepli } = await import("./repli");
  const erreur = new ContexteOrganisationManquant("*", "getOrgId (aucune session, aucune organisation imposée)");
  if (modeRepli() === "strict") throw erreur;
  journaliserRepli(pileCourte(erreur.stack));
  return ORG_OPERATEUR_ID;
}

/**
 * Organisation CONNUE (imposée ou de la session), sinon null — sans repli ni avertissement. Pour ce qui doit rester
 * NEUTRE quand l'organisation est inconnue (page « Introuvable »). Une session refusée compte comme inconnue.
 */
export async function organisationConnue(): Promise<string | null> {
  const imposee = orgImposee.getStore();
  if (imposee) return imposee;
  try {
    const { organisationDeLaSession } = await import("./session");
    return await organisationDeLaSession();
  } catch {
    return null;
  }
}

/** Exécute fn dans l'organisation donnée (getOrgId() la renvoie pendant fn et ses appels asynchrones). */
export function avecOrganisation<T>(orgId: string, fn: () => Promise<T>): Promise<T> {
  if (!orgId) throw new ContexteOrganisationManquant("*", "avecOrganisation");
  return orgImposee.run(orgId, fn);
}

const AVEC_WHERE = new Set(["findFirst", "findFirstOrThrow", "findMany", "count", "aggregate", "groupBy", "updateMany", "deleteMany", "findUnique", "findUniqueOrThrow", "update", "delete", "upsert"]);
const AVEC_DATA = new Set(["create", "createMany", "createManyAndReturn"]);

/** Fonction pure (testable) : ajoute organizationId aux arguments d'une opération. */
export function injecterOrganisation(operation: string, args: Record<string, unknown> | undefined, orgId: string | null | undefined, modele = "?"): Record<string, unknown> {
  if (!orgId) throw new ContexteOrganisationManquant(modele, operation);
  const a: Record<string, unknown> = { ...(args ?? {}) };
  if (AVEC_WHERE.has(operation)) a.where = { ...((a.where as object) ?? {}), organizationId: orgId };
  if (operation === "upsert") a.create = { ...((a.create as object) ?? {}), organizationId: orgId };
  if (AVEC_DATA.has(operation)) {
    a.data = Array.isArray(a.data) ? a.data.map((d) => ({ ...d, organizationId: orgId })) : { ...((a.data as object) ?? {}), organizationId: orgId };
  }
  return a;
}

// Opérations dont les arguments reçoivent l'organisation ; les autres passent telles quelles (et la
// garde de lib/prisma les refuse sur un modèle scopé).
const OPS_INJECTEES = new Set([...AVEC_WHERE, ...AVEC_DATA]);
const MODELE_DU_DELEGUE = new Map(ORG_SCOPED_MODELS.map((m) => [m.charAt(0).toLowerCase() + m.slice(1), m as string]));

/**
 * Enveloppe (Proxy) d'un client ou d'une transaction : les délégués des modèles scopés reçoivent
 * organizationId AVANT l'appel au client. Pas de $extends : avec Prisma 5, le middleware de garde
 * ($use) et les extensions déclarées avant voient les arguments AVANT les hooks d'une extension ; une
 * injection par $extends serait donc refusée par la garde. Ici la garde voit les arguments injectés.
 * $transaction(async (tx) => …) : tx est enveloppé aussi ; $transaction([…]) : les requêtes du
 * tableau viennent déjà du client enveloppé.
 */
// Organisation de chaque client enveloppé (lot 3 : postEntryTx / nextSequence la retrouvent depuis le tx reçu).
const orgDesEnveloppes = new WeakMap<object, string>();

function envelopper<T extends object>(db: T, orgId: string): T {
  const delegues = new Map<string, unknown>();
  const p = new Proxy(db, {
    get(cible, prop) {
      const v = Reflect.get(cible, prop, cible) as unknown;
      if (typeof prop !== "string") return v;
      if (prop === "$transaction" && typeof v === "function") {
        // Client de l'application (lib/prisma.ts) : transaction qui pose app.org_id de CETTE organisation (RLS).
        const pourOrg = Reflect.get(cible, TRANSACTION_ORG, cible) as ((org: string, arg: unknown, ...r: unknown[]) => unknown) | undefined;
        return (arg: unknown, ...reste: unknown[]) => {
          const a = typeof arg === "function" ? (tx: object) => (arg as (t: object) => unknown)(envelopper(tx, orgId)) : arg;
          return typeof pourOrg === "function" ? pourOrg(orgId, a, ...reste) : v.call(cible, a, ...reste);
        };
      }
      const modele = MODELE_DU_DELEGUE.get(prop);
      if (modele && v && typeof v === "object") {
        let d = delegues.get(prop);
        if (!d) {
          d = new Proxy(v, {
            get(del, op) {
              const f = Reflect.get(del, op, del) as unknown;
              if (typeof f !== "function") return f;
              if (typeof op === "string" && OPS_INJECTEES.has(op))
                return (args?: Record<string, unknown>) => f.call(del, injecterOrganisation(op, args, orgId, modele));
              return f.bind(del);
            },
          });
          delegues.set(prop, d);
        }
        return d;
      }
      return typeof v === "function" ? v.bind(cible) : v;
    },
  });
  orgDesEnveloppes.set(p, orgId);
  return p;
}

/** Organisation d'un client ou d'une transaction enveloppé par prismaPourOrg (sinon undefined). */
export function organisationDuClient(db: object): string | undefined {
  return orgDesEnveloppes.get(db);
}
export type ClientOrganisation = PrismaClient;

// Un client par (client, organisation), réutilisé.
const clients = new WeakMap<PrismaClient, Map<string, ClientOrganisation>>();

export function prismaPourOrg(db: PrismaClient, orgId: string): ClientOrganisation {
  if (!orgId) throw new ContexteOrganisationManquant("*", "prismaPourOrg");
  let parOrg = clients.get(db);
  if (!parOrg) clients.set(db, (parOrg = new Map()));
  let c = parOrg.get(orgId);
  if (!c) parOrg.set(orgId, (c = envelopper(db, orgId)));
  return c;
}
