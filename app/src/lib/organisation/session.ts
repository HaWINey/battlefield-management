import { headers } from "next/headers";
import { horsOrganisation, prisma } from "@/lib/prisma";
import { ORG_OPERATEUR_ID } from "./parametres";
import { AccesOrganisationRefuse, organisationDuJeton } from "./active";

/**
 * Organisation active de la SESSION (étape 7 T7.9, R5), lue par getOrgId() (contexte.ts, import dynamique).
 *
 * - Hors requête Next (jobs lancés par un script, tests, crm-script.sh) : null → l'appelant prend
 *   l'organisation opératrice (comportement d'avant T7.9 ; T7.10 donnera aux jobs l'organisation du job).
 * - Requête sans session CRM (webhooks, worker, MCP par jeton, pages publiques, compte du portail) : null
 *   → organisation opératrice (idem ; les pages publiques prennent l'organisation de la LIGNE, lot 4).
 * - Requête avec session : orgId du jeton (posé à la connexion / au changement), sinon (jeton d'avant T7.9)
 *   l'organisation opératrice ; l'utilisateur doit y avoir un Membership ACTIF, sinon AccesOrganisationRefuse.
 *
 * Rapide : un seul décodage du jeton par requête (mémo par objet headers() de la requête) et une seule vérification
 * du Membership par requête et par (utilisateur, organisation) — pas de requête par appel de getOrgId().
 */

/**
 * Appartenance relue EN BASE à chaque requête (audit « 2e organisation », ISO-MEMBRE-26..28 ; décision du propriétaire
 * 2026-12-19 : retrait, changement de rôle et désactivation ont un effet IMMÉDIAT). L'ancien cache de 30 s par processus
 * ne pouvait pas être vidé depuis un autre processus (console, script, autre instance) : il est remplacé par un mémo
 * PAR REQUÊTE (une seule lecture indexée par requête et par organisation). Hors requête : lecture directe.
 */
const parRequeteAppartenance = new WeakMap<object, Map<string, Promise<{ actif: boolean; role: string | null }>>>();

/** Oublie les appartenances mémorisées dans la requête en cours (après un changement fait pendant cette requête). */
export function viderCacheAppartenance(userId?: string): void {
  const req = requeteEnCours();
  const memo = req ? parRequeteAppartenance.get(req) : undefined;
  if (!memo) return;
  if (!userId) return memo.clear();
  for (const k of [...memo.keys()]) if (k.startsWith(`${userId}:`)) memo.delete(k);
}

/** Membership actif de l'utilisateur dans l'organisation (relu à chaque requête). */
export async function membreActif(userId: string, organizationId: string): Promise<boolean> {
  return (await appartenance(userId, organizationId)).actif;
}

/**
 * Rôle ACTUEL du membre dans l'organisation (relu à chaque requête), ou null s'il n'est plus membre actif. Un changement
 * de rôle fait depuis la console (ou par un administrateur) s'applique donc dès la requête suivante.
 */
export async function roleMembre(userId: string, organizationId: string): Promise<string | null> {
  const a = await appartenance(userId, organizationId);
  return a.actif ? a.role : null;
}

async function lireAppartenance(userId: string, organizationId: string): Promise<{ actif: boolean; role: string | null }> {
  // horsOrganisation : Membership + User sont des tables de plateforme. Sans ça, la relation `user` ferait poser
  // l'organisation active (getOrgId → organisationDeLaSession → membreActif → CE MÊME mémo encore en attente) :
  // la requête s'attendait elle-même pour toujours (currentUser → roleMembre, ISO-MEMBRE-27).
  // ATTENTION : une requête Prisma est PARESSEUSE (elle ne part qu'au `await`). Il faut donc l'attendre À L'INTÉRIEUR de
  // horsOrganisation (fonction async + await) : rendue telle quelle, elle partirait après la sortie du contexte, poserait
  // l'organisation, et la requête s'attendrait elle-même (reproduit sur la base jetable le 2026-12-19, ISO-MEMBRE-27).
  const m = await horsOrganisation(async () =>
    await prisma.membership.findUnique({
      where: { userId_organizationId: { userId, organizationId } },
      select: { actif: true, role: true, user: { select: { active: true } } },
    }),
  );
  return { actif: !!m?.actif && !!m.user.active, role: m?.role ?? null };
}

function appartenance(userId: string, organizationId: string): Promise<{ actif: boolean; role: string | null }> {
  const req = requeteEnCours();
  if (!req) return lireAppartenance(userId, organizationId);
  let memo = parRequeteAppartenance.get(req);
  if (!memo) parRequeteAppartenance.set(req, (memo = new Map()));
  const cle = `${userId}:${organizationId}`;
  let p = memo.get(cle);
  if (!p) {
    p = lireAppartenance(userId, organizationId);
    memo.set(cle, p);
    p.catch(() => memo!.delete(cle));
  }
  return p;
}

/** Objet headers() de la requête en cours, ou null hors requête (script, test, job hors Next). */
function requeteEnCours(): object | null {
  try {
    return headers();
  } catch {
    return null;
  }
}

const parRequete = new WeakMap<object, Promise<string | null>>();

async function resoudre(): Promise<string | null> {
  const { auth } = await import("@/auth");
  const s = await auth();
  const userId = s?.user?.id;
  if (!userId) return null;
  const orgId = organisationDuJeton((s.user as { orgId?: unknown }).orgId, ORG_OPERATEUR_ID);
  if (!(await membreActif(userId, orgId))) throw new AccesOrganisationRefuse(orgId);
  // Module 13 R15/R17 : entreprise suspendue ou fermée → la session est coupée au prochain appel.
  const { exigerOrganisationDisponible } = await import("./statut");
  await exigerOrganisationDisponible(orgId);
  return orgId;
}

/** Organisation de la session courante ; null = pas de session CRM (voir l'en-tête du module). */
export function organisationDeLaSession(): Promise<string | null> {
  const req = requeteEnCours();
  if (!req) return Promise.resolve(null);
  let p = parRequete.get(req);
  if (!p) {
    p = horsOrganisation(resoudre); // tables de plateforme : pas de pose d'organisation (sinon interblocage, lib/prisma.ts)
    parRequete.set(req, p);
  }
  return p;
}
