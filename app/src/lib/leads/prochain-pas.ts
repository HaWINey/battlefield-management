/**
 * Prochain pas d'un lead (phase 1 de la refonte des relances, l'admin 2026-12-05 : « c'est flou »).
 * Chaque lead actif a UN prochain pas visible sur sa carte et sa fiche : un message automatique prévu, une tâche
 * pour l'équipe, un rendez-vous, ou rien (« Aucun suivi prévu », en rouge). Lecture seule : rien n'est envoyé ici.
 *
 * Ordre : tâche en retard > tâche d'aujourd'hui > le plus proche des messages automatiques, RDV et tâches à venir.
 */
import type { LeadStage } from "@prisma/client";
import { partiesQuebec } from "@/lib/fuseau-quebec";
import { prismaOrg } from "@/lib/organisation/db";
import { CANAL_SUIVI_SOUMISSION } from "@/lib/soumissions/relance-decision";

/** Envois automatiques qui comptent comme prochain pas (les rappels de RDV suivent le RDV lui-même). */
export const JOBS_PROCHAIN_PAS = ["SUIVI_LEAD", "SUIVI_SOUMISSION", "SEND_SMS"] as const;

/** Étapes sans prochain pas à montrer : projet signé ou lead fermé. */
export const ETAPES_SANS_PROCHAIN_PAS: LeadStage[] = ["GAGNE", "EN_COURS", "FINI", "PERDU"];

/** auto = bleu (message prévu) ; aujourdhui = rose (à toi) ; plusTard = gris ; retard / aucun = rouge. */
export type NiveauProchainPas = "auto" | "aujourdhui" | "plusTard" | "retard" | "aucun";
export type GenreProchainPas = "texto" | "courriel" | "message" | "tache" | "rdv" | "aucun";

export interface ProchainPas {
  niveau: NiveauProchainPas;
  genre: GenreProchainPas;
  /** « Texto auto · lun. 7 déc., 10 h », « À toi : rappeler · en retard de 2 j », « Aucun suivi prévu ». */
  libelle: string;
  /** Instant prévu (ISO), null sans date. */
  quand: string | null;
}

export interface JobPas { type: string; runAt: Date; payload: unknown }
export interface TachePas { titre: string; echeance: Date | null }

const JOURS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/** Numéro du jour à Québec (jours depuis l'époque), pour comparer « aujourd'hui », « demain », « en retard ». */
function jourNo(d: Date): number {
  const p = partiesQuebec(d);
  return Math.round(Date.UTC(p.annee, p.mois - 1, p.jour) / 86_400_000);
}

function heure(d: Date): string {
  const p = partiesQuebec(d);
  return p.minute ? `${p.heure} h ${String(p.minute).padStart(2, "0")}` : `${p.heure} h`;
}

/** « aujourd'hui 16 h 10 », « demain 10 h », « lun. 7 déc., 10 h » ; sans heure : « aujourd'hui », « 15 avr. ». */
export function quandLisible(d: Date, maintenant: Date, avecHeure = true): string {
  const ecart = jourNo(d) - jourNo(maintenant);
  const h = avecHeure ? heure(d) : "";
  if (ecart === 0) return avecHeure ? `aujourd'hui ${h}` : "aujourd'hui";
  if (ecart === 1) return avecHeure ? `demain ${h}` : "demain";
  const p = partiesQuebec(d);
  const annee = p.annee !== partiesQuebec(maintenant).annee ? ` ${p.annee}` : "";
  const jour = ecart > 1 && ecart < 7 ? `${JOURS[new Date(Date.UTC(p.annee, p.mois - 1, p.jour)).getUTCDay()]} ` : "";
  const date = `${jour}${p.jour} ${MOIS[p.mois - 1]}${annee}`;
  return avecHeure ? `${date}, ${h}` : date;
}

const ETAPES_SOUMISSION: Record<string, number> = { "2j": 1, "5j": 2, "10j": 3 };

/** Libellé d'un envoi automatique prévu (sans la date). */
export function libelleJob(j: { type: string; payload: unknown }): { libelle: string; genre: GenreProchainPas } {
  const p = (j.payload ?? {}) as { canal?: string; step?: string };
  if (j.type === "SUIVI_SOUMISSION") {
    const n = ETAPES_SOUMISSION[p.step ?? ""];
    // Un canal à la fois depuis la phase 2 ; les jobs d'avant n'ont pas de canal : celui de l'étape.
    const canal = p.canal === "texto" || p.canal === "courriel" ? p.canal : (CANAL_SUIVI_SOUMISSION[p.step ?? ""] ?? "courriel");
    const nom = canal === "texto" ? "Texto" : "Courriel";
    return { libelle: n ? `${nom} soumission auto ${n} de 3` : `${nom} soumission auto`, genre: canal };
  }
  if (j.type === "SEND_SMS") return { libelle: "Texto prévu", genre: "texto" };
  if (p.canal === "texto") return { libelle: "Texto auto", genre: "texto" };
  if (p.canal === "courriel") return { libelle: "Courriel auto", genre: "courriel" };
  return { libelle: "Texto + courriel auto", genre: "message" };
}

/** Titre d'une tâche sans son pictogramme de tête (« ✍️ Appeler Amélie » → « Appeler Amélie »). */
export function titreTache(titre: string): string {
  return titre.replace(/^[^\p{L}\p{N}]+/u, "").trim() || titre;
}

