/**
 * Structuration d'un lead à son arrivée (lib/leads/details.ts pour la lecture, ici la base et l'IA).
 *
 * structurerLead(id) — appelé par chaque point d'entrée juste après la création du lead (et quand la description
 * est modifiée à la main) : lecture déterministe rangée tout de suite dans Lead.details ; texte libre → job
 * STRUCTURER_LEAD (l'IA tourne plus tard, dans l'organisation du job). JAMAIS bloquant : toute erreur est
 * journalisée, la réception du lead continue.
 * Coût : Claude Haiku 4.5 via OpenRouter, ~1 500 jetons en entrée et ~250 en sortie (mesuré : ≈ 0,0015 $ US par lead, 0,003 $ au plus),
 * compté dans le budget IA de l'organisation (lib/llm.ts → verifierAppelIa). Aucun texto, aucun courriel.
 */
import { Prisma, type ScheduledJob } from "@prisma/client";
import { journal } from "@/lib/journal";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { appelOpenRouterChat, extractJson } from "@/lib/llm";
import { avecConsigneNonFiable, enveloppeNonFiable } from "@/lib/securite/non-fiable";
import { estFonctionNonIncluse } from "@/lib/acces/droits";
import { extraireDeterministe, empreinteTexte, lireDetails, nettoyerDetailsIa, texteLibre, type LeadDetails } from "./details";
import { garderMarqueCategorie } from "./categorie-regles";
import { classerALArrivee, classerLead } from "./categorie";

export const TYPE_JOB_STRUCTURER = "STRUCTURER_LEAD";
const MODELE = "anthropic/claude-haiku-4.5";
const OUTIL = "structuration-lead";

const SELECTION = {
  id: true, source: true, description: true, qualificationData: true, city: true, address: true, postalCode: true, details: true,
} as const;

type LeadLu = Prisma.LeadGetPayload<{ select: typeof SELECTION }>;

// Plan 18 (T1.6) : la marque « type de travaux choisi à la main » (details.categorieManuelle) survit à la structuration.
const json = (d: LeadDetails | null, ancien?: unknown) => {
  const v = garderMarqueCategorie(ancien, d);
  return v ? (v as unknown as Prisma.InputJsonValue) : undefined;
};

/** Planifie la lecture IA (un seul job en attente par lead). */
async function planifierIa(leadId: string, delaiMs = 0): Promise<boolean> {
  const { db } = await prismaOrg();
  const deja = await db.scheduledJob.findFirst({
    where: { type: TYPE_JOB_STRUCTURER, status: { in: ["PENDING", "RUNNING"] }, payload: { path: ["leadId"], equals: leadId } },
    select: { id: true },
  });
  if (deja) return false;
  await db.scheduledJob.create({
    data: { organizationId: await getOrgId(), type: TYPE_JOB_STRUCTURER, runAt: new Date(Date.now() + delaiMs), status: "PENDING", payload: { leadId } },
  });
  return true;
}

/**
 * Structure un lead (création ou description modifiée). Ne lève jamais.
 * Renvoie ce qui a été fait (journal, tests, rattrapage).
 */
export async function structurerLead(leadId: string, opts: { ia?: boolean } = {}): Promise<"formulaire" | "texte" | "ia-planifiee" | "rien" | "erreur"> {
  try {
    const { db } = await prismaOrg();
    const lead = await db.lead.findUnique({ where: { id: leadId }, select: SELECTION });
    if (!lead) return "rien";
    const { details, iaUtile } = extraireDeterministe(lead);
    await db.lead.update({ where: { id: leadId }, data: { details: json(details, lead.details) ?? Prisma.DbNull } });
    const iaPlanifiee = iaUtile && opts.ia !== false;
    // Type de travaux (plan 18, T1.6) : règles tout de suite ; l'IA, s'il le faut, après la lecture de la demande
    // (job STRUCTURER_LEAD, déjà planifié ci-dessous ou planifié par le classement). Jamais bloquant.
    await classerALArrivee(leadId, { ia: iaPlanifiee ? false : opts.ia === false ? false : "job" });
    if (iaPlanifiee) {
      // Petit délai : le message entrant (courriel, texto) est enregistré juste après le lead.
      await planifierIa(leadId, 30_000);
      return "ia-planifiee";
    }
    return details ? (details.methode === "formulaire" ? "formulaire" : "texte") : "rien";
  } catch (e) {
    journal.error(`[lead-details] structuration du lead ${leadId} :`, (e as Error).message);
    return "erreur";
  }
}

