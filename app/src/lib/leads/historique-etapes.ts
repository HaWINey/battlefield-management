/**
 * Après-vente lot A : historique des étapes des leads (table LeadEtapeChangement, écrite par le déclencheur en base) et
 * entonnoir : jusqu'où les leads se rendent, temps passé dans chaque étape, raisons de perte, conversion par source.
 * L'historique commence le 2026-12-02 (mise en ligne) : avant, seule l'étape actuelle était gardée.
 */
import type { LeadSource, LeadStage } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { leadSourceLabel, leadStageLabel } from "@/lib/labels";
import { RAISONS_PERTE } from "@/lib/leads/perdu";
import { raisonBidon } from "@/lib/tableau-bord/bilan-regles";
import { PAS_PROSPECTION } from "@/lib/marketing/cout-par-lead";
import { raisonInvalide, type EntreeValidite } from "@/lib/rendement/sources";

/** Ligne écrite par la migration (« étape au début de l'historique ») : pas une vraie entrée dans l'étape. */
export const DEBUT_HISTORIQUE = new Date("2026-12-02T00:00:00Z");

export interface Passage { de: LeadStage | null; a: LeadStage; le: Date }
export interface PassageAffiche { etape: LeadStage; libelle: string; depuis: string; jours: number; enCours: boolean; debutHistorique: boolean; de: string | null }

/** Durée passée dans chaque étape (jusqu'au passage suivant, ou jusqu'à maintenant pour la dernière). Code pur. */
export function frise(passages: Passage[], leadCree: Date, maintenant = new Date()): PassageAffiche[] {
  const tries = [...passages].sort((a, b) => a.le.getTime() - b.le.getTime());
  return tries.map((p, i) => {
    const fin = tries[i + 1]?.le ?? maintenant;
    const debutHistorique = p.de === null && p.le.getTime() - leadCree.getTime() > 5 * 60_000;
    return {
      etape: p.a, libelle: leadStageLabel[p.a], depuis: p.le.toISOString(), de: p.de ? leadStageLabel[p.de] : null,
      jours: Math.max(0, Math.round(((fin.getTime() - p.le.getTime()) / 86_400_000) * 10) / 10), enCours: i === tries.length - 1, debutHistorique,
    };
  });
}

export async function historiqueEtapes(leadId: string): Promise<PassageAffiche[]> {
  const { db } = await prismaOrg();
  const lead = await db.lead.findFirst({ where: { id: leadId }, select: { createdAt: true } });
  if (!lead) return [];
  const passages = await db.leadEtapeChangement.findMany({ where: { leadId }, select: { de: true, a: true, le: true }, orderBy: { le: "asc" } });
  return frise(passages, lead.createdAt);
}

// ── Entonnoir ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Marches de l'entonnoir et rang de chaque étape (PERDU, PLUS_TARD, A_RELANCER ne font pas avancer). */
export const MARCHES = [
  { cle: "lead", libelle: "Leads reçus" },
  { cle: "contacte", libelle: "Contactés" },
  { cle: "rdv", libelle: "RDV" },
  { cle: "soumission", libelle: "Soumission envoyée" },
  { cle: "gagne", libelle: "Gagnés" },
] as const;
const RANG: Partial<Record<LeadStage, number>> = {
  NOUVEAU: 0, CONTACTE: 1, APPEL_SANS_REPONSE: 1, RDV_BOOKE: 2, SOUMISSION_A_FAIRE: 2, PROPOSITION_3D: 2,
  SOUMISSION: 3, CORRECTION_SOUMISSION: 3, EN_ATTENTE: 3, PAS_SUR: 3, GAGNE: 4, EN_COURS: 4, FINI: 4,
  // « Plus tard » et « À relancer » se décident après avoir parlé au client (2026-12-08 : comptés « jamais contactés »
  // avant, 15 leads sur 90 jours).
  PLUS_TARD: 1, A_RELANCER: 1,
};

