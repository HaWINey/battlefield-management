import { revalidateTag, unstable_cache } from "next/cache";
import { avecOrganisation, ContexteOrganisationManquant } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";

/**
 * Cache serveur PAR ORGANISATION (vitesse, 2026-11-20) — pour des données LENTES et PEU CHANGEANTES seulement (appels
 * à Meta / Google / Postiz, état d'une intégration). Jamais pour les leads, messages, tâches : ceux-là restent lus en
 * direct à chaque affichage.
 *
 * Règles d'isolation (aucune fuite entre entreprises) :
 *   - la clé contient TOUJOURS l'organisation (`org`, <orgId>, <sujet>, <arguments>) : deux organisations ne partagent
 *     jamais une entrée, même avec les mêmes arguments ;
 *   - la fonction cachée s'exécute dans avecOrganisation(orgId) : getOrgId() / prismaOrg() y renvoient CETTE organisation
 *     (jamais celle de la session qui a rempli le cache en premier, ni les en-têtes de la requête) ;
 *   - le contenu ne doit PAS dépendre de l'utilisateur ni de son rôle (sinon : mettre le rôle dans les arguments) ;
 *   - valeurs JSON seulement (Date → chaîne ISO) : unstable_cache sérialise.
 *
 * Invalidation : étiquettes `org:<orgId>:<sujet>` et `org:<orgId>:*` → invaliderCacheOrganisation(orgId, sujet) dans
 * l'action qui modifie (revalidateTag vide aussi le cache du routeur du navigateur). Durée = filet, pas la règle.
 *
 * Hors d'une requête Next (job, script, test sans moteur) : appel direct, sans cache.
 */

export const tagOrganisation = (orgId: string, sujet: string) => `org:${orgId}:${sujet}`;
export const cleOrganisation = (orgId: string, sujet: string, args: unknown[]) => ["org", orgId, sujet, JSON.stringify(args)];

/** Moteur de cache (unstable_cache en production ; remplaçable dans les tests). */
export type MoteurCache = <T>(fn: () => Promise<T>, cle: string[], options: { tags: string[]; revalidate: number }) => () => Promise<T>;
const moteurNext: MoteurCache = (fn, cle, options) => unstable_cache(fn, cle, options);
let moteur: MoteurCache = moteurNext;
let invalideur: (tag: string) => void = (tag) => revalidateTag(tag);

/** Tests seulement : remplace le moteur et l'invalideur (null = ceux de Next). */
export function moteurCachePourTests(m: { moteur: MoteurCache; invalider: (tag: string) => void } | null): void {
  moteur = m?.moteur ?? moteurNext;
  invalideur = m?.invalider ?? ((tag) => revalidateTag(tag));
}

const horsRequeteNext = (e: unknown) => e instanceof Error && /incrementalCache missing|static generation store missing/.test(e.message);

/** Résultat à NE PAS garder (ex. panne d'un service externe) : rendu tel quel, réessayé au prochain affichage. */
class NonMisEnCache<T> extends Error {
  constructor(public readonly valeur: T) {
    super("non mis en cache");
  }
}

export function enCacheParOrganisation<A extends unknown[], R>(
  sujet: string,
  fn: (orgId: string, ...args: A) => Promise<R>,
  options: { revalidate: number; neRienGarderSi?: (r: R) => boolean },
): (orgId: string, ...args: A) => Promise<R> {
  return async (orgId: string, ...args: A): Promise<R> => {
    if (!orgId) throw new ContexteOrganisationManquant("*", `cache:${sujet}`);
    const executer = () => avecOrganisation(orgId, () => fn(orgId, ...args));
    const cachee = moteur(
      async () => {
        const r = await executer();
        if (options.neRienGarderSi?.(r)) throw new NonMisEnCache(r);
        return r;
      },
      cleOrganisation(orgId, sujet, args),
      { tags: [tagOrganisation(orgId, sujet), tagOrganisation(orgId, "*")], revalidate: options.revalidate },
    );
    try {
      return await cachee();
    } catch (e) {
      if (e instanceof NonMisEnCache) return e.valeur as R;
      if (horsRequeteNext(e)) return executer();
      throw e;
    }
  };
}

/** Invalide le sujet pour l'organisation (« * » = tout son cache). Hors requête Next : rien à faire (aucun cache). */
export function invaliderCacheOrganisation(orgId: string, sujet: string): void {
  try {
    invalideur(tagOrganisation(orgId, sujet));
  } catch (e) {
    if (!horsRequeteNext(e)) journal.warn(`[cache] invalidation ${sujet} (${orgId}) impossible`, e);
  }
}