/** Choix du prochain pas (code pur, testé). null : étape sans prochain pas (projet signé, perdu). */
export function choisirProchainPas(
  e: { stage: LeadStage; jobs: JobPas[]; taches: TachePas[]; rdv: Date | null },
  maintenant = new Date(),
): ProchainPas | null {
  if (ETAPES_SANS_PROCHAIN_PAS.includes(e.stage)) return null;
  const auj = jourNo(maintenant);

  // Tâches : sans échéance = à faire maintenant ; la plus ancienne échéance d'abord.
  const taches = [...e.taches].sort((a, b) => (a.echeance?.getTime() ?? 0) - (b.echeance?.getTime() ?? 0));
  const premiere = taches[0];
  if (premiere) {
    const j = premiere.echeance ? jourNo(premiere.echeance) : auj;
    if (j < auj) {
      const n = auj - j;
      return { niveau: "retard", genre: "tache", libelle: `À toi : ${titreTache(premiere.titre)} · en retard de ${n} j`, quand: premiere.echeance!.toISOString() };
    }
    if (j === auj) return { niveau: "aujourdhui", genre: "tache", libelle: `À toi : ${titreTache(premiere.titre)} · aujourd'hui`, quand: (premiere.echeance ?? maintenant).toISOString() };
  }

  const candidats: { quand: Date; pas: () => ProchainPas }[] = [];
  const job = [...e.jobs].sort((a, b) => a.runAt.getTime() - b.runAt.getTime())[0];
  if (job) {
    const { libelle, genre } = libelleJob(job);
    candidats.push({ quand: job.runAt, pas: () => ({ niveau: "auto", genre, libelle: `${libelle} · ${quandLisible(job.runAt, maintenant)}`, quand: job.runAt.toISOString() }) });
  }
  if (e.rdv && e.rdv.getTime() >= maintenant.getTime()) {
    const rdv = e.rdv;
    candidats.push({
      quand: rdv,
      pas: () => ({ niveau: jourNo(rdv) === auj ? "aujourdhui" : "plusTard", genre: "rdv", libelle: `RDV · ${quandLisible(rdv, maintenant)}`, quand: rdv.toISOString() }),
    });
  }
  if (premiere?.echeance) {
    const ech = premiere.echeance;
    candidats.push({ quand: ech, pas: () => ({ niveau: "plusTard", genre: "tache", libelle: `À toi : ${titreTache(premiere.titre)} · ${quandLisible(ech, maintenant, false)}`, quand: ech.toISOString() }) });
  }
  const plusProche = candidats.sort((a, b) => a.quand.getTime() - b.quand.getTime())[0];
  if (plusProche) return plusProche.pas();
  return { niveau: "aucun", genre: "aucun", libelle: "Aucun suivi prévu", quand: null };
}

/** Prochain pas de plusieurs leads, en 3 requêtes (tableau des leads). */
export async function prochainsPas(
  leads: { id: string; stage: LeadStage; rdvAt: Date | null }[],
  maintenant = new Date(),
): Promise<Map<string, ProchainPas | null>> {
  const res = new Map<string, ProchainPas | null>();
  const actifs = leads.filter((l) => !ETAPES_SANS_PROCHAIN_PAS.includes(l.stage));
  for (const l of leads) if (ETAPES_SANS_PROCHAIN_PAS.includes(l.stage)) res.set(l.id, null);
  if (actifs.length === 0) return res;
  const ids = actifs.map((l) => l.id);
  const { db } = await prismaOrg();
  const [jobs, taches, rdvs] = await Promise.all([
    // Peu de jobs en attente (quelques dizaines) : filtrés par lead ici, le JSON ne s'indexe pas.
    db.scheduledJob.findMany({ where: { type: { in: [...JOBS_PROCHAIN_PAS] }, status: "PENDING" }, select: { type: true, runAt: true, payload: true } }),
    db.todo.findMany({ where: { leadId: { in: ids }, statut: { not: "FAIT" } }, select: { leadId: true, titre: true, echeance: true } }),
    db.appointment.findMany({ where: { leadId: { in: ids }, statut: { not: "ANNULE" }, dateHeure: { gte: maintenant } }, select: { leadId: true, dateHeure: true }, orderBy: { dateHeure: "asc" } }),
  ]);
  const jobsPar = new Map<string, JobPas[]>();
  for (const j of jobs) {
    const id = (j.payload as { leadId?: string } | null)?.leadId;
    if (id) jobsPar.set(id, [...(jobsPar.get(id) ?? []), j]);
  }
  const tachesPar = new Map<string, TachePas[]>();
  for (const t of taches) if (t.leadId) tachesPar.set(t.leadId, [...(tachesPar.get(t.leadId) ?? []), t]);
  const rdvPar = new Map<string, Date>();
  for (const r of rdvs) if (!rdvPar.has(r.leadId)) rdvPar.set(r.leadId, r.dateHeure);
  for (const l of actifs) {
    const rdvFiche = l.rdvAt && l.rdvAt >= maintenant ? l.rdvAt : null;
    const rdvConfirme = rdvPar.get(l.id) ?? null;
    const rdv = rdvFiche && rdvConfirme ? (rdvFiche < rdvConfirme ? rdvFiche : rdvConfirme) : (rdvFiche ?? rdvConfirme);
    res.set(l.id, choisirProchainPas({ stage: l.stage, jobs: jobsPar.get(l.id) ?? [], taches: tachesPar.get(l.id) ?? [], rdv }, maintenant));
  }
  return res;
}
