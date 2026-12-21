/**
 * Soumission → signature (2026-12-02) : soumissions envoyées pas encore signées, classées par ce qu'il faut faire, et
 * tâches d'APPEL pour l'équipe (jamais de message automatique en plus des relances J+2 / J+5 / J+10 existantes).
 *  - CHAUDE : ouverte au moins 2 fois, dernière ouverture il y a 7 jours ou moins → le client hésite, l'appeler ;
 *  - PAS_OUVERTE : envoyée il y a 3 jours ou plus et jamais ouverte → vérifier qu'il l'a reçue ;
 *  - DECISION : envoyée il y a 14 jours ou plus, relances automatiques finies → obtenir une décision (sinon Plus tard
 *    ou Perdu avec la raison).
 * Ouvertures comptées depuis le 2026-11-23 seulement (lib/soumission-vues.ts) : avant, « jamais ouverte » ne veut rien dire.
 */
import { creerTacheSuiviLead } from "@/lib/leads/tache-suivi";
import type { LeadStage } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesDe } from "@/lib/reglages";
import { journal } from "@/lib/journal";

export type Motif = "CHAUDE" | "PAS_OUVERTE" | "DECISION";
export const LIBELLE_MOTIF: Record<Motif, string> = { CHAUDE: "À appeler : ouverte plusieurs fois", PAS_OUVERTE: "Jamais ouverte", DECISION: "Décision à obtenir" };
export const DEBUT_COMPTE_VUES = new Date("2026-11-23T00:00:00Z");
export const PREFIXE = "✍️ ";
const JOUR = 86_400_000;

/** Étapes où l'équipe a déjà la main (pause, correction) : listées, mais aucune tâche ajoutée. */
const ETAPES_SANS_TACHE: LeadStage[] = ["PAS_SUR", "PLUS_TARD", "A_RELANCER", "CORRECTION_SOUMISSION"];
const ETAPES_EXCLUES: LeadStage[] = ["PERDU", "GAGNE", "EN_COURS", "FINI"];

export interface EntreeClassement { envoyeeLe: Date | null; vues: number; derniereVue: Date | null }

/** Motif d'une soumission (code pur, testé). */
export function classer(s: EntreeClassement, maintenant = new Date()): Motif | null {
  const jours = s.envoyeeLe ? (maintenant.getTime() - s.envoyeeLe.getTime()) / JOUR : null;
  if (s.vues >= 2 && s.derniereVue && maintenant.getTime() - s.derniereVue.getTime() <= 7 * JOUR) return "CHAUDE";
  if (jours !== null && jours >= 14) return "DECISION";
  if (s.vues === 0 && jours !== null && jours >= 3 && s.envoyeeLe! >= DEBUT_COMPTE_VUES) return "PAS_OUVERTE";
  return null;
}

export const ORDRE_MOTIF: Record<Motif | "AUCUN", number> = { CHAUDE: 0, PAS_OUVERTE: 1, DECISION: 2, AUCUN: 3 };

export interface SoumissionASigner {
  quoteId: string; numero: string; titre: string | null; total: number;
  /** null : soumission d'un client sans lead (client déjà servi, nouveau projet) ; `lead` porte alors le nom du client. */
  leadId: string | null; lead: string; etape: LeadStage | null; telephone: string | null; clientId: string | null;
  envoyeeLe: string | null; jours: number | null; vues: number; derniereVue: string | null;
  relancesFaites: number; prochaineRelance: string | null; motif: Motif | null; sansTache: boolean;
}

/**
 * Filtre des soumissions à signer (code pur, testé). L2A-31 : aussi celles d'un client SANS lead (2e soumission d'un client
 * déjà servi, nouveau projet) et celles déjà rattachées à un projet : une soumission envoyée non signée reste à suivre.
 */
export function filtreASigner() {
  return {
    status: "ENVOYE" as const,
    signedAt: null,
    OR: [
      { leadId: { not: null }, lead: { archivedAt: null, optOut: false, stage: { notIn: ETAPES_EXCLUES } } },
      { leadId: null, clientId: { not: null } },
    ],
  };
}

