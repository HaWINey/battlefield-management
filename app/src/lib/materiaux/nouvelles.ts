/**
 * « Donner des nouvelles au client » (parcours matériaux, lot 5) : courriel ordinaire signé « Exemple », sans prix
 * (nouvelles-courriel.ts), envoyé sur demande (bouton ou MCP, jamais automatiquement).
 *  - Désabonné (lead.optOut, client.emailOptOut) : refusé. Courriel seulement (un canal à la fois).
 *  - Rien après 20 h ni avant 8 h (heure de Québec) : l'envoi est alors planifié à 8 h (job NOUVELLES_CLIENT).
 *  - Rappel : une tâche « Donner des nouvelles à X » dans À faire, UNE fois par dossier, quand la soumission n'est pas
 *    envoyée 3 jours ouvrables après les mesures ou l'avis du client (vérifié une fois par jour, rappelsNouvelles).
 * Sans contrôle de rôle : les appelants (actions, MCP, jobs) le font.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { getIdentite } from "@/lib/organisation/parametres";
import { reglagesDe } from "@/lib/reglages";
import { sendEmail } from "@/lib/gmail";
import { estEnvoiRefuse } from "@/lib/envoi/erreurs";
import { ignorerErreur, journal } from "@/lib/journal";
import { heureQuebec, jourQuebecA } from "@/lib/heures-silence";
import { cleJour } from "@/lib/pap/stats";
import { ErreurNouvelles, FENETRE_RAPPEL_JOURS, aRappeler, courrielNouvelles } from "./nouvelles-courriel";

export { ErreurNouvelles } from "./nouvelles-courriel";

export const TYPE_JOB_NOUVELLES = "NOUVELLES_CLIENT";
export const HEURE_DEBUT = 8;
export const HEURE_FIN = 20;
const FENETRE_JOURS = FENETRE_RAPPEL_JOURS;
const PREFIXE_TACHE = "📣 Donner des nouvelles à";

export interface Dossier { leadId?: string | null; clientId?: string | null }

const cleDossier = (d: Dossier) => (d.leadId ? `lead:${d.leadId}` : `client:${d.clientId}`);
export const cleEnvoi = (d: Dossier) => `nouvelles:envoye:${cleDossier(d)}`;
const cleRappel = (d: Dossier) => `nouvelles:rappel:${cleDossier(d)}`;

/** Destinataire du dossier : client (courriel, désabonnement) sinon contact principal du lead. */
export async function destinataireNouvelles(d: Dossier): Promise<{ email: string | null; prenom: string; nom: string; refus: string | null; leadId: string | null; clientId: string | null }> {
  const { db } = await prismaOrg();
  const lead = d.leadId
    ? await db.lead.findUnique({ where: { id: d.leadId }, select: { id: true, title: true, optOut: true, archivedAt: true, clientId: true, contacts: { orderBy: [{ isPrimary: "desc" }, { ordre: "asc" }], take: 1, select: { nom: true, email: true } } } })
    : null;
  if (d.leadId && !lead) throw new ErreurNouvelles("Lead introuvable.");
  const clientId = d.clientId ?? lead?.clientId ?? null;
  const client = clientId ? await db.client.findUnique({ where: { id: clientId }, select: { id: true, name: true, email: true, emailOptOut: true } }) : null;
  if (!lead && !client) throw new ErreurNouvelles("Dossier introuvable.");
  const email = client?.email ?? lead?.contacts[0]?.email ?? null;
  const nom = client?.name ?? lead?.contacts[0]?.nom ?? lead?.title ?? "";
  const refus = lead?.optOut || client?.emailOptOut ? "Ce client ne veut plus recevoir de messages (désabonné)." : !email ? "Aucun courriel au dossier : ajoutez-le au client ou au contact du lead." : null;
  return { email, prenom: nom.trim().split(/\s+/)[0] || "Bonjour", nom, refus, leadId: lead?.id ?? null, clientId: client?.id ?? null };
}

export interface EntreeNouvelles extends Dossier { date?: string | null; mot?: string | null }

