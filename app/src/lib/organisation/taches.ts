import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "./contexte";
import { isEnabled, type CleModule } from "./modules";
import { ORG_OPERATEUR_ID } from "./parametres";

/**
 * Tâches périodiques du worker (/api/worker/jobs, /poll et routes cron), étape 7 R8 / T7.10.
 *
 * Chaque tâche déclare sa PORTÉE :
 *  - { operatrice: true } : module propre à Exemple (module 13 R1 — moteur de leads Twilio, relève Gmail
 *    info@, ChatbotX, Postiz, scraping RBQ/permis, Meta/Google Ads, visualiseur du site, avis à l'admin) :
 *    ne tourne QUE pour l'organisation opératrice, jamais pour une autre ;
 *  - { module?: CleModule } : module du CRM, pour chaque organisation ACTIVE (au moins un Membership
 *    actif) qui a ce module (FeatureFlag ; sans module = toutes les organisations actives).
 * Chaque passage s'exécute dans avecOrganisation(orgId) : getOrgId()/prismaOrg() y renvoient l'organisation.
 * Aujourd'hui seule Exemple existe → un seul passage, dans org_principale, exactement comme avant.
 */
export type PorteeTache = { operatrice: true } | { operatrice?: false; module?: CleModule };

/** Organisations actives : l'opératrice d'abord (ordre stable), puis les autres par date de création. */
export async function organisationsActives(): Promise<string[]> {
  const orgs = await prisma.organization.findMany({
    // Module 13 R15/R17 : une entreprise suspendue ou fermée n'a plus de tâches périodiques (l'opératrice ne l'est jamais).
    where: { OR: [{ id: ORG_OPERATEUR_ID }, { statut: { notIn: ["SUSPENDUE", "FERMEE"] }, memberships: { some: { actif: true, user: { active: true } } } }] },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  const ids = orgs.map((o) => o.id);
  return ids.includes(ORG_OPERATEUR_ID) ? [ORG_OPERATEUR_ID, ...ids.filter((i) => i !== ORG_OPERATEUR_ID)] : ids;
}

/** Organisations visées par une tâche de cette portée. */
export async function organisationsPour(portee: PorteeTache): Promise<string[]> {
  if (portee.operatrice) return [ORG_OPERATEUR_ID];
  const actives = await organisationsActives();
  const cle = portee.module;
  if (!cle) return actives;
  const avec: string[] = [];
  for (const o of actives) if (await isEnabled(o, cle)) avec.push(o);
  return avec;
}

/**
 * Exécute fn une fois par organisation visée (en série, chacune dans son contexte). Une erreur dans une
 * organisation n'empêche pas les suivantes ; la PREMIÈRE erreur est relancée à la fin (l'appelant garde
 * son traitement d'erreur d'avant : avec une seule organisation, comportement identique).
 */
export async function pourChaqueOrganisation<T>(portee: PorteeTache, fn: (orgId: string) => Promise<T>): Promise<T[]> {
  const resultats: T[] = [];
  let premiere: { e: unknown } | null = null;
  for (const orgId of await organisationsPour(portee)) {
    try {
      resultats.push(await avecOrganisation(orgId, () => fn(orgId)));
    } catch (e) {
      premiere ??= { e };
    }
  }
  if (premiere) throw premiere.e;
  return resultats;
}

/** Module propre à Exemple (R1) : fn dans l'organisation opératrice, et nulle part ailleurs. */
export function tacheOperatrice<T>(fn: () => Promise<T>): Promise<T> {
  return avecOrganisation(ORG_OPERATEUR_ID, fn);
}

/** Somme d'un compteur sur toutes les organisations visées. */
export async function sommeParOrganisation(portee: PorteeTache, fn: (orgId: string) => Promise<number>): Promise<number> {
  return (await pourChaqueOrganisation(portee, fn)).reduce((a, b) => a + b, 0);
}
