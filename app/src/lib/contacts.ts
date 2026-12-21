import { prismaOrg } from "@/lib/organisation/db";
import type { ContactLien } from "@prisma/client";
import { toE164 } from "@/lib/scrapers/normalize";

export interface ContactInput {
  nom: string;
  lien: ContactLien;
  email?: string | null;
  telephone?: string | null;
}

export interface ContactView {
  id: string;
  nom: string;
  lien: ContactLien;
  email: string | null;
  telephone: string | null;
  isPrimary: boolean;
}

/** Nom donné à un contact saisi sans nom mais avec un courriel ou un téléphone (L2A-09 : il n'est plus jeté). */
export const NOM_CONTACT_SANS_NOM = "Contact";

/**
 * Numéro des textos d'un lead (L2A-01) : téléphone du premier contact (dans l'ordre de la liste) qui a un numéro
 * nord-américain valide, en E.164 (+1XXXXXXXXXX). null si aucun.
 */
export function telephoneDuLead(contacts: { telephone?: string | null }[]): string | null {
  for (const c of contacts) {
    const e164 = toE164(c.telephone);
    if (e164) return e164;
  }
  return null;
}

/**
 * chatGuid à garder quand le numéro des textos change : une conversation texto (« SMS;-;+1… ») suit le nouveau
 * numéro ; un autre identifiant (Messenger…) n'est jamais écrasé ; aucun = reste aucun (l'envoi part du numéro).
 */
export function chatGuidPourNumero(chatGuid: string | null, numero: string): string | null {
  if (!chatGuid) return null;
  return /^(SMS|iMessage);-;/.test(chatGuid) ? `SMS;-;${numero}` : chatGuid;
}

/** Lit le champ caché `contactsJson` d'un formulaire et le valide. */
export function parseContacts(formData: FormData): ContactInput[] {
  const raw = formData.get("contactsJson");
  if (!raw || typeof raw !== "string") return [];
  let arr: unknown;
  try {
    arr = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(arr)) return [];
  return arr
    .map((c) => {
      const o = c as Record<string, unknown>;
      const lien = String(o.lien ?? "PRINCIPAL");
      const email = o.email ? String(o.email).trim() || null : null;
      const telephone = o.telephone ? String(o.telephone).trim() || null : null;
      const nom = String(o.nom ?? "").trim();
      return {
        // Courriel ou téléphone sans nom : gardé sous « Contact » (L2A-09) au lieu d'être perdu.
        nom: nom || (email || telephone ? NOM_CONTACT_SANS_NOM : ""),
        lien: (["PRINCIPAL", "CONJOINT", "AUTRE"].includes(lien) ? lien : "PRINCIPAL") as ContactLien,
        email,
        telephone,
      };
    })
    .filter((c) => c.nom.length > 0);
}

/** Remplace l'ensemble des contacts d'un lead ou d'un client, dans UNE transaction (L2A-09 : jamais une liste vidée). */
export async function syncContacts(
  target: { leadId?: string; clientId?: string },
  contacts: ContactInput[],
): Promise<void> {
  const where = target.leadId ? { leadId: target.leadId } : { clientId: target.clientId };
  const { db, orgId } = await prismaOrg();
  await db.$transaction(async (tx) => {
    await tx.contact.deleteMany({ where });
    if (contacts.length === 0) return;
    await tx.contact.createMany({
      data: contacts.map((c, i) => ({
        organizationId: orgId,
        ...target,
        nom: c.nom,
        lien: c.lien,
        email: c.email,
        telephone: c.telephone,
        isPrimary: i === 0,
        ordre: i,
      })),
    });
  });
}