/** Aperçu EXACT (rien n'est envoyé). `planifie` = l'envoi partirait à 8 h (hors 8 h – 20 h). */
export async function apercuNouvelles(p: EntreeNouvelles, maintenant = new Date()) {
  const dest = await destinataireNouvelles(p);
  const c = courrielNouvelles(await getIdentite(), { prenom: dest.prenom, date: p.date, mot: p.mot });
  const dernier = await (await reglagesDeOrg()).lire(cleEnvoi(dest));
  return { a: dest.email, refus: dest.refus, sujet: c.sujet, html: c.html, planifie: horsHeures(maintenant) ? prochainDebut(maintenant).toISOString() : null, dernierEnvoi: dernier };
}

const reglagesDeOrg = async () => reglagesDe(await getOrgId());
const horsHeures = (d: Date) => { const h = heureQuebec(d); return h < HEURE_DEBUT || h >= HEURE_FIN; };
const prochainDebut = (d: Date) => jourQuebecA(d, heureQuebec(d) >= HEURE_FIN ? 1 : 0, HEURE_DEBUT);

/** Envoie (ou planifie à 8 h hors des heures permises). */
export async function envoyerNouvelles(p: EntreeNouvelles, par: string | null, maintenant = new Date()): Promise<{ a: string; planifie: string | null }> {
  const dest = await destinataireNouvelles(p);
  if (dest.refus) throw new ErreurNouvelles(dest.refus);
  courrielNouvelles(await getIdentite(), { prenom: dest.prenom, date: p.date, mot: p.mot }); // valide (prix, date) avant tout
  if (horsHeures(maintenant)) {
    const runAt = prochainDebut(maintenant);
    await (await prismaOrg()).db.scheduledJob.create({
      data: { organizationId: await getOrgId(), type: TYPE_JOB_NOUVELLES, status: "PENDING", runAt, payload: { leadId: dest.leadId, clientId: dest.clientId, date: p.date ?? null, mot: p.mot ?? null, par } as Prisma.InputJsonValue },
    });
    return { a: dest.email!, planifie: runAt.toISOString() };
  }
  try {
    await expedier(dest, p, par, maintenant, false);
  } catch (e) {
    // Garde d'envoi (L1-01) : refus montré en clair à l'écran / au connecteur.
    if (estEnvoiRefuse(e)) throw new ErreurNouvelles(e.message);
    throw e;
  }
  return { a: dest.email!, planifie: null };
}

