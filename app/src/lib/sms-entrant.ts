import { creerTacheSuiviLead } from "@/lib/leads/tache-suivi";
import { assistantPeutReprendre } from "@/lib/ia-leads/reprise";
import { rattacherClientExistant } from "@/lib/clients/retrouver";
import { journal } from "@/lib/journal";
import { siMessageNouveau } from "@/lib/leads/message-unique";
/**
 * Traitement d'UN texto entrant (webhook Twilio) :
 *   - numéro connu (lead, chatGuid ou contact) → message journalisé, lead mis à jour,
 *     suivis de soumission annulés ; Jean répond s'il a la main, sinon tâche + texto à l'admin ;
 *   - numéro inconnu → lead créé (« SMS entrant … ») + tâche, Jean répond.
 * N'appelle PAS l'orchestrateur : l'appelant le fait si `repondre` est vrai.
 */

import { sqlOrg } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { toE164 } from "@/lib/sms";
import { lienCrm, texterAdmin } from "@/lib/notify-admin";
import { estAccuseSansAction } from "@/lib/notifications/accuse";
import { analyserDesabonnement } from "@/lib/envoi/mots-desabonnement";
import type { Prisma } from "@prisma/client";
import { annulerSuivisRestants } from "@/lib/actions/soumission-followup";
import { enregistrerReponsePartenaire, partenaireParTelephone } from "@/lib/partenaires/reponses";
import { structurerLead } from "@/lib/leads/structurer";
import { reglagesOrg } from "@/lib/reglages";
import { enregistrerTouche } from "@/lib/marketing/touches";
import {
  CLE_NUMEROS_INTERNES,
  LIBELLE_EXPEDITEUR,
  NUMEROS_INTERNES_DEFAUT,
  aiguillerTexte,
  choisirExpediteurInterne,
  dixChiffres,
  lireNumerosInternes,
  marqueurMessage,
  type ExpediteurInterne,
  type TypeExpediteurInterne,
} from "@/lib/sms-internes";

/** Numéros de Exemple par défaut (à ne jamais traiter comme des clients). Réglage : `sms:numeros_internes` (L2A-34). */
export const NUMEROS_INTERNES_FIXES: ReadonlySet<string> = new Set(NUMEROS_INTERNES_DEFAUT);

/** Numéros internes de l'organisation active (réglage `sms:numeros_internes`, défaut = NUMEROS_INTERNES_FIXES). */
export async function numerosInternes(): Promise<string[]> {
  const brut = await (await reglagesOrg()).lire(CLE_NUMEROS_INTERNES).catch(() => null);
  return lireNumerosInternes(brut);
}

/** Vrai si ce numéro est un numéro interne de l'organisation (L'admin, bureau…) : jamais traité comme un client. */
export async function estNumeroInterne(phone: string): Promise<boolean> {
  const d = dixChiffres(phone);
  return d.length === 10 && (await numerosInternes()).some((n) => dixChiffres(n) === d);
}

/**
 * Employé (Resource, actif ou non), sous-traitant ou fournisseur dont le cellulaire a ces 10 derniers chiffres
 * (L2A-34). Employé d'abord si le numéro est sur plusieurs fiches.
 */
export async function expediteurInterne(phone: string): Promise<ExpediteurInterne | null> {
  const last10 = dixChiffres(phone);
  if (last10.length !== 10) return null;
  const organizationId = await getOrgId();
  const lignes = await sqlOrg(organizationId).$queryRaw<{ type: TypeExpediteurInterne; id: string; nom: string }[]>`
    SELECT 'EMPLOYE' AS type, r.id, r.nom FROM "Resource" r
      WHERE r."organizationId" = ${organizationId} AND right(regexp_replace(coalesce(r.telephone, ''), '\\D', '', 'g'), 10) = ${last10}
    UNION ALL
    SELECT 'SOUS_TRAITANT' AS type, s.id, coalesce(nullif(s."contactNom", ''), s.nom) AS nom FROM "SousTraitant" s
      WHERE s."organizationId" = ${organizationId} AND right(regexp_replace(coalesce(s.phone, ''), '\\D', '', 'g'), 10) = ${last10}
    UNION ALL
    SELECT 'FOURNISSEUR' AS type, v.id, v.nom FROM "Vendor" v
      WHERE v."organizationId" = ${organizationId} AND right(regexp_replace(coalesce(v.telephone, ''), '\\D', '', 'g'), 10) = ${last10}
    LIMIT 10`;
  return choisirExpediteurInterne(lignes);
}