/** Rang le plus haut atteint par un lead, d'après toutes ses étapes connues (historique + actuelle). */
export function rangAtteint(etapes: LeadStage[]): number {
  return etapes.reduce((m, e) => Math.max(m, RANG[e] ?? 0), 0);
}

export interface LeadEntonnoir {
  id: string; stage: LeadStage; source: LeadSource | null; createdAt: Date; perduRaison: string | null; passages: Passage[];
  /** Le client a répondu (au moins un message entrant) : il a été joint, même si l'historique d'étapes (depuis le
   *  2026-12-02) n'en garde pas trace. */
  aRepondu?: boolean;
  /** L7-04 : données de la définition « lead valide » (lib/rendement/sources.ts). Absent = lead déjà retenu par l'appelant. */
  validite?: EntreeValidite;
}

export interface Entonnoir {
  total: number;
  /** Leads de la cohorte écartés par la définition « lead valide » (archivés, bidon, prospection). */
  exclus: number;
  marches: { cle: string; libelle: string; nombre: number; pctDuTotal: number; pctDeLaPrecedente: number | null }[];
  tempsParEtape: { etape: LeadStage; libelle: string; moyenneJours: number; medianeJours: number; passages: number }[];
  pertes: { raison: string; nombre: number; pct: number }[];
  perdus: number;
  parSource: { source: string; leads: number; rdv: number; gagnes: number; tauxGagne: number }[];
}

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);
const mediane = (v: number[]) => { const s = [...v].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };

/**
 * L7-04 : la définition « lead valide » (L7-01) exclut les leads archivés, mais l'archivage automatique range aussi les
 * leads PERDU / FINI inactifs depuis 2 jours (api/worker/jobs) : les exclure viderait « Gagnés » et « Pourquoi on les
 * perd ». Seul un lead archivé dans une autre étape (supprimé de la liste à la main) compte comme archivé ici. Code pur.
 */
export function archiveCompte(stage: LeadStage, archivedAt: Date | null): Date | null {
  return stage === "PERDU" || stage === "FINI" ? null : archivedAt;
}

/** Entrée de la définition « lead valide » pour un lead lu en base (prospection déjà écartée par la requête). */
export function validiteEntonnoir(l: { title: string; description: string | null; details: unknown; phone: string | null; stage: LeadStage; archivedAt: Date | null }): EntreeValidite {
  return { titre: l.title, description: l.description, details: l.details, telephone: l.phone, archivedAt: archiveCompte(l.stage, l.archivedAt), prospection: false };
}

