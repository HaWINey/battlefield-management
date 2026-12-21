import { journal } from "@/lib/journal";
/**
 * Création d'un lead entrant + premier contact automatique (Jean).
 * Logique partagée par le formulaire du site (/api/leads/intake) et le
 * webhook Meta Lead Ads (/api/webhooks/meta-leads).
 */

import type { LeadSource, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { startChat, toE164 } from "@/lib/sms";
import { envoyerPremierCourriel } from "@/lib/lead-first-email";
import { getIdentite } from "@/lib/organisation/parametres";
import { planifierSuivisLead } from "@/lib/actions/lead-followup";
import { champsDepuisFormulaire, lireDemandeSite, premierMessage } from "./premier-message";
import { nettoyerTexte, nomPourMessage } from "@/lib/securite/texte-sur";
import { sendMetaConversion, type MetaWebContext } from "@/lib/marketing/meta-conversions";
import { capiCrmActif } from "@/lib/marketing/capi-crm";
import { structurerLead } from "@/lib/leads/structurer";
import { planifierTextoApresSilence } from "@/lib/leads/texto-differe";
import { heureQuebec, textoPermisMaintenant } from "@/lib/heures-silence";
import { lireObjectifIa } from "@/lib/ia-leads/objectif-reglage";
import { rattacherClientExistant } from "@/lib/clients/retrouver";
import { attributionDepuis, enregistrerTouche } from "@/lib/marketing/touches";

export interface LeadIntakeInput {
  prenom?: string | null;
  nom?: string | null;
  telephone?: string | null;
  courriel?: string | null;
  type_projet?: string | null;
  code_postal?: string | null;
  message?: string | null;
  consent?: boolean;
  /** WEB (site) ou PUBLICITE (Meta Lead Ads). */
  source: LeadSource;
  /** Provenance du consentement, ex. "site_web" ou "meta_lead_ads". */
  consentSource: string;
  /** Champs supplémentaires à conserver dans qualificationData. */
  extra?: Record<string, unknown>;
  /** Lead Ads : identifiants Meta rangés dans leurs colonnes (Lead.metaLeadId…, déclencheur de la CAPI pour le CRM). */
  colonnesMeta?: {
    metaLeadId: string;
    metaAdId?: string | null;
    metaAdName?: string | null;
    metaAdsetId?: string | null;
    metaCampaignId?: string | null;
    metaCampaignName?: string | null;
    metaFormId?: string | null;
    metaFormName?: string | null;
  } | null;
  /** Contexte navigateur (fbp/fbc/event_id) pour la Conversions API Meta. */
  metaWeb?: MetaWebContext | null;
  /**
   * Vrai : le lead est créé SANS texto ni courriel automatique et sans relances (visualiseur du site :
   * le visiteur reçoit déjà son rendu et ses liens de rendez-vous ; les relances dépendent de son consentement).
   */
  sansPremierContact?: boolean;
}

export interface LeadIntakeResult {
  leadId: string;
  chatGuid?: string | null;
  contacted: boolean;
  emailed: boolean;
  warning?: string;
}

/** 1er message — Jean (équipe de l'entreprise). Voir premier-message.ts. */
export { premierMessage } from "./premier-message";

/** Services que le 1er texto sait nommer (valeurs du formulaire du site, en minuscules). */
const SERVICES_TEXTO = new Set(["cuisine", "salle de bain", "terrassement", "sous-sol", "salon / pièces de vie", "autre rénovation"]);
const DEBUTS_TEXTO = new Set(["le plus tôt possible", "d'ici 3 mois", "dans 3 à 6 mois", "dans plus de 6 mois"]);
const INTENTIONS_TEXTO = new Set(["CHAUDE", "TIÈDE", "TIEDE", "FROIDE"]);

/**
 * Ce que le 1er texto/courriel a le droit de reprendre du formulaire (texte venu de l'extérieur = donnée) :
 * services et début en listes fermées, ville réduite à des lettres (aucun lien, aucun chiffre), 40 car. au plus.
 * Hors formulaire du site, le contenu du message n'est jamais repris (premierMessage teste seulement sa présence).
 */
export function messagePourTexto(message?: string | null): string | null {
  if (!message || !message.trim()) return null;
  const d = lireDemandeSite(message);
  if (!d) return "message";
  const lignes: string[] = [];
  if (d.intention && INTENTIONS_TEXTO.has(d.intention)) lignes.push(`Intention : ${d.intention}`);
  lignes.push(`Services : ${d.services.filter((s) => SERVICES_TEXTO.has(s.toLowerCase())).join(" + ")}`);
  if (d.debut && DEBUTS_TEXTO.has(d.debut.toLowerCase())) lignes.push(`Début souhaité : ${d.debut}`);
  const ville = nomPourMessage(d.ville, 40);
  if (ville) lignes.push(`Ville : ${ville}`);
  return lignes.join("\n");
}

/** Type de projet repris dans le texto : lettres, espaces, « + », « / », trait d'union ; 80 car. au plus. */
export function typeProjetPourTexto(brut?: string | null): string | null {
  const t = nettoyerTexte(brut).replace(/[^\p{L}\p{M} '’+/-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 80).trim();
  return t || null;
}

export function telephoneValide(raw?: string | null): boolean {
  return Boolean(raw && raw.replace(/\D/g, "").length >= 10);
}

/**
 * Crée le lead (source de vérité), puis tente le premier contact sur UN canal :
 * courriel si adresse fournie (texto 2 h plus tard sans réponse), sinon texto (Twilio).
 * Le lead est créé même si l'envoi échoue.
 */
export async function creerLeadEntrant(input: LeadIntakeInput): Promise<LeadIntakeResult> {
  const prenom = (input.prenom ?? "").trim();
  const nom = (input.nom ?? "").trim();
  const courriel = (input.courriel ?? "").trim() || null;
  const telValide = telephoneValide(input.telephone);
  const phone = telValide ? toE164(input.telephone!) : null;
  const title = `${prenom} ${nom}`.trim() || (phone ? `Lead ${phone}` : courriel ? `Lead ${courriel}` : "Lead sans coordonnées");

  // Loi 25 : on ne partage un lead avec Meta (Conversions API) que s'il vient de
  // Meta Lead Ads (données déjà chez Meta) ou si le visiteur a accepté les témoins
  // sur le site (metaWeb n'est fourni qu'après consentement).
  const metaLeadId = typeof input.extra?.meta_leadgen_id === "string" ? input.extra.meta_leadgen_id : undefined;
  const partageMetaOk = Boolean(metaLeadId || input.metaWeb);

  // Formulaire 2 étapes du site : chaque réponse va dans son champ (ville, score,
  // budget, échéancier, propriétaire…) pour la fiche et pour Jean.
  const formulaire = champsDepuisFormulaire(input.message);

  const qualificationData: Prisma.InputJsonObject = {
    ...(formulaire?.qualificationData ?? {}),
    prenom,
    nom,
    courriel,
    type_projet: input.type_projet ?? null,
    code_postal: input.code_postal ?? null,
    message: input.message ?? null,
    ...(input.extra ?? {}),
    meta_partage_ok: partageMetaOk,
  } as Prisma.InputJsonObject;

  const lead = await (await prismaOrg()).db.lead.create({
    data: {
      organizationId: await getOrgId(),
      title,
      stage: "NOUVEAU",
      source: input.source,
      phone,
      postalCode: input.code_postal?.trim() || null,
      city: formulaire?.city ?? null,
      qualificationScore: formulaire?.qualificationScore ?? null,
      description: input.message?.trim() || null,
      engagementStatus: "NOUVEAU",
      consentSource: input.consentSource,
      consentAt: input.consent ? new Date() : null,
      qualificationData,
      ...(input.colonnesMeta ?? {}),
      ...(courriel || phone
        ? {
            contacts: {
              create: {
                organizationId: await getOrgId(),
                nom: title,
                telephone: input.telephone?.trim() || null,
                email: courriel,
                lien: "PRINCIPAL",
                isPrimary: true,
                ordre: 0,
              },
            },
          }
        : {}),
    },
  });

  // Touche d'arrivée (L2A-37) : provenance gardée pour l'attribution des pubs, au mieux.
  const attribution = attributionDepuis(input.extra);
  await enregistrerTouche({
    leadId: lead.id,
    source: input.source,
    canal: input.consentSource,
    metaAdId: input.colonnesMeta?.metaAdId ?? null,
    metaCampaignId: input.colonnesMeta?.metaCampaignId ?? null,
    gclid: attribution.gclid,
    utm: attribution.utm,
  });

  // Cloche du CRM : nouveau lead pour l'équipe de bureau (au mieux, jamais bloquant).
  await import("@/lib/notifications/cloche")
    .then(({ notifier }) => notifier({ type: "lead", titre: `Nouveau lead : ${title}`.slice(0, 160), corps: input.message?.trim().slice(0, 200) || null, href: `/leads/${lead.id}`, pour: "bureau" }))
    .catch(() => 0);

  // Client déjà servi qui revient (lot 5a) : relié à SA fiche client (même téléphone ou courriel), au mieux.
  await rattacherClientExistant(lead.id);

  // Demande structurée (budget, échéance, type de travaux…) pour la fiche : lecture du formulaire, jamais bloquante.
  await structurerLead(lead.id);

  // Conversions API Meta : événement Lead serveur (dédupliqué avec le Pixel via event_id).
  // Seulement avec consentement (voir partageMetaOk plus haut).
  // Lead Ads avec la CAPI pour le CRM active : l'événement « Lead » part par la file MetaCapiLog (déclencheur SQL),
  // pas ici (sinon Meta recevrait deux « Lead » pour le même lead_id).
  const parFileCrm = Boolean(metaLeadId && input.colonnesMeta && capiCrmActif());
  if (partageMetaOk && !parFileCrm) {
    void sendMetaConversion({
      event_name: "Lead",
      event_id: input.metaWeb?.event_id,
      email: courriel,
      phone,
      meta_lead_id: metaLeadId,
      web: input.metaWeb ?? undefined,
      custom_data: { content_name: input.type_projet ?? undefined, lead_source: input.source },
    });
  }

  if (input.sansPremierContact) return { leadId: lead.id, contacted: false, emailed: false };

  // Prénom, ville, services : nettoyés et bornés AVANT d'entrer dans un texto signé par l'entreprise.
  const leadAds = Boolean(metaLeadId);
  const vitrine = leadAds && /vitrine|3 cuisines/i.test(String(input.extra?.meta_ad_name ?? ""));
  const msg = premierMessage(await getIdentite(), nomPourMessage(prenom, 50), typeProjetPourTexto(input.type_projet), messagePourTexto(input.message), { leadAds, vitrine, appel: (await lireObjectifIa()) === "appel" });
  let emailed = false;
  const marquerContacte = async () =>
    (await prismaOrg()).db.lead.update({ where: { id: lead.id }, data: { engagementStatus: "CONTACTE_AUTO", lastContactedAt: new Date() } });

  // UN canal à la fois (L'admin, 2026-11-21) : courriel d'abord ; sans réponse après 2 h, le même message part par
  // texto (job SUIVI_LEAD « bascule ») ; puis J+4 courriel et J+7 texto (lib/actions/lead-followup.ts).
  if (courriel) emailed = await envoyerPremierCourriel(lead.id, courriel, msg);
  if (emailed) {
    await marquerContacte();
    await planifierSuivisLead(lead.id, { premier: "courriel", messageBascule: phone ? msg : undefined });
    return { leadId: lead.id, contacted: false, emailed, ...(phone ? {} : { warning: "Téléphone manquant ou invalide" }) };
  }

  if (!phone) {
    return { leadId: lead.id, contacted: false, emailed, warning: courriel ? "Courriel non envoyé et téléphone manquant ou invalide" : "Téléphone manquant ou invalide" };
  }

  // Pas de courriel (ou courriel en échec) : le texto part tout de suite — sauf entre 20 h et 8 h ou pendant les heures
  // de silence (QUIET_HOURS), heure de Québec (L2A-39) : il est planifié pour la fin du silence, jamais envoyé la nuit.
  if (!textoPermisMaintenant(new Date())) {
    const runAt = await planifierTextoApresSilence(lead.id, msg, { aiGenerated: false });
    await planifierSuivisLead(lead.id, { premier: "texto" });
    return { leadId: lead.id, contacted: false, emailed, warning: `Texto planifié pour ${heureQuebec(runAt)} h (heures de silence)` };
  }
  try {
    const { chatGuid, providerId } = await startChat(phone, msg, { categorie: "CLIENT_RELATION", automatique: true, leadId: lead.id, source: "premier texto au lead" });
    await prisma.$transaction([
      (await prismaOrg()).db.lead.update({
        where: { id: lead.id },
        data: { chatGuid: chatGuid ?? null, engagementStatus: "CONTACTE_AUTO", lastContactedAt: new Date() },
      }),
      (await prismaOrg()).db.leadMessage.create({
        data: { organizationId: await getOrgId(), leadId: lead.id, channel: "SMS", direction: "OUTBOUND", body: msg, aiGenerated: false, providerId: providerId ?? null },
      }),
    ]);
    // Relances J+4 / J+7, un canal chacune — annulées dès que le lead répond.
    await planifierSuivisLead(lead.id, { premier: "texto" });
    return { leadId: lead.id, chatGuid, contacted: true, emailed };
  } catch (e) {
    // Le lead est créé même si l'envoi échoue ; l'admin pourra reprendre manuellement.
    journal.error("[lead-intake] échec premier contact:", (e as Error).message);
    return { leadId: lead.id, contacted: false, emailed, warning: (e as Error).message };
  }
}
