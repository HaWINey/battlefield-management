/**
 * Plan de suivi d'un lead (fiche, phase 1 de la refonte des relances, 2026-12-05) : ce qui est parti, les envois
 * automatiques prévus avec leur texte exact, les tâches de l'équipe et le RDV. Lecture seule.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { jourQuebecA } from "@/lib/heures-silence";
import { getIdentite } from "@/lib/organisation/parametres";
import { relanceLead } from "@/lib/actions/lead-followup";
import { texteSuiviSoumission } from "@/lib/actions/soumission-followup";
import { lireObjectifIa } from "@/lib/ia-leads/objectif-reglage";
import { decisionSuiviSoumission, vuesPourRelance, type CanalRelance } from "@/lib/soumissions/relance-decision";
import { choisirProchainPas, JOBS_PROCHAIN_PAS, libelleJob, quandLisible, titreTache, type GenreProchainPas, type ProchainPas } from "./prochain-pas";

export interface EnvoiFait { quand: string; quandTexte: string; canal: "texto" | "courriel"; extrait: string }
export interface EnvoiPrevu { id: string; type: string; quand: string; quandTexte: string; libelle: string; genre: GenreProchainPas; texte: string | null; modifie: boolean }
export interface TachePlan { id: string; titre: string; echeance: string | null; echeanceTexte: string | null; enRetard: boolean }
export interface PlanSuivi {
  prochain: ProchainPas | null;
  faits: EnvoiFait[];
  prevus: EnvoiPrevu[];
  taches: TachePlan[];
  rdv: string | null;
  rdvTexte: string | null;
}

/** Envois récents montrés comme « faits » (30 derniers jours, 4 au plus). */
const FENETRE_FAITS_MS = 30 * 86_400_000;

type Qd = Record<string, unknown>;

/** Texte exact que l'envoi prévu enverra (null : gabarit inconnu). */
export async function texteEnvoiPrevu(job: { type: string; payload: unknown }, lead: { title: string; qualificationData: unknown }): Promise<string | null> {
  const p = (job.payload ?? {}) as { step?: string; message?: string; body?: string };
  if (job.type === "SEND_SMS") return p.body ?? null;
  if (p.message?.trim()) return p.message.trim();
  const qd = (lead.qualificationData as Qd | null) ?? {};
  const prenom = (qd.prenom as string) || lead.title.split(" ")[0] || "";
  const identite = await getIdentite();
  if (job.type === "SUIVI_SOUMISSION") return texteSuiviSoumission(p.step ?? "", prenom, (qd.type_projet as string) ?? "construction", identite.nom);
  const step = p.step === "bascule" ? "2j" : (p.step ?? "");
  const r = relanceLead(identite, step, prenom, (qd.type_projet as string) || "votre projet", qd.origine === "visualiseur-ia", (await lireObjectifIa()) === "appel");
  return r?.texto ?? null;
}

export async function planSuivi(leadId: string, maintenant = new Date()): Promise<PlanSuivi | null> {
  const { db } = await prismaOrg();
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { id: true, title: true, stage: true, rdvAt: true, qualificationData: true } });
  if (!lead) return null;
  const [messages, jobs, todos, rdv] = await Promise.all([
    db.leadMessage.findMany({
      where: { leadId, direction: "OUTBOUND", createdAt: { gte: new Date(maintenant.getTime() - FENETRE_FAITS_MS) } },
      orderBy: { createdAt: "desc" },
      take: 4,
      select: { createdAt: true, channel: true, body: true },
    }),
    db.scheduledJob.findMany({
      where: { type: { in: [...JOBS_PROCHAIN_PAS] }, status: "PENDING", payload: { path: ["leadId"], equals: leadId } },
      orderBy: { runAt: "asc" },
      select: { id: true, type: true, runAt: true, payload: true },
    }),
    db.todo.findMany({ where: { leadId, statut: { not: "FAIT" } }, orderBy: [{ echeance: "asc" }, { createdAt: "asc" }], select: { id: true, titre: true, echeance: true } }),
    db.appointment.findFirst({ where: { leadId, statut: { not: "ANNULE" }, dateHeure: { gte: maintenant } }, orderBy: { dateHeure: "asc" }, select: { dateHeure: true } }),
  ]);
  const rdvFiche = lead.rdvAt && lead.rdvAt >= maintenant ? lead.rdvAt : null;
  const rdvDate = rdvFiche && rdv ? (rdvFiche < rdv.dateHeure ? rdvFiche : rdv.dateHeure) : (rdvFiche ?? rdv?.dateHeure ?? null);

  const prevus: EnvoiPrevu[] = [];
  for (const j of jobs) {
    let { libelle, genre } = libelleJob(j);
    const p = (j.payload ?? {}) as { message?: string; step?: string; quoteId?: string; canal?: CanalRelance };
    let texte = await texteEnvoiPrevu(j, lead);
    if (j.type === "SUIVI_SOUMISSION" && !p.message?.trim()) {
      // Ce que la relance fera si elle partait maintenant, selon les ouvertures du lien (phase 2).
      const d = decisionSuiviSoumission(p.step ?? "", p.canal, await vuesPourRelance(leadId, p.quoteId), maintenant);
      if (d.action === "appeler") {
        libelle = `${libelle} : remplacée par un appel (ouverte ${d.vues} fois cette semaine)`;
        texte = null;
      } else if (d.variante === "2j-recue") {
        libelle = "Texto soumission auto 1 de 3 : « l'avez-vous bien reçue ? » (jamais ouverte)";
        genre = "texto";
        texte = await texteEnvoiPrevu({ type: j.type, payload: { ...p, step: "2j-recue" } }, lead);
      }
    }
    prevus.push({ id: j.id, type: j.type, quand: j.runAt.toISOString(), quandTexte: quandLisible(j.runAt, maintenant), libelle, genre, texte, modifie: Boolean(p.message?.trim()) });
  }
  return {
    prochain: choisirProchainPas({ stage: lead.stage, jobs, taches: todos, rdv: rdvDate }, maintenant),
    faits: messages.reverse().map((m) => ({
      quand: m.createdAt.toISOString(),
      quandTexte: quandLisible(m.createdAt, maintenant),
      canal: m.channel === "EMAIL" ? "courriel" : "texto",
      extrait: m.body.replace(/^\[Courriel\]\s*/, "").slice(0, 140),
    })),
    prevus,
    taches: todos.map((t) => ({
      id: t.id,
      titre: titreTache(t.titre),
      echeance: t.echeance?.toISOString() ?? null,
      echeanceTexte: t.echeance ? quandLisible(t.echeance, maintenant, false) : null,
      enRetard: !!t.echeance && t.echeance < jourQuebecA(maintenant, 0, 0),
    })),
    rdv: rdvDate?.toISOString() ?? null,
    rdvTexte: rdvDate ? quandLisible(rdvDate, maintenant) : null,
  };
}