/** Soumissions ENVOYÉES non signées dont le lead est encore en jeu (pas perdu, pas archivé, pas désabonné), ou d'un client sans lead. */
export async function soumissionsASigner(maintenant = new Date()): Promise<SoumissionASigner[]> {
  const { db } = await prismaOrg();
  const quotes = await db.quote.findMany({
    where: filtreASigner(),
    select: { id: true, numero: true, titre: true, total: true, clientId: true, lead: { select: { id: true, title: true, stage: true, phone: true } }, client: { select: { name: true, phone: true } } },
    take: 500,
  });
  if (!quotes.length) return [];
  const ids = quotes.map((q) => q.id);
  const [envois, vues, jobs] = await Promise.all([
    db.soumission.findMany({ where: { quoteId: { in: ids } }, select: { quoteId: true, envoyeeAt: true } }),
    db.vueSoumission.groupBy({ by: ["quoteId"], where: { quoteId: { in: ids } }, _count: true, _max: { createdAt: true } }),
    db.scheduledJob.findMany({ where: { type: "SUIVI_SOUMISSION", status: { in: ["DONE", "PENDING"] }, runAt: { gte: new Date(maintenant.getTime() - 120 * JOUR) } }, select: { status: true, runAt: true, payload: true }, take: 3000 }),
  ]);
  const envoi = new Map(envois.map((e) => [e.quoteId, e.envoyeeAt]));
  const vue = new Map(vues.map((v) => [v.quoteId, { n: v._count, der: v._max.createdAt }]));
  return quotes.map((q) => {
    const lead = q.lead;
    const env = envoi.get(q.id) ?? null;
    const v = vue.get(q.id);
    const sesJobs = lead ? jobs.filter((j) => { const p = j.payload as { leadId?: string; quoteId?: string } | null; return p?.leadId === lead.id && (!p.quoteId || p.quoteId === q.id); }) : [];
    const prochaine = sesJobs.filter((j) => j.status === "PENDING").sort((a, b) => a.runAt.getTime() - b.runAt.getTime())[0];
    const motif = classer({ envoyeeLe: env, vues: v?.n ?? 0, derniereVue: v?.der ?? null }, maintenant);
    return {
      quoteId: q.id, numero: q.numero, titre: q.titre, total: Number(q.total), leadId: lead?.id ?? null, lead: lead?.title ?? q.client?.name ?? q.numero, etape: lead?.stage ?? null, telephone: lead?.phone ?? q.client?.phone ?? null, clientId: q.clientId,
      envoyeeLe: env?.toISOString() ?? null, jours: env ? Math.floor((maintenant.getTime() - env.getTime()) / JOUR) : null,
      vues: v?.n ?? 0, derniereVue: v?.der?.toISOString() ?? null,
      relancesFaites: sesJobs.filter((j) => j.status === "DONE").length, prochaineRelance: prochaine?.runAt.toISOString() ?? null,
      motif, sansTache: !!lead && ETAPES_SANS_TACHE.includes(lead.stage),
    };
  }).sort((a, b) => ORDRE_MOTIF[a.motif ?? "AUCUN"] - ORDRE_MOTIF[b.motif ?? "AUCUN"] || (b.derniereVue ?? "").localeCompare(a.derniereVue ?? "") || (b.jours ?? 0) - (a.jours ?? 0));
}

function texteTache(s: SoumissionASigner): { titre: string; description: string } {
  const qui = s.lead;
  if (s.motif === "CHAUDE") return { titre: `${PREFIXE}Appeler ${qui} : a ouvert sa soumission ${s.vues} fois`, description: `${s.numero} ouverte ${s.vues} fois, sans signature. Le client hésite ou a des questions : un appel maintenant fait souvent la différence.` };
  if (s.motif === "PAS_OUVERTE") return { titre: `${PREFIXE}${qui} n'a pas ouvert sa soumission`, description: `${s.numero} envoyée il y a ${s.jours} jours, jamais ouverte. Appeler pour vérifier qu'il l'a bien reçue (courriel indésirable, mauvais courriel ?).` };
  return { titre: `${PREFIXE}Obtenir une décision : ${qui}`, description: `${s.numero} envoyée il y a ${s.jours} jours, relances automatiques terminées. Appeler ; sinon passer le lead à « Plus tard » ou « Perdu » avec la raison.` };
}

