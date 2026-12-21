/**
 * Désabonnements par NUMÉRO et par ADRESSE (L1-01, table DesabonnementContact) — écriture et lecture. Module sans
 * "use server" : l'appelant a déjà vérifié l'utilisateur (MCP, action) ou tourne dans un webhook / job.
 *
 *  - STOP par texto : `desabonnerNumero` → une ligne SMS (10 derniers chiffres), optOut sur TOUS les leads de
 *    l'organisation qui ont ce numéro (téléphone, chatGuid ou contact), relances automatiques annulées (texto ET
 *    courriel : D-L1-a, choix prudent) ; les rappels de RDV restent (ils passent au courriel, question 6 du plan).
 *  - START : `reabonner("SMS", …)` → la ligne est retirée (retireLe), optOut levé, OPT_OUT → HANDOFF (un humain reprend,
 *    rien ne repart tout seul).
 *  - Numéros internes (L'admin, équipe : lib/notify-admin.ts#estContactInterne) : jamais inscrits.
 */
import { prisma, sqlOrg } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { adressesDe, dixChiffres, masquer } from "./garde";

export type CanalDesabonnement = "SMS" | "COURRIEL";

/** Jobs automatiques annulés par un STOP : relances de lead / soumission, texto différé, texto planifié. */
export const JOBS_ANNULES_PAR_STOP = ["SUIVI_LEAD", "SUIVI_SOUMISSION", "SEND_SMS", "ENVOI_PLANIFIE"] as const;

export interface OrigineDesabonnement {
  /** « mot : stop », « Twilio 21610 », « demande verbale (MCP) », « reprise Lead.optOut »… */
  source: string;
  motRecu?: string | null;
  leadId?: string | null;
  clientId?: string | null;
  creeParId?: string | null;
}

async function db(orgId: string) {
  return prismaPourOrg(prisma, orgId);
}

/** Leads de l'organisation dont le téléphone, le chatGuid ou un contact a ces 10 chiffres (même règle que sms-entrant). */
export async function leadsDuNumero(orgId: string, dix: string): Promise<string[]> {
  const lignes = await sqlOrg(orgId).$queryRaw<{ id: string }[]>`
    SELECT DISTINCT l.id FROM "Lead" l
    LEFT JOIN "Contact" c ON c."leadId" = l.id AND c."organizationId" = l."organizationId"
    WHERE l."organizationId" = ${orgId}
      AND (right(regexp_replace(coalesce(l."chatGuid", ''), '\\D', '', 'g'), 10) = ${dix}
       OR right(regexp_replace(coalesce(l.phone, ''), '\\D', '', 'g'), 10) = ${dix}
       OR right(regexp_replace(coalesce(c.telephone, ''), '\\D', '', 'g'), 10) = ${dix})`;
  return lignes.map((l) => l.id);
}

async function estInterne(tel: string | null, courriel: string | null): Promise<boolean> {
  try {
    const { estContactInterne } = await import("@/lib/notify-admin");
    return estContactInterne(tel, courriel);
  } catch {
    return false;
  }
}

/** Crée la ligne, ou la réactive si elle avait été retirée (la date redevient celle du nouveau désabonnement). */
async function inscrire(orgId: string, canal: CanalDesabonnement, valeur: string, o: OrigineDesabonnement): Promise<"cree" | "reactive" | "deja"> {
  const d = await db(orgId);
  const existante = await d.desabonnementContact.findUnique({
    where: { organizationId_canal_valeur: { organizationId: orgId, canal, valeur } },
    select: { id: true, retireLe: true },
  });
  if (existante && !existante.retireLe) return "deja";
  const donnees = {
    source: o.source.slice(0, 200),
    motRecu: o.motRecu?.slice(0, 200) ?? null,
    leadId: o.leadId ?? null,
    clientId: o.clientId ?? null,
    creeParId: o.creeParId ?? null,
  };
  if (existante) {
    await d.desabonnementContact.update({
      where: { id: existante.id },
      data: { ...donnees, createdAt: new Date(), retireLe: null, retireParId: null },
    });
    return "reactive";
  }
  try {
    await d.desabonnementContact.create({ data: { organizationId: orgId, canal, valeur, ...donnees } });
    return "cree";
  } catch (e) {
    // Course entre deux webhooks : l'autre a créé la ligne.
    if ((e as { code?: string })?.code === "P2002") return "deja";
    throw e;
  }
}

/** Annule les envois automatiques en attente de ces leads (textos planifiés seulement pour ENVOI_PLANIFIE). */
export async function annulerEnvoisAutomatiques(orgId: string, leadIds: string[]): Promise<number> {
  if (!leadIds.length) return 0;
  const d = await db(orgId);
  const jobs = await d.scheduledJob.findMany({
    where: {
      type: { in: [...JOBS_ANNULES_PAR_STOP] },
      status: "PENDING",
      OR: leadIds.map((id) => ({ payload: { path: ["leadId"], equals: id } })),
    },
    select: { id: true, type: true, payload: true },
  });
  const ids = jobs
    .filter((j) => j.type !== "ENVOI_PLANIFIE" || (j.payload as { canal?: string } | null)?.canal === "SMS")
    .map((j) => j.id);
  if (!ids.length) return 0;
  const r = await d.scheduledJob.updateMany({ where: { id: { in: ids }, status: "PENDING" }, data: { status: "CANCELLED" } });
  return r.count;
}

export interface ResultatDesabonnement {
  /** « interne » : numéro de l'équipe, rien n'est inscrit. */
  issue: "cree" | "reactive" | "deja" | "interne" | "invalide";
  leadIds: string[];
  jobsAnnules: number;
}

