import type { StatutOrganisation } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ORG_OPERATEUR_ID } from "./parametres";

/**
 * Statut d'une entreprise vu par l'application (module 13 R15/R17). SUSPENDUE ou FERMEE (30 jours avant la suppression)
 * = entreprise BLOQUÉE : connexion refusée, sessions coupées au prochain appel, jobs laissés en attente, pages publiques
 * « temporairement indisponible », connecteur MCP refusé. Données intactes.
 *
 * L'organisation opératrice (Exemple) n'est JAMAIS bloquée : aucune requête pour elle (rien ne change pour Exemple).
 * Lecture en cache 30 s par organisation (une seule instance de l'app) ; vidé à chaque changement de statut.
 */

export const STATUTS_BLOQUES: readonly StatutOrganisation[] = ["SUSPENDUE", "FERMEE"];
export const estStatutBloque = (s: StatutOrganisation | null | undefined): boolean => !!s && STATUTS_BLOQUES.includes(s);

export const MESSAGE_SUSPENDUE = "L'accès à votre entreprise est temporairement suspendu. Communiquez avec le soutien de Battlefield.";
export const MESSAGE_FERMEE = "Le compte de votre entreprise est fermé. Communiquez avec le soutien de Battlefield pour récupérer vos données.";
export const MESSAGE_INDISPONIBLE = "Cette page est temporairement indisponible.";

/** Entreprise bloquée (suspendue ou fermée) : levée par les entrées qui ne savent pas répondre autrement. */
export class OrganisationIndisponible extends Error {
  constructor(public readonly organizationId: string, public readonly statut: StatutOrganisation) {
    super(MESSAGE_INDISPONIBLE);
    this.name = "OrganisationIndisponible";
  }
}

const TTL_MS = 30_000;
const cache = new Map<string, { a: number; statut: StatutOrganisation | null }>();

export function viderCacheStatut(orgId?: string): void {
  if (orgId) cache.delete(orgId);
  else cache.clear();
}

/** Statut de l'organisation (null = inconnue). L'opératrice : ACTIVE sans requête. */
export async function statutOrganisation(orgId: string): Promise<StatutOrganisation | null> {
  if (orgId === ORG_OPERATEUR_ID) return "ACTIVE";
  const c = cache.get(orgId);
  if (c && Date.now() - c.a < TTL_MS) return c.statut;
  const o = await prisma.organization.findUnique({ where: { id: orgId }, select: { statut: true } });
  const statut = o?.statut ?? null;
  cache.set(orgId, { a: Date.now(), statut });
  return statut;
}

/** true si l'entreprise n'est NI suspendue NI fermée (organisation inconnue : true, l'appelant répond « introuvable »). */
export async function organisationDisponible(orgId: string | null | undefined): Promise<boolean> {
  if (!orgId || orgId === ORG_OPERATEUR_ID) return true;
  return !estStatutBloque(await statutOrganisation(orgId));
}

/** Lève OrganisationIndisponible si l'entreprise est bloquée. */
export async function exigerOrganisationDisponible(orgId: string | null | undefined): Promise<void> {
  if (!orgId || orgId === ORG_OPERATEUR_ID) return;
  const s = await statutOrganisation(orgId);
  if (estStatutBloque(s)) throw new OrganisationIndisponible(orgId, s!);
}

/** Réponse d'une route publique ou d'API pour une entreprise bloquée (503, rien d'autre n'est révélé). */
export function reponseIndisponible(json = false): Response {
  return json
    ? new Response(JSON.stringify({ error: MESSAGE_INDISPONIBLE }), { status: 503, headers: { "content-type": "application/json; charset=utf-8", "retry-after": "86400" } })
    : new Response(MESSAGE_INDISPONIBLE, { status: 503, headers: { "content-type": "text/plain; charset=utf-8", "retry-after": "86400" } });
}

/** Résultat d'une action publique pour une entreprise bloquée. */
export const resultatIndisponible = () => ({ ok: false as const, error: MESSAGE_INDISPONIBLE });