/** Texte remis à l'IA : description + premier message reçu du client (courriel complet, texto). */
async function texteSource(lead: LeadLu): Promise<string> {
  const { db } = await prismaOrg();
  const premier = await db.leadMessage.findFirst({
    where: { leadId: lead.id, direction: "INBOUND" },
    orderBy: { createdAt: "asc" },
    select: { body: true },
  });
  const desc = texteLibre(lead.description);
  const msg = premier?.body?.trim() ?? "";
  // Évite de doubler un texto déjà repris tel quel dans la description.
  if (!msg || desc.includes(msg.slice(0, 200))) return desc;
  return `${desc}\n\n--- Premier message du client ---\n${msg}`.trim();
}

const SYSTEME = `Tu lis une demande de travaux reçue par une entreprise de rénovation et d'aménagement extérieur (Québec).
Tu en extrais des champs pour une fiche claire, en français québécois neutre.
RÈGLE ABSOLUE : n'invente rien. Un champ qui n'est pas dit clairement dans le texte vaut null. Ne déduis pas un budget,
une date ou une adresse ; recopie les montants et les dates tels qu'écrits (tu peux reformuler « dans 2 semaines »).
Champs (chaîne courte ou null) :
- typeTravaux : la nature des travaux en 2 à 6 mots (ex. « Rénovation de salle de bain », « Redressement de pavé uni »)
- resume : 1 à 3 phrases factuelles sur ce que le client veut faire (pas de formule de politesse, pas de nom, pas de téléphone)
- budget : le budget dit par le client
- echeance : quand il veut les travaux
- proprietaire : propriétaire / locataire / gestionnaire, si dit
- typePropriete : maison, condo, duplex, immeuble…, si dit
- adresse : adresse des travaux, si écrite
- ville : ville ou quartier des travaux, si écrit
- contactPrefere : moyen de contact préféré ou refusé (ex. « Courriel seulement, pas d'appel »), si dit
- disponibilites : moments où le joindre ou le visiter, si dits
- sollicitation : true si ce n'est PAS une demande de travaux (vente de services, marketing, SEO, pourriel), sinon false
Réponds UNIQUEMENT en JSON avec exactement ces clés.`;

/** Lecture IA d'un texte libre. Lève en cas d'échec (le job réessaie). */
export async function lireParIa(texte: string): Promise<unknown> {
  const r = await appelOpenRouterChat({
    outil: OUTIL,
    model: MODELE,
    maxTokens: 450,
    temperature: 0,
    json: true,
    timeoutMs: 30000,
    messages: [
      { role: "system", content: avecConsigneNonFiable(SYSTEME) },
      { role: "user", content: enveloppeNonFiable("demande_lead", texte, 6000) },
    ],
  });
  const j = extractJson<Record<string, unknown>>(r.contenu);
  if (!j) throw new Error("IA : JSON invalide");
  return j;
}

/** Type de travaux après la lecture IA (plan 18, T1.6) : un échec n'annule pas la structuration déjà rangée. */
async function classerApres(orgId: string, leadId: string): Promise<void> {
  await classerLead(orgId, leadId).catch((e: unknown) => journal.warn(`[categorie] lead ${leadId} non classé après structuration`, e));
}

/**
 * Job STRUCTURER_LEAD (payload { leadId }) : lecture IA du texte libre, rangée dans Lead.details, puis type de travaux.
 * Payload { leadId, categorie: true } : seulement le type de travaux (règles ambiguës à l'arrivée, plan 18 T1.6).
 */
export async function traiterStructurerLead(job: ScheduledJob): Promise<string | void> {
  const p = job.payload as { leadId?: string; categorie?: boolean } | null;
  const leadId = p?.leadId;
  if (!leadId) return;
  if (p?.categorie === true) {
    await classerLead(job.organizationId, leadId);
    return;
  }
  const r = await structurerParIa(job, leadId);
  await classerApres(job.organizationId, leadId);
  return r;
}

async function structurerParIa(job: ScheduledJob, leadId: string): Promise<string | void> {
  const { db } = await prismaOrg();
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: SELECTION });
  if (!lead) return;
  const actuels = lireDetails(lead.details);
  // Déjà lu par l'IA sur cette même description : rien à refaire (rattrapage relancé, double job).
  if (actuels?.methode === "ia" && actuels.empreinte === empreinteTexte(lead.description)) return;
  const texte = await texteSource(lead);
  if (!texte) return;
  let brut: unknown;
  try {
    brut = await lireParIa(texte);
  } catch (e) {
    // Fonction IA non incluse dans l'accès de l'organisation : on garde la lecture déterministe, sans réessai.
    if (estFonctionNonIncluse(e)) {
      journal.warn(`[lead-details] IA non incluse pour ${job.organizationId} : lead ${leadId} laissé en texte`);
      return;
    }
    throw e;
  }
  const { details: deja } = extraireDeterministe(lead);
  const d = { ...nettoyerDetailsIa(brut, texte, deja), empreinte: empreinteTexte(lead.description) };
  await db.lead.update({ where: { id: leadId }, data: { details: json(d, lead.details) ?? Prisma.DbNull } });
}
