"use server";
import { getIdentite, ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { NomAssistant } from "@/lib/organisation/voix";
import { action } from "@/server/action";
import { membreActif, noterReglage, fixerSuiviTache, suiviSuitResponsable, formatJourQuebec } from "@/lib/reglages-rapides";
import { journal } from "@/lib/journal";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prismaOrg } from "@/lib/organisation/db";
import { membreActif as estMembreActif, premierIntrouvable } from "@/lib/organisation/exiger";
import { getOrgId } from "@/lib/organisation/contexte";
import { chatGuidPourNumero, parseContacts, syncContacts, telephoneDuLead } from "@/lib/contacts";
import { recordAudit, computeDiff } from "@/lib/audit";
import { leadStageLabel, leadSourceLabel } from "@/lib/labels";
import { sendEmail } from "@/lib/gmail";
import { sendSms } from "@/lib/orchestrator";
import { planifierSuivisLead, annulerSuivisLead, pourquoiPasDeRelance } from "@/lib/actions/lead-followup";
import { couperBotDuContact } from "@/lib/chatbot/fil-social";
import { annulerSuivisRestants } from "@/lib/actions/soumission-followup";
import { LeadSource as LeadSourceEnum, LeadStage as LeadStageEnum, type LeadStage } from "@prisma/client";
import { signalerClientGagne } from "@/lib/marketing/meta-conversions";
import { annulerRdvLead } from "@/lib/leads/annuler-rdv";
import { structurerLead } from "@/lib/leads/structurer";
import { validerPerte } from "@/lib/leads/perdu";
import { appelsSansReponse, planifierResultatAppel, type IssueAppel, type OptionsResultatAppel } from "@/lib/leads/appels";
import { PREFIXE_TACHE } from "@/lib/leads/etapes";
import { creerTacheSuiviLead } from "@/lib/leads/tache-suivi";
import { rdvDeLaFiche } from "@/lib/leads/apres-rdv";
import { marquerSuiviRdvAction } from "@/server/pap/rdv-suivi";
import { proposeSlots, formatSlotFr } from "@/lib/availability";
import { partiesQuebec } from "@/lib/fuseau-quebec";
import { aUnRdvAVenir, dateRdvValide, lireDateHeureQuebec, MESSAGE_RDV_REQUIS, type RdvAuPassage } from "@/lib/leads/rdv-requis";
import { deplacerRdv, prendreRdv, typeRdvDe } from "@/lib/leads/rdv";
import { classerALArrivee } from "@/lib/leads/categorie";

export interface ActionResult {
  ok: boolean;
  error?: string;
  id?: string;
  /** Lead créé, mais quelque chose à signaler (RDV du formulaire refusé ou hors horaire). */
  avertissement?: string;
}

/**
 * Démarre (ou relance) le suivi automatique de réengagement d'un nouveau lead :
 * relances texto + courriel à J+2/4/7, arrêtées dès que le lead répond ou qu'une
 * soumission est envoyée. Idempotent : annule les relances en attente avant de
 * replanifier.
 */