/** Calcul de l'entonnoir sur une cohorte de leads (code pur, testé). Leads non valides (L7-01) écartés. */
export function calculerEntonnoir(tous: LeadEntonnoir[]): Entonnoir {
  const leads = tous.filter((l) => !l.validite || raisonInvalide(l.validite) === null);
  const rangs = leads.map((l) => Math.max(rangAtteint([l.stage, ...l.passages.map((p) => p.a)]), l.aRepondu ? 1 : 0));
  const marches = MARCHES.map((m, i) => ({ cle: m.cle, libelle: m.libelle, nombre: rangs.filter((r) => r >= i).length }));
  const durees = new Map<LeadStage, number[]>();
  for (const l of leads) {
    const t = [...l.passages].sort((a, b) => a.le.getTime() - b.le.getTime());
    for (let i = 0; i < t.length - 1; i++) {
      // Une ligne « début de l'historique » n'est pas une vraie entrée : sa durée serait tronquée.
      if (t[i].de === null && t[i].le.getTime() - l.createdAt.getTime() > 5 * 60_000) continue;
      const j = (t[i + 1].le.getTime() - t[i].le.getTime()) / 86_400_000;
      durees.set(t[i].a, [...(durees.get(t[i].a) ?? []), j]);
    }
  }
  const perdus = leads.filter((l) => l.stage === "PERDU");
  const parRaison = new Map<string, number>();
  for (const l of perdus) parRaison.set(l.perduRaison ?? "Non précisée", (parRaison.get(l.perduRaison ?? "Non précisée") ?? 0) + 1);
  const ordreRaisons = [...RAISONS_PERTE, "Non précisée"] as string[];
  const sources = new Map<string, { leads: number; rdv: number; gagnes: number }>();
  leads.forEach((l, i) => {
    const s = l.source ? leadSourceLabel[l.source] : "Non précisée";
    const v = sources.get(s) ?? { leads: 0, rdv: 0, gagnes: 0 };
    v.leads++; if (rangs[i] >= 2) v.rdv++; if (rangs[i] >= 4) v.gagnes++;
    sources.set(s, v);
  });
  return {
    total: leads.length,
    exclus: tous.length - leads.length,
    marches: marches.map((m, i) => ({ ...m, pctDuTotal: pct(m.nombre, leads.length), pctDeLaPrecedente: i === 0 ? null : pct(m.nombre, marches[i - 1].nombre) })),
    tempsParEtape: [...durees.entries()]
      .map(([etape, v]) => ({ etape, libelle: leadStageLabel[etape], moyenneJours: Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10, medianeJours: Math.round(mediane(v) * 10) / 10, passages: v.length }))
      .sort((a, b) => (RANG[a.etape] ?? 9) - (RANG[b.etape] ?? 9)),
    pertes: [...parRaison.entries()].map(([raison, nombre]) => ({ raison, nombre, pct: pct(nombre, perdus.length) })).sort((a, b) => b.nombre - a.nombre || ordreRaisons.indexOf(a.raison) - ordreRaisons.indexOf(b.raison)),
    perdus: perdus.length,
    parSource: [...sources.entries()].map(([source, v]) => ({ source, ...v, tauxGagne: pct(v.gagnes, v.leads) })).sort((a, b) => b.leads - a.leads),
  };
}

/**
 * Leads comptés par l'entonnoir (L2A-11) : la même cohorte que le Bilan (lib/tableau-bord/bilan.ts, section E), soit
 * tous les leads créés dans la période SAUF les leads bidon (essais, sollicitations). Code pur.
 */
export function cohorteEntonnoir<T extends { title: string; description: string | null; details: unknown; phone: string | null }>(leads: T[]): T[] {
  return leads.filter((l) => !raisonBidon({ titre: l.title, description: l.description, details: l.details, telephone: l.phone }));
}

/**
 * Entonnoir des leads CRÉÉS depuis `depuis` (et avant `jusqua`, s'il est donné). Leads VALIDES seulement (L7-04,
 * définition L7-01 : bidon, prospection et leads supprimés de la liste exclus ; un lead perdu ou fini archivé
 * automatiquement reste dans la cohorte, voir `archiveCompte`). Le Bilan compte les mêmes leads.
 */
export async function entonnoirLeads(depuis: Date, jusqua?: Date): Promise<Entonnoir> {
  const { db } = await prismaOrg();
  const leads = await db.lead.findMany({
    where: { createdAt: { gte: depuis, ...(jusqua ? { lt: jusqua } : {}) }, AND: [PAS_PROSPECTION] },
    select: {
      id: true, stage: true, source: true, createdAt: true, perduRaison: true, etapesHistorique: { select: { de: true, a: true, le: true } },
      title: true, description: true, details: true, phone: true, archivedAt: true,
      _count: { select: { messages: { where: { direction: "INBOUND" } } } },
    },
    take: 5000,
  });
  return calculerEntonnoir(leads.map((l) => ({ id: l.id, stage: l.stage, source: l.source, createdAt: l.createdAt, perduRaison: l.perduRaison, passages: l.etapesHistorique, aRepondu: l._count.messages > 0, validite: validiteEntonnoir(l) })));
}