/**
 * Texto d'un employé, sous-traitant ou fournisseur : ni lead, ni message de lead, ni réponse de Alex.
 * Une tâche « 📲 Texto de X » (une seule par MessageSid) + un texto à l'admin (au plus un par numéro et par heure).
 */
async function traiterTexteInterne(exp: ExpediteurInterne, phone: string, texte: string, providerId: string): Promise<ResultatEntrant> {
  const { db } = await prismaOrg();
  const marque = marqueurMessage(providerId);
  const deja = await db.todo.findFirst({ where: { description: { contains: marque } }, select: { id: true } });
  if (deja) return { leadId: null, repondre: false, nouveau: false, doublon: true };
  const qui = LIBELLE_EXPEDITEUR[exp.type];
  await db.todo.create({
    data: {
      organizationId: await getOrgId(),
      titre: `📲 Texto de ${exp.nom} (${qui}) : ${texte.slice(0, 60)}`.slice(0, 100),
      description: `Message : « ${texte.slice(0, 1000)} »\nTél. ${phone} (${qui} au dossier) : aucun lead créé, Alex n'a pas répondu. ${marque}`,
      priorite: "NORMALE",
      statut: "A_FAIRE",
    },
  });
  journal.info(`[sms-entrant] texto d'un ${qui} (${exp.id}) : tâche créée, aucun lead`);
  await texterAdmin(`📲 Texto de ${exp.nom} (${qui}, ${phone}) : « ${texte.slice(0, 150)} »`, {
    cle: `texto-interne:${dixChiffres(phone)}`,
    delaiMs: 3600_000,
  }).catch(() => undefined);
  return { leadId: null, repondre: false, nouveau: false, doublon: false };
}

/** Statuts où Jean ne répond PAS automatiquement (un humain a la main). */
export const SANS_REPONSE_AUTO = ["HANDOFF", "NON_QUALIFIE", "OPT_OUT", "GAGNE", "PERDU"];

export interface TexteEntrant {
  phone: string; // brut ou E.164
  text: string;
  providerId: string; // identifiant unique du message chez le fournisseur
  chatGuid?: string; // défaut : « SMS;-;+1… »
}

export interface ResultatEntrant {
  leadId: string | null;
  repondre: boolean;
  nouveau: boolean;
  doublon: boolean;
}

