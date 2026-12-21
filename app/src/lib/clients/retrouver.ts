/**
 * Client déjà servi qui revient (lot 5a) : retrouver sa fiche client par téléphone ou courriel EXACTS, dans
 * l'organisation en cours. Règles pures dans ./correspondance.ts.
 *
 * Où on cherche (correspondance exacte seulement) :
 *  - fiche client (téléphone, courriel) ;
 *  - contacts PRINCIPAL / CONJOINT de la fiche client (« AUTRE » = n'importe qui : jamais) ;
 *  - leads déjà reliés à une fiche client (téléphone du lead, contacts PRINCIPAL / CONJOINT du lead).
 * Deux fiches différentes trouvées = doute : rien n'est relié, une note le dit sur la fiche du lead.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { sqlOrg } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { choisirClient, clesDeRecherche, type CandidatClient, type ChoixClient } from "./correspondance";

/** Aucune valeur réelle ne vaut ces sentinelles (téléphone = chiffres seulement, courriel = avec « @ »). */
const AUCUN_TEL = "x";
const AUCUN_COURRIEL = "aucun";

/** Candidats (fiche client + comment elle a été trouvée) pour ces coordonnées ; `saufLeadId` = le lead lui-même. */
export async function candidatsClient(orgId: string, cles: { telephones: string[]; courriels: string[] }, saufLeadId: string | null = null): Promise<CandidatClient[]> {
  if (!cles.telephones.length && !cles.courriels.length) return [];
  const tels = cles.telephones.length ? cles.telephones : [AUCUN_TEL];
  const mails = cles.courriels.length ? cles.courriels : [AUCUN_COURRIEL];
  const sauf = saufLeadId ?? "";
  const lignes = await sqlOrg(orgId).$queryRaw<{ clientId: string; par: "telephone" | "courriel" }[]>`
    SELECT k.id AS "clientId", 'telephone' AS par FROM "Client" k
      WHERE k."organizationId" = ${orgId} AND right(regexp_replace(coalesce(k.phone, ''), '\\D', '', 'g'), 10) = ANY(${tels})
    UNION SELECT c."clientId", 'telephone' FROM "Contact" c
      WHERE c."organizationId" = ${orgId} AND c."clientId" IS NOT NULL AND c.lien IN ('PRINCIPAL', 'CONJOINT')
        AND right(regexp_replace(coalesce(c.telephone, ''), '\\D', '', 'g'), 10) = ANY(${tels})
    UNION SELECT l."clientId", 'telephone' FROM "Lead" l
      WHERE l."organizationId" = ${orgId} AND l."clientId" IS NOT NULL AND l.id <> ${sauf}
        AND right(regexp_replace(coalesce(l.phone, ''), '\\D', '', 'g'), 10) = ANY(${tels})
    UNION SELECT l."clientId", 'telephone' FROM "Contact" c JOIN "Lead" l ON l.id = c."leadId"
      WHERE c."organizationId" = ${orgId} AND l."clientId" IS NOT NULL AND l.id <> ${sauf} AND c.lien IN ('PRINCIPAL', 'CONJOINT')
        AND right(regexp_replace(coalesce(c.telephone, ''), '\\D', '', 'g'), 10) = ANY(${tels})
    UNION SELECT k.id, 'courriel' FROM "Client" k
      WHERE k."organizationId" = ${orgId} AND lower(trim(coalesce(k.email, ''))) = ANY(${mails})
    UNION SELECT c."clientId", 'courriel' FROM "Contact" c
      WHERE c."organizationId" = ${orgId} AND c."clientId" IS NOT NULL AND c.lien IN ('PRINCIPAL', 'CONJOINT')
        AND lower(trim(coalesce(c.email, ''))) = ANY(${mails})
    UNION SELECT l."clientId", 'courriel' FROM "Contact" c JOIN "Lead" l ON l.id = c."leadId"
      WHERE c."organizationId" = ${orgId} AND l."clientId" IS NOT NULL AND l.id <> ${sauf} AND c.lien IN ('PRINCIPAL', 'CONJOINT')
        AND lower(trim(coalesce(c.email, ''))) = ANY(${mails})
    LIMIT 50`;
  return lignes.filter((l) => l.clientId);
}

type LeadCoordonnees = { id: string; phone?: string | null; contacts?: { telephone?: string | null; email?: string | null; lien?: string | null }[] };

/** Clés de recherche d'un lead : son téléphone et ceux / courriels de ses contacts PRINCIPAL / CONJOINT. */
function clesDuLead(lead: LeadCoordonnees) {
  const contacts = (lead.contacts ?? []).filter((c) => !c.lien || c.lien === "PRINCIPAL" || c.lien === "CONJOINT");
  return clesDeRecherche([{ telephone: lead.phone }, ...contacts.map((c) => ({ telephone: c.telephone, email: c.email }))]);
}

/** Fiche client existante pour ce lead (conversion, signature) : unique, doute ou aucune. */
export async function clientExistantPourLead(orgId: string, lead: LeadCoordonnees): Promise<ChoixClient> {
  return choisirClient(await candidatsClient(orgId, clesDuLead(lead), lead.id));
}

/** Texte de la note quand plusieurs fiches client correspondent (rien n'est relié). */
export function noteDoute(nb: number, quand: "demande" | "conversion"): string {
  return quand === "demande"
    ? `⚠️ Ce téléphone ou ce courriel correspond à ${nb} fiches client différentes : la demande n'est reliée à aucune. À relier à la main (Modifier le lead → Client) si c'est la même personne.`
    : `⚠️ Ce téléphone ou ce courriel correspond à ${nb} fiches client différentes : une nouvelle fiche client a été créée. À fusionner à la main si c'est la même personne.`;
}

/**
 * Nouvelle demande (site, Lead Ads, agent IA, courriel, SoumissionRénovation, scanner…) : si son téléphone ou son courriel
 * est celui d'UNE fiche client, le lead y est relié (la conversion ou la signature ne créera pas de 2e client). Plusieurs
 * fiches = note sur le lead, rien de relié. Au mieux : ne lève jamais (la création du lead ne doit pas échouer pour ça).
 */
export async function rattacherClientExistant(leadId: string): Promise<ChoixClient | null> {
  try {
    const { db, orgId } = await prismaOrg();
    const lead = await db.lead.findUnique({
      where: { id: leadId },
      select: { id: true, clientId: true, phone: true, contacts: { select: { telephone: true, email: true, lien: true } } },
    });
    if (!lead || lead.clientId) return null;
    const choix = await clientExistantPourLead(orgId, lead);
    if (choix.type === "unique") {
      const client = await db.client.findUnique({ where: { id: choix.clientId }, select: { name: true } });
      await db.lead.update({ where: { id: leadId }, data: { clientId: choix.clientId } });
      await db.activity.create({
        data: {
          organizationId: orgId, type: "NOTE", leadId,
          contenu: `Client déjà connu (même ${choix.par === "telephone" ? "téléphone" : "courriel"}) : demande reliée à la fiche client « ${client?.name ?? "?"} ».`,
        },
      });
    } else if (choix.type === "doute") {
      await db.activity.create({ data: { organizationId: orgId, type: "NOTE", leadId, contenu: noteDoute(choix.clientIds.length, "demande") } });
    }
    return choix;
  } catch (e) {
    journal.warn("[clients] rattachement au client existant impossible :", (e as Error).message);
    return null;
  }
}