async function expedier(dest: Awaited<ReturnType<typeof destinataireNouvelles>>, p: EntreeNouvelles, par: string | null, maintenant: Date, automatique: boolean) {
  const { db } = await prismaOrg();
  const organizationId = await getOrgId();
  const c = courrielNouvelles(await getIdentite(), { prenom: dest.prenom, date: p.date, mot: p.mot });
  await sendEmail({ to: dest.email!, subject: c.sujet, html: c.html, text: c.texte, envoi: { categorie: "CLIENT_RELATION", automatique, leadId: dest.leadId ?? null, source: "donner des nouvelles" } });
  if (dest.leadId) {
    await db.leadMessage.create({ data: { organizationId, leadId: dest.leadId, channel: "EMAIL", direction: "OUTBOUND", body: `[${c.sujet}]\n${c.texte}`, aiGenerated: false } }).catch(ignorerErreur("nouvelles"));
    await db.lead.update({ where: { id: dest.leadId }, data: { lastContactedAt: maintenant } }).catch(ignorerErreur("nouvelles"));
  }
  await db.activity.create({ data: { organizationId, type: "NOTE", contenu: `Nouvelles données au client par courriel${p.date ? ` (soumission promise d'ici le ${p.date})` : ""}${par ? ` — ${par}` : ""}`, leadId: dest.leadId, clientId: dest.leadId ? null : dest.clientId } }).catch(ignorerErreur("nouvelles"));
  await (await reglagesDeOrg()).ecrire(cleEnvoi(dest), maintenant.toISOString());
  // Le rappel de ce dossier est réglé : ses tâches ouvertes passent à Fait.
  await db.todo.updateMany({
    where: { statut: { not: "FAIT" }, titre: { startsWith: PREFIXE_TACHE }, ...(dest.leadId ? { leadId: dest.leadId } : { clientId: dest.clientId }) },
    data: { statut: "FAIT" },
  }).catch(ignorerErreur("nouvelles"));
}

/** Job NOUVELLES_CLIENT (envoi demandé après 20 h, parti à 8 h). Le désabonnement est revérifié. */
export async function traiterNouvelles(job: { payload: unknown }, maintenant = new Date()): Promise<string> {
  const p = job.payload as EntreeNouvelles & { par?: string | null };
  const dest = await destinataireNouvelles(p);
  if (dest.refus) return `saute : ${dest.refus}`;
  await expedier(dest, p, p.par ?? null, maintenant, true);
  return `envoye à ${dest.email}`;
}

// ── Rappel « Donner des nouvelles » ─────────────────────────────────────────

const STADES_FERMES = ["GAGNE", "EN_COURS", "FINI", "PERDU", "EN_ATTENTE"] as const;

/** Une fois par jour et par organisation (appelé par /api/worker/poll) : crée les tâches de rappel. */
export async function rappelsNouvelles(orgId: string, maintenant = new Date()): Promise<number> {
  const r = reglagesDe(orgId);
  const jour = cleJour(maintenant);
  if ((await r.lire("nouvelles:rappels:jour")) === jour) return 0;
  await r.ecrire("nouvelles:rappels:jour", jour);
  const db = prismaPourOrg(prisma, orgId);
  const depuis = new Date(maintenant.getTime() - FENETRE_JOURS * 86_400_000);
  const [fiches, planches] = await Promise.all([
    db.fichePiece.findMany({ where: { mesureLe: { gte: depuis } }, select: { leadId: true, clientId: true, mesureLe: true } }),
    db.plancheMateriaux.findMany({ where: { avisReponduAt: { gte: depuis } }, select: { leadId: true, clientId: true, avisReponduAt: true } }),
  ]);
  const dossiers = new Map<string, { leadId: string | null; clientId: string | null; depuis: Date; motif: string }>();
  const noter = (leadId: string | null, clientId: string | null, quand: Date | null, motif: string) => {
    if (!quand || (!leadId && !clientId)) return;
    const k = leadId ? `lead:${leadId}` : `client:${clientId}`;
    const avant = dossiers.get(k);
    if (!avant || avant.depuis < quand) dossiers.set(k, { leadId, clientId: leadId ? null : clientId, depuis: quand, motif });
  };
  for (const f of fiches) noter(f.leadId, f.clientId, f.mesureLe, "mesures prises");
  for (const p of planches) noter(p.leadId, p.clientId, p.avisReponduAt, "avis du client reçu");
  let n = 0;
  for (const d of dossiers.values()) {
    try {
      const lead = d.leadId ? await db.lead.findUnique({ where: { id: d.leadId }, select: { title: true, stage: true, archivedAt: true, optOut: true, clientId: true } }) : null;
      if (d.leadId && (!lead || lead.archivedAt || lead.optOut || (STADES_FERMES as readonly string[]).includes(lead.stage))) continue;
      const clientId = d.clientId ?? lead?.clientId ?? null;
      const client = clientId ? await db.client.findUnique({ where: { id: clientId }, select: { name: true } }) : null;
      const envoyee = await db.quote.count({ where: { status: { in: ["ENVOYE", "ACCEPTE", "REFUSE"] }, updatedAt: { gte: d.depuis }, OR: [...(d.leadId ? [{ leadId: d.leadId }] : []), ...(clientId ? [{ clientId }] : [])] } });
      const dernier = await r.lire(cleEnvoi(d));
      if (!aRappeler({ depuis: d.depuis, soumissionEnvoyeeDepuis: envoyee > 0, nouvellesDepuis: !!dernier && new Date(dernier) >= d.depuis }, maintenant)) continue;
      if (!(await r.creerSiAbsent(cleRappel(d), maintenant.toISOString()))) continue; // une seule fois par dossier
      const nom = client?.name ?? lead?.title ?? "ce client";
      const lien = d.leadId ? `/leads/${d.leadId}` : `/clients/${clientId}`;
      await db.todo.create({
        data: {
          organizationId: orgId, titre: `${PREFIXE_TACHE} ${nom}`.slice(0, 200), priorite: "NORMALE", statut: "A_FAIRE", echeance: maintenant, leadId: d.leadId, clientId: d.leadId ? null : clientId,
          description: `${d.motif[0].toUpperCase()}${d.motif.slice(1)} le ${cleJour(d.depuis)} et la soumission n'est pas encore partie. Bouton « Donner des nouvelles » sur la fiche (${lien}) : courriel « votre soumission avance », sans prix.`,
        },
      });
      n++;
    } catch (e) {
      journal.error("[nouvelles] rappel :", (e as Error).message);
    }
  }
  return n;
}