export const demarrerSuiviLead = action({ nom: "leads.demarrerSuiviLead", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (user, leadId: string): Promise<ActionResult> => {
  const lead = await (await prismaOrg()).db.lead.findUnique({
    where: { id: leadId },
    select: { id: true, title: true, optOut: true, engagementStatus: true, stage: true },
  });
  if (!lead) return { ok: false, error: "Lead introuvable." };
  // L2A-06 : mêmes règles que le job des relances (lib/actions/lead-followup.ts) ; refus avec la raison au lieu
  // d'un « démarré » qui ne partirait jamais.
  const raison = await pourquoiPasDeRelance(leadId);
  if (raison) return { ok: false, error: raison };
  // Suivis arrêtés à la main (HANDOFF) puis redémarrés : sinon les relances seraient sautées.
  if (lead.engagementStatus === "HANDOFF") {
    await (await prismaOrg()).db.lead.update({ where: { id: leadId }, data: { engagementStatus: "CONTACTE_AUTO" } });
  }
  await annulerSuivisLead(leadId);
  await planifierSuivisLead(leadId);
  await recordAudit({ entityType: "LEAD", entityId: leadId, action: "UPDATE", user, summary: `Suivi automatique de réengagement démarré pour « ${lead.title} »` });
  revalidatePath(`/leads/${leadId}`);
  return { ok: true };
});

/** Types de jobs qui écrivent au lead sans intervention humaine. */
const JOBS_SUIVI_AUTO = ["SUIVI_LEAD", "SUIVI_SOUMISSION", "SEND_SMS"];

/**
 * Arrête TOUT suivi automatique d'un lead : relances en attente (nouveau lead,
 * soumission, textos différés) annulées et Jean (IA) ne répond plus
 * (engagementStatus → HANDOFF). Les rappels de rendez-vous ne sont pas touchés.
 */
export const arreterSuivisLead = action({ nom: "leads.arreterSuivisLead", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (user, leadId: string): Promise<ActionResult> => {
  const lead = await (await prismaOrg()).db.lead.findUnique({
    where: { id: leadId },
    select: { id: true, title: true, engagementStatus: true, phone: true, qualificationData: true, contacts: { select: { email: true, isPrimary: true } } },
  });
  if (!lead) return { ok: false, error: "Lead introuvable." };
  // Bots Messenger / Instagram (ChatbotX) du client coupés aussi — au mieux : une panne de ChatbotX ne bloque pas l'arrêt.
  const qd = (lead.qualificationData as Record<string, unknown> | null) ?? {};
  const courriel = lead.contacts.find((c) => c.isPrimary && c.email)?.email ?? lead.contacts.find((c) => c.email)?.email ?? (typeof qd.courriel === "string" ? qd.courriel : null);
  const botsCoupes = await couperBotDuContact(lead.phone, courriel).catch((e: Error) => {
    journal.warn("[leads] bot Messenger/Instagram non coupé:", e.message);
    return [] as string[];
  });
  const annules = await (await prismaOrg()).db.scheduledJob.updateMany({
    where: { type: { in: JOBS_SUIVI_AUTO }, status: "PENDING", payload: { path: ["leadId"], equals: leadId } },
    data: { status: "CANCELLED" },
  });
  // OPT_OUT / GAGNE / PERDU restent tels quels : le bot ne leur répond déjà pas.
  if (!["OPT_OUT", "GAGNE", "PERDU", "HANDOFF"].includes(lead.engagementStatus)) {
    await (await prismaOrg()).db.lead.update({ where: { id: leadId }, data: { engagementStatus: "HANDOFF" } });
  }
  await (await prismaOrg()).db.activity.create({
    data: { organizationId: await getOrgId(), leadId, type: "NOTE", userId: user.id, contenu: `Suivis automatiques arrêtés (${annules.count} envoi(s) annulé(s)) — ${NomAssistant((await getOrgId()) === ORG_OPERATEUR_ID)} ne répond plus automatiquement.${botsCoupes.length ? ` Bot coupé sur ${botsCoupes.join(", ")}.` : ""}` },
  });
  await recordAudit({ entityType: "LEAD", entityId: leadId, action: "UPDATE", user, summary: `Suivis automatiques arrêtés pour « ${lead.title} » (${annules.count} annulé(s))${botsCoupes.length ? ` · bot coupé : ${botsCoupes.join(", ")}` : ""}` });
  revalidatePath(`/leads/${leadId}`);
  return { ok: true };
});

const leadSchema = z.object({
  title: z.string().trim().min(1, "Le titre est requis"),
  clientId: z.string().trim().optional(),
  // Toutes les étapes du schéma (les 4 étapes « en pause » du 2026-11-17 étaient refusées par une liste figée).
  stage: z.nativeEnum(LeadStageEnum),
  // Toutes les sources du schéma : EMAIL et VISUALISEUR_IA manquaient → « Invalid input » en modifiant ces leads.
  source: z.nativeEnum(LeadSourceEnum).optional().or(z.literal("")),
  valeurEstimee: z.string().trim().optional(),
  assignedToId: z.string().trim().optional(),
  civilite: z.string().trim().optional(),
  address: z.string().trim().optional(),
  city: z.string().trim().optional(),
  postalCode: z.string().trim().optional(),
  lat: z.string().trim().optional(),
  lng: z.string().trim().optional(),
  rdvAt: z.string().trim().optional(),
  description: z.string().trim().optional(),
});

/**
 * Étapes permises à la création (L2A-02). Les autres (Perdu, Plus tard, Gagné…) ont des règles (raison de perte,
 * tâche de rappel, conversion, RDV exigé) : elles passent par moveLeadStage, après la création.
 */
const ETAPES_A_LA_CREATION: LeadStage[] = ["NOUVEAU", "CONTACTE"];

function n(v: string | undefined): string | null {
  return v && v.length > 0 ? v : null;
}

function num(v: string | undefined): number | null {
  if (!v) return null;
  const parsed = parseFloat(v.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

function dateOrNull(v: string | undefined): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parse(formData: FormData) {
  return leadSchema.safeParse({
    title: formData.get("title"),
    clientId: formData.get("clientId") ?? "",
    stage: formData.get("stage") ?? "NOUVEAU",
    source: formData.get("source") ?? "",
    valeurEstimee: formData.get("valeurEstimee") ?? "",
    assignedToId: formData.get("assignedToId") ?? "",
    civilite: formData.get("civilite") ?? "",
    address: formData.get("address") ?? "",
    city: formData.get("city") ?? "",
    postalCode: formData.get("postalCode") ?? "",
    lat: formData.get("lat") ?? "",
    lng: formData.get("lng") ?? "",
    rdvAt: formData.get("rdvAt") ?? "",
    description: formData.get("description") ?? "",
  });
}

const LEAD_FIELDS = [
  { key: "title", label: "Titre" },
  { key: "stage", label: "Étape", format: (v: unknown) => leadStageLabel[v as keyof typeof leadStageLabel] ?? "—" },
  { key: "source", label: "Source", format: (v: unknown) => (v ? leadSourceLabel[v as keyof typeof leadSourceLabel] : "—") },
  { key: "valeurEstimee", label: "Valeur estimée", format: (v: unknown) => (v ? String(v) : "—") },
  { key: "address", label: "Adresse" },
  { key: "city", label: "Ville" },
  { key: "postalCode", label: "Code postal" },
  { key: "rdvAt", label: "Rendez-vous" },
  { key: "description", label: "Description" },
];

/**
 * Audit 2e organisation (M1, F10) : client et responsable reçus du formulaire vérifiés dans l'organisation active
 * AVANT l'écriture (Postgres ne vérifie pas le RLS sur une clé étrangère ; la table User n'a pas de barrière).
 */
async function liensLeadRefuses(clientId: string | null, assignedToId: string | null): Promise<string | null> {
  const { db, orgId } = await prismaOrg();
  const introuvable = await premierIntrouvable(db, [["client", clientId, "Client"]]);
  if (introuvable) return introuvable;
  if (assignedToId && !(await estMembreActif(db, orgId, assignedToId))) return "Responsable introuvable.";
  return null;
}

export const createLead = action({ nom: "leads.createLead", roles: ["ADMIN", "OFFICE"] }, () => async (user, formData: FormData): Promise<ActionResult> => {
  const parsed = parse(formData);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides" };
  const d = parsed.data;
  if (!ETAPES_A_LA_CREATION.includes(d.stage)) {
    return { ok: false, error: "À la création, l'étape est « Nouveau » ou « Contacté » : change l'étape après la création." };
  }
  const refus = await liensLeadRefuses(n(d.clientId), n(d.assignedToId));
  if (refus) return { ok: false, error: refus };
  const contacts = parseContacts(formData);
  // L2A-01 : le téléphone du contact devient le numéro des textos (boîte texto, relances, « En route »).
  const phone = telephoneDuLead(contacts);
  const lead = await (await prismaOrg()).db.lead.create({
    data: {
      organizationId: await getOrgId(),
      title: d.title,
      clientId: n(d.clientId),
      stage: d.stage,
      phone,
      source: (n(d.source) as never) ?? null,
      valeurEstimee: num(d.valeurEstimee),
      assignedToId: n(d.assignedToId),
      civilite: n(d.civilite),
      address: n(d.address),
      city: n(d.city),
      postalCode: n(d.postalCode),
      lat: num(d.lat),
      lng: num(d.lng),
      description: n(d.description),
    },
  });
  await syncContacts({ leadId: lead.id }, contacts);
  if (lead.description) await structurerLead(lead.id);
  // Sans description : type de travaux par les règles seulement (titre descriptif) ; plan 18, T1.6.
  else await classerALArrivee(lead.id, { ia: false });
  // L2A-13 : RDV saisi dans le formulaire = un vrai rendez-vous (fonction commune : horaire, étape, Google, rappels).
  // Avant : une date sur la fiche, sans rendez-vous ni étape.
  let avertissement: string | undefined;
  const rdvAt = dateOrNull(d.rdvAt);
  if (rdvAt) {
    const r = await prendreRdv({ leadId: lead.id, quand: rdvAt, type: "visite", source: "fiche", acteur: { user }, creneau: "avertir", siDejaUnRdv: "refuser" });
    if (!r.ok) avertissement = `Lead créé, mais le rendez-vous n'a pas été pris : ${r.error}`;
    else if (r.avertissements.length) avertissement = r.avertissements.join(" ");
  }
  await recordAudit({
    entityType: "LEAD",
    entityId: lead.id,
    action: "CREATE",
    user,
    summary: `Lead « ${lead.title} » créé`,
  });
  revalidatePath("/leads");
  return { ok: true, id: lead.id, ...(avertissement ? { avertissement } : {}) };
});

export const updateLead = action({ nom: "leads.updateLead", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, formData: FormData): Promise<ActionResult> => {
  const parsed = parse(formData);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides" };
  const d = parsed.data;
  const before = await (await prismaOrg()).db.lead.findUnique({ where: { id } });
  if (!before) return { ok: false, error: "Lead introuvable." };
  // Un lien CHANGÉ est vérifié dans l'organisation (un responsable déjà en place, même inactif, reste accepté).
  const clientVoulu = n(d.clientId);
  const responsableVoulu = n(d.assignedToId);
  const refus = await liensLeadRefuses(clientVoulu !== before.clientId ? clientVoulu : null, responsableVoulu !== before.assignedToId ? responsableVoulu : null);
  if (refus) return { ok: false, error: refus };
  const contacts = parseContacts(formData);
  // L2A-01 : numéro corrigé dans le formulaire = numéro des textos. Seulement s'il est valide ET différent : un numéro
  // venu de Lead Ads / SoumissionRénovation n'est jamais effacé par un formulaire sans téléphone.
  const phone = telephoneDuLead(contacts);
  const numero = phone && before && phone !== before.phone ? { phone, chatGuid: chatGuidPourNumero(before.chatGuid, phone) } : {};
  // L2A-02 : l'étape ne change plus ici (elle passe par moveLeadStage et ses règles) ; `stage` du formulaire est ignoré.
  const lead = await (await prismaOrg()).db.lead.update({
    where: { id },
    data: {
      title: d.title,
      clientId: n(d.clientId),
      ...numero,
      source: (n(d.source) as never) ?? null,
      valeurEstimee: num(d.valeurEstimee),
      assignedToId: n(d.assignedToId),
      civilite: n(d.civilite),
      address: n(d.address),
      city: n(d.city),
      postalCode: n(d.postalCode),
      lat: num(d.lat),
      lng: num(d.lng),
      description: n(d.description),
    },
  });
  await syncContacts({ leadId: id }, contacts);
  // Description modifiée à la main : demande structurée refaite (le texte d'origine est celui saisi).
  if ((before?.description ?? null) !== (lead.description ?? null)) await structurerLead(id);
  // Date de RDV changée (ou retirée) dans le formulaire (L2A-13) : par les mêmes fonctions que la fiche — retirée =
  // RDV annulé au complet ; changée = vrai rendez-vous déplacé (ou créé), l'événement Google garde sa description.
  // Avant, ce formulaire refaisait le déplacement à part (description Google effacée, ancien RDV de fiche sans rendez-vous).
  let erreurRdv: string | null = null;
  const rdvVoulu = dateOrNull(d.rdvAt);
  if ((before?.rdvAt?.getTime() ?? null) !== (rdvVoulu?.getTime() ?? null)) {
    if (!rdvVoulu) {
      await annulerRdvLead(id, { user }, "formulaire du lead");
    } else {
      const appt = await (await prismaOrg()).db.appointment.findFirst({ where: { leadId: id, statut: "CONFIRME", dateHeure: { gt: new Date() } }, select: { type: true } });
      const r = await prendreRdv({
        leadId: id,
        quand: rdvVoulu,
        type: typeRdvDe(appt?.type ?? before?.rdvType),
        source: "fiche",
        acteur: { user },
        creneau: "avertir",
        siDejaUnRdv: "deplacer",
      });
      if (!r.ok) erreurRdv = `Fiche enregistrée, mais le rendez-vous n'a pas changé : ${r.error}`;
    }
  }
  const diff = computeDiff(
    { ...before, valeurEstimee: before?.valeurEstimee ? Number(before.valeurEstimee) : null },
    { ...lead, valeurEstimee: lead.valeurEstimee ? Number(lead.valeurEstimee) : null },
    LEAD_FIELDS,
  );
  await recordAudit({
    entityType: "LEAD",
    entityId: id,
    action: "UPDATE",
    user,
    summary: diff.summary || "Contacts/coordonnées mis à jour",
    changes: diff.changes,
  });
  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
  if (erreurRdv) return { ok: false, error: erreurRdv, id };
  return { ok: true, id };
});

export const moveLeadStage = action({ nom: "leads.moveLeadStage", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, stage: LeadStage, opts: { rappelLe?: string | null; perdu?: { raison?: string; note?: string } | null; rdv?: RdvAuPassage | null } = {}): Promise<ActionResult> => {
  const before = await (await prismaOrg()).db.lead.findUnique({ where: { id } });
  if (!before) return { ok: false, error: "Lead introuvable" };
  // « RDV booké » = un vrai RDV à l'horaire (2026-11-25, lib/leads/rdv-requis.ts) : la date vient avec le passage,
  // sauf si le lead a déjà un RDV à venir. Le RDV est enregistré comme sur la fiche (horaire, agenda, rappels).
  if (stage === "RDV_BOOKE" && before.stage !== "RDV_BOOKE") {
    if (opts.rdv) {
      // Date de la fenêtre « RDV booké » : heure de Québec (sans fuseau) ou instant ISO (lireDateHeureQuebec garde un Z).
      const quand = lireDateHeureQuebec(opts.rdv.quand ?? "");
      if (!dateRdvValide(quand)) return { ok: false, error: "Date du rendez-vous invalide ou déjà passée." };
      const r = await updateLeadRdv(id, quand, {
        type: opts.rdv.type ?? null,
        endroit: opts.rdv.endroit ?? null,
        envoyerConfirmation: opts.rdv.envoyerConfirmation === true,
      });
      if (!r.ok) return r;
    } else if (!(await aUnRdvAVenir(id))) {
      return { ok: false, error: MESSAGE_RDV_REQUIS };
    }
  }
  // Passage à « Perdu » : raison + explication obligatoires (L'admin, 2026-11-20).
  let perte: { raison: string; note: string } | null = null;
  if (stage === "PERDU" && before.stage !== "PERDU") {
    const v = validerPerte(opts.perdu);
    if (!v.ok) return { ok: false, error: v.error };
    perte = v.info;
  }
  await (await prismaOrg()).db.lead.update({
    where: { id },
    data: { stage, ...(perte ? { perduRaison: perte.raison, perduNote: perte.note, perduLe: new Date() } : {}) },
  });
  if (perte) {
    await (await prismaOrg()).db.activity.create({
      data: { organizationId: await getOrgId(), leadId: id, type: "NOTE", userId: user.id, contenu: `❌ Lead perdu — ${perte.raison} : ${perte.note}` },
    });
  }
  // Pas sûr / Plus tard / À relancer : suivis automatiques arrêtés + tâche de rappel (lib/leads/etapes.ts).
  if (before && before.stage !== stage) {
    const { appliquerEtape, lireDateRappel } = await import("@/lib/leads/etapes");
    await appliquerEtape(before, before.stage, stage, lireDateRappel(opts.rappelLe));
    await recordAudit({
      entityType: "LEAD",
      entityId: id,
      action: "UPDATE",
      user,
      summary: `Étape : ${leadStageLabel[before.stage]} → ${leadStageLabel[stage]}${perte ? ` (${perte.raison})` : ""}`,
      changes: { stage: { from: leadStageLabel[before.stage], to: leadStageLabel[stage] } },
    });
  }
  // Auto-convert to client when stage becomes GAGNE and no client yet
  if (stage === "GAGNE" && before && !before.clientId) {
    await convertLead(id);
  }
  // Meta Conversions API : Purchase (valeur = soumissions acceptées ou valeur estimée).
  if (stage === "GAGNE" && before && before.stage !== "GAGNE") {
    void signalerClientGagne({ leadId: id });
  }
  revalidatePath("/leads");
  return { ok: true };
});

/**
 * « Appel sans réponse » (L'admin, 2026-11-25) : chaque clic enregistre une tentative d'appel (journal du lead), compte
 * visible sur la fiche et sur la carte du tableau. Un lead à « Nouveau » ou « Contacté » passe à « Appelé, pas répondu ».
 * L4-02 : passe par resultatAppel (issue SANS_REPONSE) ; nom gardé pour le connecteur Claude et l'historique.
 */
export const noterAppelSansReponse = action({ nom: "leads.noterAppelSansReponse", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string, note: string | null = null): Promise<ActionResult & { appels?: number }> => {
  return resultatAppel(id, "SANS_REPONSE", { note });
});

/** Titre de la tâche de rappel posée par appliquerEtape (lib/leads/etapes.ts) pour À relancer / Plus tard. */
function titreTacheRappel(stage: LeadStage, titre: string): string {
  return stage === "A_RELANCER" ? `${PREFIXE_TACHE}Rappeler ${titre}` : `${PREFIXE_TACHE}Recontacter ${titre} (plus tard)`;
}

/**
 * L4-02 — Fenêtre « Résultat de l'appel » : UN geste fait l'étape suivante. Écrit une Activity APPEL (marqueur de
 * l'issue + note), pose lastContactedAt (sauf mauvais numéro), puis appelle les actions EXISTANTES :
 *  - SANS_REPONSE : « Appelé, pas répondu » depuis Nouveau / Contacté (rien d'autre) ;
 *  - RDV : rendez-vous par moveLeadStage → updateLeadRdv → prendreRdv (déjà à « RDV booké » : updateLeadRdv seul) ;
 *  - SOUMISSION_A_FAIRE : moveLeadStage ;
 *  - RAPPEL : « À relancer » (14 jours ou moins) ou « Plus tard », tâche de rappel au jour choisi ;
 *  - PERDU : moveLeadStage avec raison + note (obligatoires) ;
 *  - MAUVAIS_NUMERO : tâche « Trouver le bon numéro », étape inchangée (question 5 du plan non tranchée).
 * Rien n'est envoyé au client (sauf la confirmation de RDV par courriel si elle est cochée, comme partout).
 */
export const resultatAppel = action({ nom: "leads.resultatAppel", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, issue: IssueAppel, opts: OptionsResultatAppel = {}): Promise<ActionResult & { appels?: number; etape?: LeadStage }> => {
  const { db } = await prismaOrg();
  const lead = await db.lead.findUnique({ where: { id }, select: { id: true, title: true, stage: true, archivedAt: true, assignedToId: true } });
  if (!lead) return { ok: false, error: "Lead introuvable" };
  if (lead.archivedAt) return { ok: false, error: "Ce lead est archivé : restaure-le avant de noter un appel." };
  const plan = planifierResultatAppel(issue, lead.stage, opts);
  if (!plan.ok) return { ok: false, error: plan.error };
  // L4-01 : date du premier appel (écrite une seule fois, ne lève jamais). Un appel noté, rejoint ou non, compte.
  const { noterPremierAppel } = await import("@/lib/leads/premieres-fois");
  await noterPremierAppel(id);

  // 1. L'étape et ses effets, par les actions existantes (une erreur arrête tout : rien n'est noté).
  if (issue === "RDV" && opts.rdv) {
    const r =
      lead.stage === "RDV_BOOKE"
        ? await updateLeadRdv(id, opts.rdv.quand, { type: opts.rdv.type ?? null, endroit: opts.rdv.endroit ?? null, envoyerConfirmation: opts.rdv.envoyerConfirmation === true })
        : await moveLeadStage(id, "RDV_BOOKE", { rdv: opts.rdv });
    if (!r.ok) return r;
  } else if (plan.etape && plan.etape !== lead.stage) {
    const r = await moveLeadStage(id, plan.etape, {
      rappelLe: opts.rappelLe ?? null,
      perdu: plan.perte,
    });
    if (!r.ok) return r;
  }
  // À relancer / Plus tard : la tâche de rappel tombe le jour choisi (À relancer la pose à aujourd'hui).
  if (plan.rappel && plan.etape) {
    const titre = titreTacheRappel(plan.etape, lead.title);
    const maj = await db.todo.updateMany({ where: { leadId: id, statut: { not: "FAIT" }, titre }, data: { echeance: plan.rappel } });
    if (!maj.count) {
      await creerTacheSuiviLead({
        organizationId: await getOrgId(),
        titre,
        description: "Client rejoint au téléphone : à rappeler.",
        priorite: plan.etape === "A_RELANCER" ? "HAUTE" : "NORMALE",
        statut: "A_FAIRE",
        echeance: plan.rappel,
        leadId: id,
        assignedToId: lead.assignedToId,
        ...(lead.assignedToId ? { assignations: { create: [{ userId: lead.assignedToId, organizationId: await getOrgId() }] } } : {}),
      });
    }
  }
  if (issue === "MAUVAIS_NUMERO") {
    // Tâche ordinaire (sans pictogramme) : jamais fermée ni remplacée par les tâches de suivi automatiques.
    await db.todo.create({
      data: {
        organizationId: await getOrgId(),
        titre: `Trouver le bon numéro de ${lead.title}`,
        description: "Appel tombé sur un mauvais numéro : trouver le bon (courriel, Messenger, formulaire), puis corriger la fiche.",
        priorite: "HAUTE",
        statut: "A_FAIRE",
        echeance: new Date(),
        leadId: id,
        createdById: user.id,
        assignedToId: lead.assignedToId,
        ...(lead.assignedToId ? { assignations: { create: [{ userId: lead.assignedToId, organizationId: await getOrgId() }] } } : {}),
      },
    });
  }

  // 2. L'appel lui-même, au journal du lead (une seule Activity ; le RDV et l'étape gardent leur propre trace).
  await db.activity.create({ data: { organizationId: await getOrgId(), leadId: id, type: "APPEL", userId: user.id, contenu: plan.contenu } });
  if (issue !== "MAUVAIS_NUMERO") await db.lead.update({ where: { id }, data: { lastContactedAt: new Date() } });

  const n = (await appelsSansReponse([id])).get(id)?.n ?? 0;
  const apres = await db.lead.findUnique({ where: { id }, select: { stage: true } });
  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
  revalidatePath("/clients");
  return { ok: true, appels: n, etape: apres?.stage ?? lead.stage };
});

/** Début d'un créneau en heure de Québec sans fuseau (« 2026-12-18T14:00 »), comme la fenêtre de RDV. */
function heureQuebecLocale(d: Date): string {
  const p = partiesQuebec(d);
  const x = (v: number) => String(v).padStart(2, "0");
  return `${p.annee}-${x(p.mois)}-${x(p.jour)}T${x(p.heure)}:${x(p.minute)}`;
}

/**
 * L4-02 — Les 6 prochains créneaux libres pour un RDV de ce lead (règles de disponibilité, autres RDV, Google), proposés
 * dans la fenêtre « RDV booké ». Lecture seulement : le RDV se prend ensuite par prendreRdv.
 */
export const creneauxRdvLead = action({ nom: "leads.creneauxRdv", roles: ["ADMIN", "OFFICE"] }, () => async (_user, leadId: string, genre: string | null = null): Promise<{ ok: boolean; error?: string; creneaux?: { quand: string; libelle: string }[] }> => {
  const type = typeRdvDe(genre ?? "Appel");
  const slots = await proposeSlots({ type, count: 6, daysAhead: 21, dureeMin: type === "appel" ? 15 : 30, leadId });
  return { ok: true, creneaux: slots.map((s) => ({ quand: heureQuebecLocale(s.start), libelle: formatSlotFr(s) })) };
});

/** Issues du bandeau « RDV : comment ça s'est passé ? » (L4-03). */
export type IssueRdv = "FAIT" | "ABSENT" | "REPORTER";

/**
 * L4-03 — Après l'heure d'un RDV, sur la fiche : Fait / Client absent / Reporter.
 *  - FAIT : rendez-vous COMPLETE (agenda.rdvSuivi), puis selon `suite` : « Soumission à faire » (défaut) par
 *    moveLeadStage, ou « Visite à planifier » (RDV d'appel) = nouveau RDV de visite par updateLeadRdv → prendreRdv ;
 *  - ABSENT : rendez-vous NO_SHOW (la date quitte la fiche, rappels annulés) ; le lead reste à son étape ;
 *  - REPORTER : le MÊME rendez-vous est déplacé (deplacerRdv) à la nouvelle date.
 * L'avancement automatique après le RDV (lib/leads/apres-rdv.ts, décision 2 du PLAN) n'est pas changé.
 */
export const resultatRdv = action({ nom: "leads.resultatRdv", roles: ["ADMIN", "OFFICE"] }, () => async (user, leadId: string, issue: IssueRdv, opts: { suite?: "SOUMISSION_A_FAIRE" | "VISITE"; rdv?: RdvAuPassage | null } = {}): Promise<ActionResult & { avertissements?: string[] }> => {
  if (issue !== "FAIT" && issue !== "ABSENT" && issue !== "REPORTER") return { ok: false, error: "Résultat inconnu (FAIT, ABSENT ou REPORTER)." };
  const { db } = await prismaOrg();
  const lead = await db.lead.findUnique({
    where: { id: leadId },
    select: { id: true, stage: true, archivedAt: true, rdvAt: true, appointments: { orderBy: { dateHeure: "desc" }, take: 5, select: { id: true, dateHeure: true, statut: true, type: true } } },
  });
  if (!lead) return { ok: false, error: "Lead introuvable" };
  if (lead.archivedAt) return { ok: false, error: "Ce lead est archivé : restaure-le d'abord." };
  const appt = rdvDeLaFiche(lead.rdvAt, lead.appointments);
  if (!appt || appt.statut !== "CONFIRME") return { ok: false, error: "Aucun rendez-vous confirmé à noter sur ce lead." };

  if (issue === "REPORTER") {
    const quand = new Date(lireDateHeureQuebec(opts.rdv?.quand ?? ""));
    if (!opts.rdv?.quand || Number.isNaN(quand.getTime())) return { ok: false, error: "Choisis la nouvelle date du rendez-vous." };
    const r = await deplacerRdv(appt.id, quand, {
      ...(opts.rdv.type?.trim() ? { type: typeRdvDe(opts.rdv.type) } : {}),
      ...(opts.rdv.endroit !== undefined ? { adresse: opts.rdv.endroit } : {}),
      source: "fiche",
      acteur: { user },
      creneau: "avertir",
    });
    if (!r.ok) return { ok: false, error: r.error };
    revalidatePath(`/leads/${leadId}`);
    return { ok: true, avertissements: r.avertissements };
  }

  if (issue === "FAIT" && opts.suite === "VISITE" && !opts.rdv?.quand) return { ok: false, error: "Choisis la date de la visite." };
  const m = await marquerSuiviRdvAction(appt.id, issue === "FAIT" ? "COMPLETE" : "NO_SHOW");
  if (!m.ok) return { ok: false, error: (m as { error?: string }).error ?? "Rendez-vous non noté." };
  if (issue === "ABSENT") {
    revalidatePath(`/leads/${leadId}`);
    return { ok: true };
  }
  if (opts.suite === "VISITE" && opts.rdv) {
    const r = await updateLeadRdv(leadId, opts.rdv.quand, { type: "Visite", endroit: opts.rdv.endroit ?? null, envoyerConfirmation: opts.rdv.envoyerConfirmation === true });
    if (!r.ok) return { ok: false, error: `Rendez-vous noté « fait », mais la visite n'a pas été mise à l'horaire : ${r.error}` };
    return { ok: true, avertissements: (r as { avertissements?: string[] }).avertissements };
  }
  if (lead.stage === "RDV_BOOKE") {
    const r = await moveLeadStage(leadId, "SOUMISSION_A_FAIRE");
    if (!r.ok) return r;
  }
  revalidatePath(`/leads/${leadId}`);
  return { ok: true };
});

/**
 * « En attente de » sur la fiche lead (L'admin, 2026-11-17) : réponse du client ou d'un fournisseur (prix pour la
 * soumission). `de` null = plus rien en attente. La date de début est gardée si on change seulement la note.
 */
export const setAttenteLead = action({ nom: "leads.setAttenteLead", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, de: "CLIENT" | "FOURNISSEUR" | null, note: string | null = null): Promise<ActionResult> => {
  if (de !== null && de !== "CLIENT" && de !== "FOURNISSEUR") return { ok: false, error: "Valeur invalide" };
  const avant = await (await prismaOrg()).db.lead.findUnique({ where: { id }, select: { attenteDe: true, attenteDepuis: true } });
  if (!avant) return { ok: false, error: "Lead introuvable" };
  const texte = de ? (note ?? "").trim().slice(0, 300) || null : null;
  await (await prismaOrg()).db.lead.update({
    where: { id },
    data: { attenteDe: de, attenteNote: texte, attenteDepuis: de ? (avant.attenteDe === de && avant.attenteDepuis ? avant.attenteDepuis : new Date()) : null },
  });
  if (avant.attenteDe !== de) {
    const lib = (v: string | null) => (v === "CLIENT" ? "le client" : v === "FOURNISSEUR" ? "un fournisseur" : "rien");
    await recordAudit({ entityType: "LEAD", entityId: id, action: "UPDATE", user, summary: `En attente de : ${lib(avant.attenteDe)} → ${lib(de)}${texte ? ` (${texte})` : ""}` });
  }
  revalidatePath(`/leads/${id}`);
  revalidatePath("/clients");
  return { ok: true };
});

/**
 * RDV de la fiche du lead (dialogue « Ajouter / Modifier le rendez-vous », passage à « RDV booké », Claude `lead_rdv`).
 * L2A-13 : par la fonction commune (lib/leads/rdv.ts) — sans RDV à venir, un VRAI rendez-vous est créé (avant : une date
 * sur la fiche seulement, endroit perdu, rappels au délai « visite » même pour un appel) ; avec un RDV à venir, il est
 * déplacé (l'événement Google garde sa description et son titre). `rdvAt` : instant ISO, ou heure de Québec sans fuseau.
 * `type` : « Appel » / « Visite » (vide = type du RDV existant, sinon appel). Date retirée = RDV annulé au complet.
 */
export const updateLeadRdv = action({ nom: "leads.updateLeadRdv", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, rdvAt: string | null, opts: {
    type?: string | null;
    endroit?: string | null;
    envoyerConfirmation?: boolean;
  } = {}): Promise<ActionResult> => {
  const date = rdvAt ? new Date(lireDateHeureQuebec(rdvAt)) : null;
  if (rdvAt && Number.isNaN(date?.getTime())) return { ok: false, error: "Date invalide" };

  // Date retirée = RDV annulé au complet (rendez-vous, Google Agenda, rappels). Avant le 2026-11-24, seule la date
  // de la fiche partait : le RDV restait « confirmé » à l'horaire.
  if (!date) {
    await annulerRdvLead(id, { user });
    revalidatePath(`/leads/${id}`);
    revalidatePath("/leads");
    return { ok: true };
  }

  const existant = await (await prismaOrg()).db.appointment.findFirst({
    where: { leadId: id, statut: "CONFIRME", dateHeure: { gt: new Date() } },
    orderBy: { dateHeure: "asc" },
    select: { type: true },
  });
  const type = opts.type?.trim() ? typeRdvDe(opts.type) : existant ? typeRdvDe(existant.type) : "appel";
  const endroit = opts.endroit?.trim() || null;
  const r = await prendreRdv({
    leadId: id,
    quand: date,
    type,
    adresse: endroit,
    source: "fiche",
    acteur: { user },
    creneau: "avertir",
    siDejaUnRdv: "deplacer",
    confirmationCourriel: opts.envoyerConfirmation ? { endroit, genre: opts.type?.trim() || null } : null,
  });
  if (!r.ok) return { ok: false, error: r.error };

  revalidatePath(`/leads/${id}`);
  revalidatePath("/leads");
  return { ok: true, confirmationEnvoyee: r.confirmationEnvoyee, avertissements: r.avertissements } as ActionResult & { confirmationEnvoyee: boolean; avertissements: string[] };
});


export const deleteLead = action({ nom: "leads.deleteLead", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string): Promise<ActionResult> => {
  const before = await (await prismaOrg()).db.lead.findUnique({ where: { id } });
  // Soft delete — archivage au lieu de suppression définitive
  await (await prismaOrg()).db.lead.update({ where: { id }, data: { archivedAt: new Date() } });
  // L1-01 : lead archivé = plus aucun envoi automatique (relances, textos différés ou planifiés, rappels de RDV).
  await annulerEnvoisLeadArchive(id);
  await recordAudit({
    entityType: "LEAD",
    entityId: id,
    action: "DELETE",
    user,
    summary: `Lead « ${before?.title ?? id} » archivé`,
  });
  revalidatePath("/clients");
  revalidatePath("/leads");
  return { ok: true, id };
});

/** Jobs d'envoi en attente annulés à l'archivage d'un lead (payload.leadId). Non rétablis par restoreLead. */
const JOBS_ANNULES_A_L_ARCHIVAGE = ["SUIVI_LEAD", "SUIVI_SOUMISSION", "SEND_SMS", "ENVOI_PLANIFIE", "RAPPEL_RDV"];

async function annulerEnvoisLeadArchive(leadId: string): Promise<void> {
  await (await prismaOrg()).db.scheduledJob.updateMany({
    where: { type: { in: JOBS_ANNULES_A_L_ARCHIVAGE }, status: "PENDING", payload: { path: ["leadId"], equals: leadId } },
    data: { status: "CANCELLED" },
  });
}

export const restoreLead = action({ nom: "leads.restoreLead", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string): Promise<ActionResult> => {
  await (await prismaOrg()).db.lead.update({ where: { id }, data: { archivedAt: null } });
  revalidatePath("/clients");
  revalidatePath("/leads");
  return { ok: true };
});

export const addLeadActivity = action({ nom: "leads.addLeadActivity", roles: "connecte" }, () => async (user, leadId: string, formData: FormData): Promise<ActionResult> => {
  const contenu = String(formData.get("contenu") ?? "").trim();
  const type = String(formData.get("type") ?? "NOTE");
  if (!contenu) return { ok: false, error: "Le contenu est requis" };
  // Audit 2e organisation (M1) : le lead est relu dans l'organisation ; étranger = « introuvable », rien n'est écrit.
  const introuvable = await premierIntrouvable((await prismaOrg()).db, [["lead", leadId || "?", "Lead"]]);
  if (introuvable) return { ok: false, error: introuvable };
  await (await prismaOrg()).db.activity.create({
    data: { organizationId: await getOrgId(), leadId, contenu, type: type as never, userId: user.id },
  });
  revalidatePath(`/leads/${leadId}`);
  return { ok: true };
});

/**
 * Convertit un lead en client (si besoin) + projet, puis le marque GAGNE.
 * Optionnel : planifier la réalisation (dates + heure d'arrivée → projet +
 * tâche à l'échéancier) et aviser le client par texto + courriel (sans prix).
 */
export const convertLead = action({ nom: "leads.convertLead", roles: ["ADMIN", "OFFICE"] }, () => async (user, leadId: string, opts?: {
    dateDebut?: string; // YYYY-MM-DD
    dateFin?: string;
    heureArrivee?: string; // HH:MM
    aviserClient?: boolean;
  }): Promise<ActionResult> => {

  // L2A-07 : date civile à midi UTC (convention de lib/projects/regenerer.ts) ; minuit UTC s'affichait la veille à Québec.
  const dateDebut = opts?.dateDebut ? new Date(`${opts.dateDebut}T12:00:00.000Z`) : null;
  const dateFinBrute = opts?.dateFin ? new Date(`${opts.dateFin}T12:00:00.000Z`) : null;
  const dateFin = dateFinBrute && dateDebut && dateFinBrute >= dateDebut ? dateFinBrute : dateDebut;
  const heureArrivee = /^\d{2}:\d{2}$/.test(opts?.heureArrivee ?? "") ? opts!.heureArrivee! : "07:00";
  const lead = await (await prismaOrg()).db.lead.findUnique({
    where: { id: leadId },
    include: {
      contacts: { orderBy: { ordre: "asc" } },
      quotes: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!lead) return { ok: false, error: "Lead introuvable" };

  // Module 16 : la signature en ligne a déjà créé le projet et son plan → on ne crée pas un 2e projet ; les dates
  // saisies ici confirment la date de début (tout le plan glisse), l'avis au client passe par l'approbation.
  // Plusieurs projets pour le même lead (plusieurs soumissions signées) : le plus récent.
  const dejaDemarre = await (await prismaOrg()).db.projectStart.findFirst({ where: { project: { leadId } }, orderBy: { genereLe: "desc" }, select: { projectId: true } });
  if (dejaDemarre) {
    let note: string | undefined = "Projet déjà créé à la signature de la soumission.";
    if (opts?.dateDebut) {
      const { changerDateDebut } = await import("@/lib/projects/regenerer");
      const r = await changerDateDebut(dejaDemarre.projectId, opts.dateDebut, { userId: user.id });
      note = r.ok ? `Projet déjà créé à la signature : date de début fixée au ${r.dateDebut}.${r.alertes.length ? ` ${r.alertes.join(" ")}` : ""}` : r.error;
      if (r.ok && opts.aviserClient) {
        const { demanderEnvoi } = await import("@/lib/projects/envoi-confirmation");
        await demanderEnvoi(dejaDemarre.projectId, "date", { userId: user.id, nom: user.name ?? user.email ?? "CRM" });
        note += " L'avis au client attend ton approbation (Réglages → Approbations).";
      }
    }
    await (await prismaOrg()).db.project.update({ where: { id: dejaDemarre.projectId }, data: { heureArrivee } });
    revalidatePath("/leads");
    revalidatePath("/projets");
    revalidatePath("/planification");
    return { ok: true, id: dejaDemarre.projectId, error: note };
  }

  const primary = lead.contacts[0];
  // Budget = sous-total de la dernière soumission (sans TPS/TVQ), sinon valeur estimée
  const latestQuote = lead.quotes[0];
  const budget = latestQuote && Number(latestQuote.sousTotal) > 0
    ? latestQuote.sousTotal
    : lead.valeurEstimee ?? undefined;
  let clientId = lead.clientId;
  // Client déjà servi qui revient (lot 5a) : même téléphone ou même courriel qu'UNE fiche client → on la reprend au lieu
  // d'en créer une 2e. Plusieurs fiches = doute : nouvelle fiche comme avant, et une note le dit.
  let doute: number | null = null;
  if (!clientId) {
    const { clientExistantPourLead } = await import("@/lib/clients/retrouver");
    const choix = await clientExistantPourLead(await getOrgId(), lead);
    if (choix.type === "unique") clientId = choix.clientId;
    else if (choix.type === "doute") doute = choix.clientIds.length;
  }
  if (!clientId) {
    const organizationId = await getOrgId();
    const client = await (await prismaOrg()).db.client.create({
      data: {
        organizationId,
        name: primary?.nom || lead.title,
        // Le client reprend le responsable du lead (docs/plan/17).
        assignedToId: lead.assignedToId ?? null,
        email: primary?.email ?? null,
        phone: primary?.telephone ?? null,
        address: lead.address,
        city: lead.city,
        postalCode: lead.postalCode,
        // Vidéothèque (phase 3 VID) : « pas de vidéos automatiques » sur le lead est repris par le client.
        videosAuto: lead.videosAuto,
        contacts: {
          create: lead.contacts.map((c, i) => ({
            organizationId,
            nom: c.nom,
            lien: c.lien,
            email: c.email,
            telephone: c.telephone,
            isPrimary: i === 0,
            ordre: i,
          })),
        },
      },
    });
    clientId = client.id;
    if (doute) {
      const { noteDoute } = await import("@/lib/clients/retrouver");
      await (await prismaOrg()).db.activity.create({ data: { organizationId, type: "NOTE", leadId, clientId, contenu: noteDoute(doute, "conversion") } });
    }
  }

  // Client déjà existant : un « non » posé sur le lead s'applique aussi au client (jamais l'inverse).
  if (!lead.videosAuto) await (await prismaOrg()).db.client.update({ where: { id: clientId }, data: { videosAuto: false } });

  const project = await (await prismaOrg()).db.project.create({
    data: {
      organizationId: await getOrgId(),
      name: lead.title,
      clientId,
      leadId,
      status: "PLANIFIE",
      budget,
      dateDebut,
      dateFin,
      heureArrivee,
      address: lead.address,
      city: lead.city,
      lat: lead.lat,
      lng: lead.lng,
      geofenceRayonM: lead.lat != null ? 150 : null,
      responsableId: lead.assignedToId ?? user.id,
      description: lead.description,
    },
  });

  // Reporter les soumissions faites au lead vers le client. Dans le PROJET : seulement celle(s) du projet — les
  // soumissions signées qui n'ont pas encore de projet, sinon la plus récente. Les autres (autre projet du même client,
  // brouillons, refusées) restent libres : signées plus tard, elles ouvrent leur propre projet.
  const db = (await prismaOrg()).db;
  await db.quote.updateMany({ where: { leadId }, data: { clientId } });
  const libres = await db.quote.findMany({ where: { leadId, projectId: null }, orderBy: { createdAt: "desc" }, select: { id: true, status: true } });
  const signees = libres.filter((q) => q.status === "ACCEPTE");
  const duProjet = signees.length ? signees : libres.filter((q) => q.status !== "REFUSE" && q.status !== "EXPIRE").slice(0, 1);
  if (duProjet.length) await db.quote.updateMany({ where: { id: { in: duProjet.map((q) => q.id) }, projectId: null }, data: { projectId: project.id } });
  // Fiches de mesures du lead : rattachées au client (elles suivront sa suppression) et au projet.
  await (await prismaOrg()).db.fichePiece.updateMany({ where: { leadId }, data: { clientId } });
  await (await prismaOrg()).db.fichePiece.updateMany({ where: { leadId, projectId: null }, data: { projectId: project.id } });

  // Module 16 — planification : le plan (tâches datées, liste d'achat, équipement, tâches administratives) est tiré
  // de la soumission acceptée par le service unique startProject. Sans soumission acceptée (ou fonction inactive),
  // le chantier garde une tâche à l'échéancier pour paraître au Gantt et au calendrier.
  let avisPlan: string | null = null;
  {
    const { demarrageActif, planifierSansSoumission } = await import("@/lib/projects/sans-soumission");
    const acceptee = (await demarrageActif())
      ? await (await prismaOrg()).db.quote.findFirst({ where: { projectId: project.id, status: "ACCEPTE" }, orderBy: { signedAt: "desc" }, select: { id: true } })
      : null;
    let genere = false;
    if (acceptee) {
      const { startProject } = await import("@/lib/projects/start");
      const r = await startProject(acceptee.id, { mode: "manuel", dateDebut: opts?.dateDebut ?? null, userId: user.id });
      genere = r.ok && (r.etat === "GENERE" || r.etat === "DEJA_GENERE");
      if (!r.ok) avisPlan = r.error;
      else if (r.etat === "OPTIONS_A_PRECISER") avisPlan = r.message;
    }
    if (!genere && dateDebut && dateFin) await planifierSansSoumission({ projectId: project.id, titre: lead.title, dateDebut, dateFin, assigneId: lead.assignedToId ?? user.id });
  }

  await (await prismaOrg()).db.lead.update({ where: { id: leadId }, data: { stage: "GAGNE", clientId } });
  // Converti en projet : plus aucun suivi automatique de soumission ni de réengagement (L'admin, 2026-11-17).
  await annulerSuivisRestants(leadId).catch((e) => journal.error("[leads] annulerSuivisRestants:", (e as Error).message));
  await annulerSuivisLead(leadId).catch((e) => journal.error("[leads] annulerSuivisLead:", (e as Error).message));
  await (await prismaOrg()).db.activity.create({
    data: {
      organizationId: await getOrgId(),
      type: "CONVERSION",
      contenu: `Lead converti en projet « ${project.name} ».`,
      leadId,
      clientId,
      projectId: project.id,
      userId: user.id,
    },
  });
  await recordAudit({
    entityType: "LEAD",
    entityId: leadId,
    action: "UPDATE",
    user,
    summary: `Converti en projet « ${project.name} »`,
  });
  await recordAudit({
    entityType: "PROJECT",
    entityId: project.id,
    action: "CREATE",
    user,
    summary: `Projet « ${project.name} » créé (conversion de lead)`,
  });

  // ── Aviser le client des dates planifiées (texto + courriel, JAMAIS de prix) ──
  const erreursAvis: string[] = [];
  if (opts?.aviserClient && dateDebut && dateFin) {
    const fmt = (d: Date) =>
      d.toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long" });
    const periode =
      dateFin.getTime() !== dateDebut.getTime()
        ? `du ${fmt(dateDebut)} au ${fmt(dateFin)}`
        : `le ${fmt(dateDebut)}`;
    const destNom = primary?.nom || lead.title;
    const prenom = destNom.split(" ")[0];
    const email = primary?.email ?? null;
    const phone = lead.phone ?? primary?.telephone ?? null;

    const { nom: entreprise } = await getIdentite();
    const smsBody =
      `Bonjour ${prenom}! Bonne nouvelle de ${entreprise} : vos travaux sont planifiés ${periode}.` +
      ` Notre équipe arrivera vers ${heureArrivee}.` +
      ` Si vous avez des questions ou si un ajustement est nécessaire, répondez simplement à ce message. 😊`;

    if (phone) {
      try {
        await sendSms({ id: lead.id, chatGuid: lead.chatGuid, phone }, smsBody, { categorie: "CLIENT_TRANSACTION", leadId: lead.id, source: "avis travaux planifiés (conversion)" });
        await (await prismaOrg()).db.leadMessage.create({
          data: { organizationId: await getOrgId(), leadId: lead.id, channel: "SMS", direction: "OUTBOUND", body: smsBody, aiGenerated: false },
        });
      } catch (e) {
        erreursAvis.push(`texto : ${(e as Error).message.slice(0, 120)}`);
      }
    } else {
      erreursAvis.push("aucun téléphone au dossier");
    }

    if (email) {
      try {
        await sendEmail({
          to: email,
          subject: `Vos travaux sont planifiés — ${entreprise}`,
          html:
            `<p>Bonjour ${destNom},</p>` +
            `<p>Bonne nouvelle : vos travaux sont planifiés <strong>${periode}</strong>. ` +
            `Notre équipe arrivera vers <strong>${heureArrivee}</strong>.</p>` +
            `<p>Si vous avez des questions ou si un ajustement est nécessaire, répondez simplement à ce courriel — ça nous fera plaisir d'en discuter.</p>` +
            `<p>Merci de votre confiance,<br/>L'équipe ${entreprise}</p>`,
          envoi: { categorie: "CLIENT_TRANSACTION", leadId: lead.id, source: "avis travaux planifiés (conversion)" },
        });
        await (await prismaOrg()).db.leadMessage.create({
          data: {
            organizationId: await getOrgId(),
            leadId: lead.id,
            channel: "EMAIL",
            direction: "OUTBOUND",
            body: `[Courriel] Travaux planifiés ${periode}, arrivée vers ${heureArrivee}.`,
            aiGenerated: false,
          },
        });
      } catch (e) {
        erreursAvis.push(`courriel : ${(e as Error).message.slice(0, 120)}`);
      }
    }
  }

  revalidatePath("/leads");
  revalidatePath("/projets");
  revalidatePath("/planification");
  return {
    ok: true,
    id: project.id,
    error: [erreursAvis.length ? `Projet créé, mais avis client incomplet — ${erreursAvis.join(" · ")}` : null, avisPlan].filter(Boolean).join(" ") || undefined,
  };
});

// ── Réglages rapides de la fiche lead (docs/plan/17) ────────────────────────────────────────────

/** Responsable du lead, d'un clic. null = personne. */
export const setLeadResponsable = action({ nom: "leads.setLeadResponsable", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, userId: string | null): Promise<ActionResult> => {
  const db = (await prismaOrg()).db;
  const avant = await db.lead.findUnique({ where: { id }, select: { assignedToId: true, assignedTo: { select: { name: true } } } });
  if (!avant) return { ok: false, error: "Lead introuvable" };
  const cible = userId ? await membreActif(userId) : null;
  if (userId && !cible) return { ok: false, error: "Collègue introuvable ou inactif." };
  if (avant.assignedToId === (cible?.id ?? null)) return { ok: true };
  await db.lead.update({ where: { id }, data: { assignedToId: cible?.id ?? null } });
  if (cible) await suiviSuitResponsable({ leadId: id }, cible.id);
  const resume = `Responsable : ${avant.assignedTo?.name ?? "personne"} → ${cible?.name ?? "personne"}`;
  await noterReglage({ leadId: id }, user.id, resume);
  await recordAudit({ entityType: "LEAD", entityId: id, action: "UPDATE", user, summary: resume });
  revalidatePath(`/leads/${id}`);
  revalidatePath("/clients");
  return { ok: true };
});

/** Prochain suivi du lead : UNE tâche « 📞 Suivi lead » au responsable (créée, déplacée ou marquée faite). */
export const setLeadSuivi = action({ nom: "leads.setLeadSuivi", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, le: string | null, note: string | null = null): Promise<ActionResult> => {
  const date = le ? new Date(le) : null;
  if (date && Number.isNaN(date.getTime())) return { ok: false, error: "Date invalide" };
  const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id }, select: { title: true, assignedToId: true } });
  if (!lead) return { ok: false, error: "Lead introuvable" };
  const texte = date ? (note ?? "").trim().slice(0, 300) || null : null;
  await fixerSuiviTache({ cible: { leadId: id }, date, description: `${lead.title}${texte ? ` — ${texte}` : ""}`, pour: lead.assignedToId ?? user.id, createdById: user.id });
  await noterReglage({ leadId: id }, user.id, date ? `Prochain suivi : ${formatJourQuebec(date)}${texte ? ` (${texte})` : ""}` : "Prochain suivi retiré");
  revalidatePath(`/leads/${id}`);
  revalidatePath("/taches");
  return { ok: true };
});