export async function traiterTexteEntrant(m: TexteEntrant): Promise<ResultatEntrant> {
  const phone = toE164(m.phone);
  const chatGuid = m.chatGuid ?? `SMS;-;${phone}`;
  const texte = m.text;

  // Déjà reçu (renvoi du webhook) → rien.
  const deja = await (await prismaOrg()).db.leadMessage.findFirst({ where: { providerId: m.providerId }, select: { leadId: true } });
  if (deja) return { leadId: deja.leadId, repondre: false, nouveau: false, doublon: true };

  // Déjà connu? Match robuste : guid exact, OU mêmes 10 derniers chiffres sur
  // le guid stocké (service SMS/iMessage confondus), le téléphone du lead OU
  // celui de ses contacts (les fiches créées à la main n'ont souvent que le
  // téléphone du contact — cas Renée Essai, doublon « SMS entrant »).
  const last10 = phone.replace(/\D/g, "").slice(-10);
  const organizationId = await getOrgId();
  const candidats = await sqlOrg(organizationId).$queryRaw<{ id: string }[]>`
    SELECT l.id FROM "Lead" l
    LEFT JOIN "Contact" c ON c."leadId" = l.id AND c."organizationId" = l."organizationId"
    WHERE l."organizationId" = ${organizationId}
      AND (l."chatGuid" = ${chatGuid}
       OR right(regexp_replace(coalesce(l."chatGuid", ''), '\\D', '', 'g'), 10) = ${last10}
       OR right(regexp_replace(coalesce(l.phone, ''), '\\D', '', 'g'), 10) = ${last10}
       OR right(regexp_replace(coalesce(c.telephone, ''), '\\D', '', 'g'), 10) = ${last10})
    ORDER BY l."createdAt" DESC
    LIMIT 1`;
  const matched = candidats[0]
    ? await (await prismaOrg()).db.lead.findUnique({
        where: { id: candidats[0].id },
        select: { id: true, title: true, stage: true, chatGuid: true, phone: true, optOut: true, engagementStatus: true, qualificationData: true },
      })
    : null;

  // Aiguillage (L2A-34) : employé → jamais un lead ; lead encore ouvert → prioritaire sur une fiche de sous-traitant,
  // fournisseur ou partenaire (devenu client = traité comme client) ; puis interne, puis partenaire.
  const interne = await expediteurInterne(phone);
  const partenaire = interne?.type === "EMPLOYE" ? null : await partenaireParTelephone(phone);
  const voie = aiguillerTexte({ interne, partenaire: !!partenaire, lead: matched });
  if (voie === "INTERNE" && interne) return traiterTexteInterne(interne, phone, texte, m.providerId);
  // Réponse d'un PARTENAIRE (courtier, designer… contacté par le suivi automatique) :
  // enregistrée sur sa fiche, relances arrêtées, l'admin alerté. Jamais de lead ni de
  // réponse d'Jean (ce n'est pas un client).
  if (voie === "PARTENAIRE" && partenaire) {
    const issue = await enregistrerReponsePartenaire({ referrerId: partenaire.id, canal: "SMS", corps: texte, providerId: m.providerId, de: phone });
    return { leadId: null, repondre: false, nouveau: false, doublon: issue === "doublon" };
  }

  if (matched) {
    await (await prismaOrg()).db.lead.update({
      where: { id: matched.id },
      data: {
        ...(matched.phone ? {} : { phone }),
        ...(matched.chatGuid === chatGuid ? {} : { chatGuid }),
        ...(matched.engagementStatus === "CONTACTE_AUTO" ? { engagementStatus: "EN_CONVERSATION" } : {}),
      },
    });
    // providerId unique (L2B-49) : un renvoi simultané du webhook passé entre la vérification du début et ici → rien.
    const enregistre = await siMessageNouveau(
      (await prismaOrg()).db.leadMessage.create({
        data: { organizationId: await getOrgId(), leadId: matched.id, channel: "SMS", direction: "INBOUND", body: texte, providerId: m.providerId },
      }),
      `texto entrant ${m.providerId}`,
    );
    if (!enregistre) return { leadId: matched.id, repondre: false, nouveau: false, doublon: true };

    // Le client a répondu : les relances de soumission s'arrêtent.
    try {
      await annulerSuivisRestants(matched.id);
    } catch (e) {
      journal.error("[sms-entrant] annulerSuivisRestants:", (e as Error).message);
    }

    // Désabonnement (L1-02) : seul un message entier (« STOP », « Arrêt ») ou une phrase explicite
    // (« arrêtez de m'écrire ») est certain ; un « stop » au milieu d'une phrase est douteux.
    const analyse = analyserDesabonnement(texte);
    if (!matched.optOut && analyse === "DOUTEUX") {
      // Douteux : rien n'est désabonné, l'IA ne répond pas (passage à l'humain, le filet du poll ne reprend pas un
      // lead en HANDOFF), une tâche HAUTE demande de confirmer.
      // Statut déjà sans réponse auto (GAGNE, PERDU…) : on n'y touche pas.
      if (matched.engagementStatus === "HANDOFF" || !SANS_REPONSE_AUTO.includes(matched.engagementStatus)) {
        const qd = (matched.qualificationData as Record<string, unknown> | null) ?? {};
        await (await prismaOrg()).db.lead.update({
          where: { id: matched.id },
          data: {
            engagementStatus: "HANDOFF",
            // handoff_type ≠ « creneaux » : la reprise automatique de Alex (ia-leads/reprise.ts) ne s'applique pas.
            qualificationData: { ...qd, handoff_type: "desabonnement_douteux", handoff_at: new Date().toISOString() } as Prisma.InputJsonValue,
          },
        });
      }
      await creerTacheSuiviLead({
        organizationId: await getOrgId(),
        titre: `⚠️ Possible désabonnement : confirmer — ${matched.title}`.slice(0, 100),
        description: `Message : « ${texte.slice(0, 300)} » — contient « stop » ou « arrête » dans une phrase. Rien n'a été désabonné et Alex n'a pas répondu. S'il veut arrêter les messages : le désabonner ; sinon lui répondre.`,
        priorite: "HAUTE",
        statut: "A_FAIRE",
        echeance: new Date(Date.now() + 24 * 3600_000),
        leadId: matched.id,
      });
      await texterAdmin(`⚠️ ${matched.title} (${phone}) : « ${texte.slice(0, 150)} » — possible désabonnement à confirmer, pas de réponse auto. ${lienCrm(`/leads/${matched.id}`)}`);
      return { leadId: matched.id, repondre: false, nouveau: false, doublon: false };
    }
    if (analyse === "REABONNEMENT") {
      // Réabonnement (L1-01) : START / UNSTOP retire le numéro de la table des désabonnements et lève optOut sur tous
      // ses dossiers (OPT_OUT → HANDOFF : rien ne repart tout seul, un humain répond).
      const r = await import("@/lib/envoi/desabonnements")
        .then((m) => m.reabonner("SMS", phone, { source: `mot : ${texte.trim().slice(0, 20)}` }))
        .catch((e) => {
          journal.error("[sms-entrant] réabonnement non enregistré", e);
          return null;
        });
      if (matched.optOut || r?.ligneRetiree) {
        const fait = !!r && (r.ligneRetiree || r.leadsReabonnes > 0);
        await creerTacheSuiviLead({
          organizationId: await getOrgId(),
          titre: `🔔 ${matched.title} a écrit « ${texte.trim().slice(0, 20)} » : ${fait ? "réabonné aux textos" : "réabonnement à confirmer"}`.slice(0, 100),
          description: fait
            ? `Le client, désabonné, a écrit « ${texte.slice(0, 200)} » : il est réabonné (les textos sont de nouveau permis). Aucune relance automatique ne repart seule : à toi de lui répondre.`
            : `Le client, désabonné, a écrit « ${texte.slice(0, 200)} ». Le réabonnement n'a pas pu être enregistré : il reste désabonné dans le CRM tant que personne ne le réabonne.`,
          priorite: "NORMALE",
          statut: "A_FAIRE",
          leadId: matched.id,
        });
        return { leadId: matched.id, repondre: false, nouveau: false, doublon: false };
      }
    }

    // Une demande de désabonnement passe TOUJOURS par l'orchestrateur (étape 1, déterministe).
    if (!matched.optOut && (analyse === "DESABONNEMENT" || !SANS_REPONSE_AUTO.includes(matched.engagementStatus))) {
      return { leadId: matched.id, repondre: true, nouveau: false, doublon: false };
    }
    // Passage à l'humain pour l'horaire seulement, et personne n'a encore écrit : Jean reprend (2026-11-22).
    if (!matched.optOut && (await assistantPeutReprendre(matched).catch(() => false))) {
      await texterAdmin(`🔄 ${matched.title} a répondu « ${texte.slice(0, 120)} » : Alex reprend la prise de rendez-vous. ${lienCrm(`/leads/${matched.id}`)}`, {
        cle: `reprise-assistant:${matched.id}`,
        delaiMs: 3600_000,
      }).catch(() => undefined);
      return { leadId: matched.id, repondre: true, nouveau: false, doublon: false };
    }
    // « Merci », « ok », emoji, réaction : rien à faire → tâche normale, pas de texto (la réponse reste dans la fiche).
    const accuse = estAccuseSansAction(texte);
    await creerTacheSuiviLead({
        organizationId: await getOrgId(),
        titre: `📲 Réponse de ${matched.title} à traiter`,
        description: `Message : « ${texte.slice(0, 200)} » — statut ${matched.engagementStatus}, Alex n'a pas répondu automatiquement.`,
        priorite: accuse ? "NORMALE" : "HAUTE",
        statut: "A_FAIRE",
        ...(accuse ? {} : { echeance: new Date(Date.now() + 24 * 3600_000) }),
        leadId: matched.id,
    });
    if (!accuse) {
      await texterAdmin(`${matched.title} (${phone}) a répondu : « ${texte.slice(0, 150)} » — à toi de jouer. ${lienCrm(`/leads/${matched.id}`)}`);
    }
    return { leadId: matched.id, repondre: false, nouveau: false, doublon: false };
  }

  const pretty = phone.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");
  const lead = await (await prismaOrg()).db.lead.create({
    data: {
      organizationId: await getOrgId(),
      title: `SMS entrant ${pretty}`,
      stage: "NOUVEAU",
      source: "TELEPHONE",
      phone,
      chatGuid,
      engagementStatus: "EN_CONVERSATION",
      consentSource: "SMS entrant (client a écrit en premier)",
      consentAt: new Date(),
      description: texte.slice(0, 500),
    },
  });
  const enregistre = await siMessageNouveau(
    (await prismaOrg()).db.leadMessage.create({
      data: { organizationId: await getOrgId(), leadId: lead.id, channel: "SMS", direction: "INBOUND", body: texte, providerId: m.providerId },
    }),
    `texto entrant ${m.providerId}`,
  );
  if (!enregistre) {
    // Renvoi simultané du webhook : l'autre passage a déjà créé le lead et enregistré le message → la fiche
    // créée ici à l'instant (rien d'autre n'y est rattaché) est retirée.
    await (await prismaOrg()).db.lead.delete({ where: { id: lead.id } });
    const deja = await (await prismaOrg()).db.leadMessage.findFirst({ where: { providerId: m.providerId }, select: { leadId: true } });
    return { leadId: deja?.leadId ?? null, repondre: false, nouveau: false, doublon: true };
  }
  // Touche d'attribution (L2A-37) : arrivée par texto. Ne lève jamais.
  await enregistrerTouche({ leadId: lead.id, source: "TELEPHONE", canal: "SMS" });
  // Numéro inconnu des leads mais peut-être d'une fiche client (client servi avant le CRM, saisi à la main) : relié.
  await rattacherClientExistant(lead.id);
  await structurerLead(lead.id);
  await creerTacheSuiviLead({
    organizationId: await getOrgId(),
    titre: `📲 Nouveau texto entrant — ${pretty}`,
    description: `Message : « ${texte.slice(0, 200)} » — lead créé automatiquement, Alex prend le relais.`,
    priorite: "NORMALE",
    statut: "A_FAIRE",
    leadId: lead.id,
  });
  await texterAdmin(`Nouveau texto d'un numéro inconnu ${pretty} : « ${texte.slice(0, 150)} » — lead créé, l'IA lui répond. ${lienCrm(`/leads/${lead.id}`)}`);
  return { leadId: lead.id, repondre: true, nouveau: true, doublon: false };
}