/** Crée la tâche d'appel d'une soumission pour ce motif, une seule fois. Rend true si créée. */
async function tacheSiAbsente(orgId: string, s: SoumissionASigner, maintenant: Date): Promise<boolean> {
  if (!s.motif || s.sansTache) return false;
  const r = reglagesDe(orgId);
  if (!(await r.creerSiAbsent(`signature:tache:${s.quoteId}:${s.motif}`, maintenant.toISOString()))) return false;
  const t = texteTache(s);
  // Client sans lead (L2A-31) : la tâche d'appel se rattache au client. Ce n'est pas une relance d'ancien client : c'est
  // une soumission en cours, envoyée et pas encore signée.
  if (!s.leadId) {
    if (!s.clientId) return false;
    const { db } = await prismaOrg();
    await db.todo.create({ data: { organizationId: orgId, titre: t.titre.slice(0, 200), description: `${t.description}\nListe : /devis/a-signer`, priorite: s.motif === "CHAUDE" ? "HAUTE" : "NORMALE", statut: "A_FAIRE", echeance: maintenant, clientId: s.clientId, origine: "SIGNATURE", sourceRef: s.quoteId } });
    return true;
  }
  await creerTacheSuiviLead({ organizationId: orgId, titre: t.titre.slice(0, 200), description: `${t.description}\nListe : /devis/a-signer`, priorite: s.motif === "CHAUDE" ? "HAUTE" : "NORMALE", statut: "A_FAIRE", echeance: maintenant, leadId: s.leadId, origine: "SIGNATURE", sourceRef: s.quoteId });
  return true;
}

/**
 * Passage du worker (toutes les 30 s, travail réel une fois par heure) : crée les tâches d'appel et ferme celles dont la
 * soumission n'est plus en jeu (signée, refusée, lead perdu ou converti).
 */
export async function suiviSignatures(orgId: string, maintenant = new Date()): Promise<number> {
  const r = reglagesDe(orgId);
  const heure = maintenant.toISOString().slice(0, 13);
  if ((await r.lire("signature:passage")) === heure) return 0;
  await r.ecrire("signature:passage", heure);
  const liste = await soumissionsASigner(maintenant);
  let n = 0;
  for (const s of liste) {
    try { if (await tacheSiAbsente(orgId, s, maintenant)) n++; } catch (e) { journal.error("[signature] tâche :", (e as Error).message); }
  }
  const { db } = await prismaOrg();
  const enJeu = new Set(liste.map((s) => s.quoteId));
  const ouvertes = await db.todo.findMany({ where: { origine: "SIGNATURE", statut: { not: "FAIT" } }, select: { id: true, sourceRef: true } });
  const aFermer = ouvertes.filter((t) => !t.sourceRef || !enJeu.has(t.sourceRef)).map((t) => t.id);
  if (aFermer.length) await db.todo.updateMany({ where: { id: { in: aFermer } }, data: { statut: "FAIT" } });
  return n;
}

/** Appelé à chaque ouverture du lien par le client (au mieux) : 2e ouverture → tâche « appeler » tout de suite. */
export async function surOuvertureSoumission(orgId: string, quoteId: string, maintenant = new Date()): Promise<void> {
  const s = (await soumissionsASigner(maintenant)).find((x) => x.quoteId === quoteId);
  if (s?.motif === "CHAUDE") await tacheSiAbsente(orgId, s, maintenant);
}

/** Vieilles soumissions encore « envoyées » dont le lead est perdu : à classer « refusées » (ménage des chiffres). */
export async function soumissionsDeLeadsPerdus() {
  const { db } = await prismaOrg();
  return db.quote.findMany({ where: { status: "ENVOYE", projectId: null, lead: { stage: "PERDU" } }, select: { id: true, numero: true, lead: { select: { id: true, title: true } } }, orderBy: { numero: "asc" }, take: 500 });
}