/**
 * STOP (ou demande verbale) pour un NUMÉRO : ligne SMS + optOut sur tous les leads du numéro + envois automatiques
 * annulés. Organisation active (getOrgId).
 */
export async function desabonnerNumero(numero: string, o: OrigineDesabonnement): Promise<ResultatDesabonnement> {
  const dix = dixChiffres(numero);
  if (!dix) return { issue: "invalide", leadIds: [], jobsAnnules: 0 };
  if (await estInterne(dix, null)) {
    journal.warn(`[desabonnement] numéro interne ${masquer("SMS", dix)} : rien n'est inscrit (${o.source})`);
    return { issue: "interne", leadIds: [], jobsAnnules: 0 };
  }
  const orgId = await getOrgId();
  const issue = await inscrire(orgId, "SMS", dix, o);
  const leadIds = [...new Set([...(o.leadId ? [o.leadId] : []), ...(await leadsDuNumero(orgId, dix))])];
  if (leadIds.length) {
    await (await db(orgId)).lead.updateMany({ where: { id: { in: leadIds }, optOut: false }, data: { optOut: true, engagementStatus: "OPT_OUT" } });
  }
  const jobsAnnules = await annulerEnvoisAutomatiques(orgId, leadIds);
  journal.info(`[desabonnement] SMS ${masquer("SMS", dix)} ${issue} (${o.source}) : ${leadIds.length} lead(s), ${jobsAnnules} envoi(s) annulé(s)`);
  return { issue, leadIds, jobsAnnules };
}

/** Désabonnement d'une ADRESSE courriel (demande verbale, lien de désabonnement). */
export async function desabonnerAdresse(adresse: string, o: OrigineDesabonnement): Promise<ResultatDesabonnement> {
  const a = adressesDe(adresse)[0];
  if (!a) return { issue: "invalide", leadIds: [], jobsAnnules: 0 };
  if (await estInterne(null, a)) return { issue: "interne", leadIds: [], jobsAnnules: 0 };
  const issue = await inscrire(await getOrgId(), "COURRIEL", a, o);
  journal.info(`[desabonnement] COURRIEL ${masquer("COURRIEL", a)} ${issue} (${o.source})`);
  return { issue, leadIds: [], jobsAnnules: 0 };
}

export interface ResultatReabonnement {
  ligneRetiree: boolean;
  leadsReabonnes: number;
}

/**
 * Réabonnement (START, ou ADMIN par le MCP avec approbation) : la ligne est retirée (gardée pour l'historique).
 * SMS : optOut levé sur les leads du numéro ; OPT_OUT → HANDOFF (aucun envoi automatique ne repart tout seul).
 */
export async function reabonner(canal: CanalDesabonnement, valeur: string, o: { source: string; parId?: string | null }): Promise<ResultatReabonnement> {
  const v = canal === "SMS" ? dixChiffres(valeur) : adressesDe(valeur)[0];
  if (!v) return { ligneRetiree: false, leadsReabonnes: 0 };
  const orgId = await getOrgId();
  const d = await db(orgId);
  const r = await d.desabonnementContact.updateMany({
    where: { canal, valeur: v, retireLe: null },
    data: { retireLe: new Date(), retireParId: o.parId ?? null },
  });
  let leadsReabonnes = 0;
  if (canal === "SMS") {
    const ids = await leadsDuNumero(orgId, v);
    if (ids.length) {
      await d.lead.updateMany({ where: { id: { in: ids }, engagementStatus: "OPT_OUT" }, data: { engagementStatus: "HANDOFF" } });
      leadsReabonnes = (await d.lead.updateMany({ where: { id: { in: ids }, optOut: true }, data: { optOut: false } })).count;
    }
  }
  journal.info(`[desabonnement] réabonnement ${canal} ${masquer(canal, v)} (${o.source}) : ligne ${r.count ? "retirée" : "absente"}, ${leadsReabonnes} lead(s)`);
  return { ligneRetiree: r.count > 0, leadsReabonnes };
}

export interface DesabonnementLu {
  id: string;
  canal: CanalDesabonnement;
  /** Masquée : 4 derniers chiffres, ou 1re lettre de l'adresse. */
  valeur: string;
  source: string;
  motRecu: string | null;
  le: Date;
  leadId: string | null;
  clientId: string | null;
  retireLe: Date | null;
}

/** Liste (organisation active), plus récents d'abord. */
export async function listerDesabonnements(o: { canal?: CanalDesabonnement; inclureRetires?: boolean; limite?: number } = {}): Promise<DesabonnementLu[]> {
  const d = await db(await getOrgId());
  const lignes = await d.desabonnementContact.findMany({
    where: { ...(o.canal ? { canal: o.canal } : {}), ...(o.inclureRetires ? {} : { retireLe: null }) },
    orderBy: { createdAt: "desc" },
    take: Math.min(500, Math.max(1, o.limite ?? 100)),
  });
  return lignes.map((l) => ({
    id: l.id,
    canal: l.canal as CanalDesabonnement,
    valeur: masquer(l.canal as CanalDesabonnement, l.valeur),
    source: l.source,
    motRecu: l.motRecu,
    le: l.createdAt,
    leadId: l.leadId,
    clientId: l.clientId,
    retireLe: l.retireLe,
  }));
}

/** Un numéro / une adresse est-il désabonné (organisation active) ? */
export async function estDesabonne(canal: CanalDesabonnement, valeur: string): Promise<boolean> {
  const v = canal === "SMS" ? dixChiffres(valeur) : adressesDe(valeur)[0];
  if (!v) return false;
  const d = await db(await getOrgId());
  return !!(await d.desabonnementContact.findFirst({ where: { canal, valeur: v, retireLe: null }, select: { id: true } }));
}
