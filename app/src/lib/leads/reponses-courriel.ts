/**
 * Réponses des leads PAR COURRIEL (boîte de l'entreprise) : jointes à la fiche du lead (2026-11-26).
 *
 * Avant, les deux lecteurs de la boîte (gmail-poll, courriel-direct) ne servaient qu'à CRÉER des leads : un courriel
 * d'un lead déjà connu était ignoré. Valérie Essai a écrit deux fois « annuler le RDV » à info@ le 26 nov. : rien
 * sur sa fiche, Alex et l'équipe ne le voyaient pas, et le rappel du lendemain serait parti.
 *
 * Aux 2 minutes (/api/worker/jobs, chaque boîte connectée) : courriels reçus depuis le curseur dont l'expéditeur est
 * un contact d'un lead → message INBOUND EMAIL sur la fiche (doublon impossible : providerId « gmail:<id> »), puis
 * alerte à l'équipe. Si le lead a un RDV à venir et que le courriel parle d'annuler ou de déplacer : tâche HAUTE +
 * alerte « ⚠️ veut annuler / déplacer ». RIEN n'est annulé ni envoyé automatiquement (l'équipe confirme au client).
 * Ne marque rien comme lu. Premier passage : 6 dernières heures.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { texterAdmin, lienCrm } from "@/lib/notify-admin";
import { journal } from "@/lib/journal";
import { quandRdv } from "@/lib/leads/journal-rdv";
import { creerTacheSuiviLead } from "@/lib/leads/tache-suivi";

const CURSEUR = "leads:reponsesCourrielCurseurMs";

/** Corps sans l'historique cité ni les pieds de messagerie (Outlook : « Obtenir Outlook pour Android », « ____ From: »). */
export function corpsReponse(brut: string): string {
  const lignes = brut.replace(/\r/g, "").split("\n");
  const garde: string[] = [];
  for (let i = 0; i < lignes.length; i++) {
    const l = lignes[i];
    if (/^\s*>/.test(l)) break;
    if (/^\s*_{8,}\s*$/.test(l)) break;
    if (/^\s*-{2,}\s*(original message|message d'origine|message original)/i.test(l)) break;
    if (/^\s*(de|from)\s*:\s.+/i.test(l)) break;
    const avecSuivante = `${l} ${lignes[i + 1] ?? ""}`;
    if (/^\s*(le|on)\s.+(a écrit|wrote)\s*:?\s*$/i.test(l) || /^\s*(le|on)\s.+(a écrit|wrote)\s*:?\s*$/i.test(avecSuivante)) break;
    if (/^\s*(obtenir|get) outlook pour|^\s*get outlook for|^\s*envoyé de mon (iphone|ipad|android)|^\s*sent from my /i.test(l)) continue;
    garde.push(l);
  }
  return garde.join("\n").replace(/\n{3,}/g, "\n\n").trim() || brut.trim();
}

/** Le client parle d'annuler, de déplacer ou de reporter son RDV (sans IA : mieux vaut une alerte de trop). */
export function parleDuRdv(texte: string): "annuler" | "deplacer" | null {
  const t = texte.toLowerCase();
  if (/annul|ne (pourrai|pourrons|serai|serons) pas (là|present|présent|disponible)|plus besoin|pas int[ée]ress|non merci/.test(t)) return "annuler";
  if (/d[ée]plac|report|d[ée]cal|chang(er|é) (la date|l'heure|de date|d'heure|le rdv|le rendez)|autre (date|moment|journ[ée]e|heure)|pas disponible|emp[êe]chement|reporter/.test(t)) return "deplacer";
  return null;
}

interface LeadTrouve {
  id: string;
  title: string;
  rdvAt: Date | null;
}

async function leadParCourriel(courriel: string): Promise<LeadTrouve | null> {
  if (!courriel) return null;
  const { db } = await prismaOrg();
  const contact = await db.contact.findFirst({
    where: { email: { equals: courriel, mode: "insensitive" }, leadId: { not: null }, lead: { archivedAt: null } },
    orderBy: { lead: { updatedAt: "desc" } },
    select: { lead: { select: { id: true, title: true, rdvAt: true } } },
  });
  return contact?.lead ?? null;
}

/** Prochain RDV du lead (rendez-vous confirmé à venir, sinon date de la fiche). */
async function prochainRdv(lead: LeadTrouve, maintenant: Date): Promise<Date | null> {
  const { db } = await prismaOrg();
  const appt = await db.appointment.findFirst({
    where: { leadId: lead.id, statut: "CONFIRME", dateHeure: { gt: maintenant } },
    orderBy: { dateHeure: "asc" },
    select: { dateHeure: true },
  });
  if (appt) return appt.dateHeure;
  return lead.rdvAt && lead.rdvAt.getTime() > maintenant.getTime() ? lead.rdvAt : null;
}

/** Enregistre UNE réponse sur la fiche et prévient l'équipe. "doublon" si déjà enregistrée. */
export async function enregistrerReponseLead(
  lead: LeadTrouve,
  m: { gmailId: string; sujet: string; corps: string; automatique?: boolean },
  maintenant = new Date(),
): Promise<"doublon" | "enregistre"> {
  const { db, orgId } = await prismaOrg();
  const providerId = `gmail:${m.gmailId}`;
  if (await db.leadMessage.findFirst({ where: { providerId }, select: { id: true } })) return "doublon";
  const corps = corpsReponse(m.corps).slice(0, 5000);
  await db.leadMessage.create({
    data: { organizationId: orgId, leadId: lead.id, channel: "EMAIL", direction: "INBOUND", body: `[${m.sujet}]\n${corps}`.slice(0, 8000), aiGenerated: false, providerId },
  });
  if (m.automatique) return "enregistre"; // réponse automatique (absence du bureau) : sur la fiche, sans alerte

  const extrait = corps.replace(/\s+/g, " ").slice(0, 160);
  const lien = lienCrm(`/leads/${lead.id}`);
  const rdv = await prochainRdv(lead, maintenant);
  const intention = rdv ? parleDuRdv(`${m.sujet}\n${corps}`) : null;
  if (rdv && intention) {
    const verbe = intention === "annuler" ? "annuler" : "déplacer";
    await creerTacheSuiviLead({
      organizationId: orgId,
      titre: `⚠️ ${lead.title} veut ${verbe} son RDV du ${quandRdv(rdv)}`,
      description: `Courriel reçu : « ${extrait} ». Rien n'a été changé automatiquement : confirme avec le client, puis annule ou déplace le RDV sur la fiche.`,
      priorite: "HAUTE",
      statut: "A_FAIRE",
      echeance: maintenant,
      leadId: lead.id,
    });
    await texterAdmin(`⚠️ ${lead.title} veut ${verbe} son RDV du ${quandRdv(rdv)} (courriel) : « ${extrait} » ${lien}`);
  } else {
    await texterAdmin(`✉️ ${lead.title} a répondu par courriel : « ${extrait} » ${lien}`, { cle: `courriel-lead:${lead.id}`, delaiMs: 30 * 60_000 });
  }
  return "enregistre";
}

/** Lit la boîte de l'organisation active depuis le curseur. Retourne le nombre de réponses enregistrées. */
export async function scannerReponsesLeads(maintenant = new Date()): Promise<number> {
  const { courrielsRecusDepuis } = await import("@/lib/gmail");
  const reglages = await reglagesOrg();
  const reglage = await reglages.lire(CURSEUR);
  const depuis = reglage !== null ? Number(reglage) : maintenant.getTime() - 6 * 3600_000;

  const leads = new Map<string, LeadTrouve>();
  const { messages, plusRecentMs } = await courrielsRecusDepuis(depuis, async (de) => {
    const l = await leadParCourriel(de);
    if (l) leads.set(de, l);
    return !!l;
  });

  // L2B-41 : le curseur n'avance que jusqu'au dernier message réellement traité. Un échec arrête le passage juste avant
  // ce message (repris au passage suivant ; déjà enregistré = « doublon », rien n'est envoyé deux fois).
  let n = 0;
  let curseur = plusRecentMs;
  let traiteJusqua = depuis;
  for (const m of messages) {
    const lead = leads.get(m.de);
    try {
      if (lead && (await enregistrerReponseLead(lead, m, maintenant)) === "enregistre") n++;
    } catch (e) {
      journal.error("[leads-courriel]", m.gmailId, (e as Error).message);
      curseur = traiteJusqua;
      break;
    }
    traiteJusqua = m.recuMs;
  }
  await reglages.ecrire(CURSEUR, String(curseur));
  return n;
}
