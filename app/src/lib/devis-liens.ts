/**
 * Liens d'un devis vers un lead et un client (Quote.leadId / Quote.clientId).
 * Module neutre : importé par les actions serveur, le formulaire manuel et les
 * fiches lead / client.
 *
 * Règle (2026-10-16) : le formulaire manuel ne montre qu'UN destinataire (client
 * OU lead). Le lien qu'il ne montre pas n'est JAMAIS effacé : il est conservé tel
 * quel. Avant cette règle, « Modifier » remettait leadId à vide sans prévenir
 * (SOU-2026-0042 et 0043 ont perdu leur lead ainsi).
 */

export interface LiensDevis {
  clientId: string | null;
  leadId: string | null;
}

/** Liens après une modification par le formulaire manuel. */
export function liensApresModification(avant: LiensDevis, envoye: LiensDevis): LiensDevis {
  return {
    clientId: envoye.clientId || avant.clientId || null,
    leadId: envoye.leadId || avant.leadId || null,
  };
}

/**
 * Contradiction : le devis est lié à un lead rattaché à un AUTRE client que celui
 * du devis. Un lead sans client (pas encore converti) ne contredit rien.
 */
export function liensContradictoires(clientIdDevis: string | null, clientIdDuLead: string | null): boolean {
  return Boolean(clientIdDevis && clientIdDuLead && clientIdDevis !== clientIdDuLead);
}

/** Mention affichée sur une ligne de devis qui n'est pas directement rattachée à la fiche consultée. */
export const MENTION_VIA_FICHE_CLIENT = "via la fiche client";
export const mentionViaLead = (titreLead: string) => `via le lead « ${titreLead} »`;

/** Union de listes de devis, sans doublon, du plus récent au plus ancien. */
export function fusionnerDevis<T extends { id: string; createdAt: Date }>(...listes: T[][]): T[] {
  const parId = new Map<string, T>();
  for (const liste of listes) for (const q of liste) if (!parId.has(q.id)) parId.set(q.id, q);
  return [...parId.values()].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}
