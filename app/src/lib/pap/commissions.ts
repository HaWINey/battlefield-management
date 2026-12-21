/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §7 règles 2 et 3, T3.7) — commissions des vendeurs porte-à-porte.
 *
 * - Taux : VendeurPap.tauxCommission, sinon le réglage pap:commission:taux ; FIGÉ sur la commission à la signature.
 * - Calculée à la SIGNATURE d'une soumission (Quote → ACCEPTE : page de signature et devis.setQuoteStatus) si le lead a
 *   un vendeurPapId et qu'AUCUN lead ni soumission n'existait pour la même adresse dans les 12 mois précédant la
 *   création du lead PAP (sauf décision de l'admin : forcer).
 * - Base = sous-total AVANT TAXES de la soumission signée (options retenues comprises). Montant au cent.
 * - Cycle : CALCULEE → DUE (contrat payé au complet : factures non annulées de la soumission ou du projet toutes PAYEE et
 *   Σ ≥ total − 1 $, tâche quotidienne) → APPROUVEE (L'admin) → PAYEE (versée avec la paie) ; ANNULEE si la soumission est
 *   refusée, expirée ou revient en arrière. Une commission PAYEE n'est jamais annulée (avis seulement).
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { lireReglagesPap } from "./reglages";
import { normaliserAdresse } from "./lead";
import { CODE_STATUT } from "./statuts";
import { poserStatutAutomatique } from "./cognage";

export type StatutCommission = "CALCULEE" | "DUE" | "APPROUVEE" | "PAYEE" | "ANNULEE";
export const STATUTS_COMMISSION: readonly StatutCommission[] = ["CALCULEE", "DUE", "APPROUVEE", "PAYEE", "ANNULEE"];

/** Fenêtre d'antériorité (règle 2) : un lead ou une soumission pour la même adresse dans ces jours-là = pas de commission. */
export const JOURS_ANTERIORITE = 365;
/** Tolérance d'arrondi du paiement complet. */
export const TOLERANCE_PAIEMENT = 1;
const JOUR_MS = 86_400_000;

// ─── Calculs purs (testés au cent) ────────────────────────────────────────────

/** Montant = base × taux, arrondi au cent (demi vers le haut), sans erreur de virgule flottante. */
export function montantCommission(base: number, taux: number): number {
  const cents = Math.round(base * 100);
  const brut = Number((cents * taux).toFixed(6));
  return Math.round(brut) / 100;
}

/** Contrat payé au complet : au moins une facture non annulée, toutes PAYEE, et Σ des totaux ≥ total − 1 $. */
export function contratPaye(factures: { statut: string; total: number }[], totalSoumission: number): boolean {
  const valides = factures.filter((f) => f.statut !== "ANNULEE");
  if (!valides.length) return false;
  if (!valides.every((f) => f.statut === "PAYEE")) return false;
  const somme = valides.reduce((s, f) => s + Math.round(f.total * 100), 0);
  return somme >= Math.round((totalSoumission - TOLERANCE_PAIEMENT) * 100);
}

/** Règle 2 : la commission est attribuable si rien n'existait pour l'adresse dans les 12 mois AVANT le lead PAP. */
export function attribuable(creeLe: Date, anterieurs: { createdAt: Date }[]): boolean {
  const debut = creeLe.getTime() - JOURS_ANTERIORITE * JOUR_MS;
  return !anterieurs.some((a) => a.createdAt.getTime() >= debut && a.createdAt.getTime() < creeLe.getTime());
}

/** Taux effectif (pur) : propre au vendeur s'il en a un, sinon celui de l'entreprise. */
export function tauxEffectif(propre: number | null | undefined, defaut: number): number {
  return propre != null && Number.isFinite(propre) && propre >= 0 ? propre : defaut;
}

// ─── Base ─────────────────────────────────────────────────────────────────────

/** Contrat : taux du vendeur (VendeurPap.tauxCommission), sinon pap:commission:taux. */
export async function tauxPour(orgId: string, vendeurId: string): Promise<number> {
  const [profil, reglages] = await Promise.all([
    prismaPourOrg(prisma, orgId).vendeurPap.findFirst({ where: { userId: vendeurId }, select: { tauxCommission: true } }),
    lireReglagesPap(orgId),
  ]);
  return tauxEffectif(profil?.tauxCommission != null ? Number(profil.tauxCommission) : null, reglages.taux);
}

/** Leads et soumissions pour la même adresse (autres que ce lead), créés AVANT lui. */
async function anterieursMemeAdresse(orgId: string, lead: { id: string; address: string | null; clientId: string | null; createdAt: Date }): Promise<{ createdAt: Date }[]> {
  const adr = normaliserAdresse(lead.address);
  if (!adr) return [];
  const db = prismaPourOrg(prisma, orgId);
  const numero = adr.split(" ")[0];
  const depuis = new Date(lead.createdAt.getTime() - JOURS_ANTERIORITE * JOUR_MS);
  const [leads, clients] = await Promise.all([
    db.lead.findMany({ where: { id: { not: lead.id }, address: { startsWith: numero }, createdAt: { gte: depuis, lt: lead.createdAt } }, select: { id: true, address: true, createdAt: true } }),
    db.client.findMany({ where: { address: { startsWith: numero } }, select: { id: true, address: true } }),
  ]);
  const leadsAdr = leads.filter((l) => normaliserAdresse(l.address) === adr);
  const clientsAdr = clients.filter((c) => normaliserAdresse(c.address) === adr).map((c) => c.id);
  const quotes = await db.quote.findMany({
    where: {
      createdAt: { gte: depuis, lt: lead.createdAt },
      OR: [{ leadId: { in: leadsAdr.map((l) => l.id) } }, ...(clientsAdr.length ? [{ clientId: { in: clientsAdr } }] : [])],
    },
    select: { createdAt: true },
  });
  return [...leadsAdr, ...quotes];
}

export type ResultatCommission = { ok: true; commissionId: string; montant: number; deja: boolean } | { ok: false; raison: string };

/**
 * Contrat : commission d'une soumission signée. Idempotent (une commission par soumission). `forcer` : décision de l'admin
 * malgré un lead ou une soumission antérieure pour l'adresse.
 */
export async function calculerCommission(quoteId: string, orgId?: string, opts: { forcer?: boolean } = {}): Promise<ResultatCommission> {
  const org = orgId ?? (await getOrgId());
  const db = prismaPourOrg(prisma, org);
  const quote = await db.quote.findFirst({
    where: { id: quoteId, organizationId: org },
    select: { id: true, status: true, sousTotal: true, signedAt: true, lead: { select: { id: true, vendeurPapId: true, address: true, clientId: true, createdAt: true } } },
  });
  if (!quote) return { ok: false, raison: "Soumission introuvable." };
  if (quote.status !== "ACCEPTE") return { ok: false, raison: "Soumission non signée." };
  const lead = quote.lead;
  if (!lead?.vendeurPapId) return { ok: false, raison: "Lead sans vendeur porte-à-porte." };
  const existante = await db.commissionPap.findFirst({ where: { quoteId } });
  if (existante && existante.statut !== "ANNULEE") return { ok: true, commissionId: existante.id, montant: Number(existante.montant), deja: true };
  if (!opts.forcer && !attribuable(lead.createdAt, await anterieursMemeAdresse(org, lead))) {
    return { ok: false, raison: "Un lead ou une soumission existait déjà pour cette adresse dans les 12 mois : pas de commission (L'admin peut la forcer)." };
  }
  const base = Number(quote.sousTotal);
  const taux = await tauxPour(org, lead.vendeurPapId);
  const montant = montantCommission(base, taux);
  const data = {
    vendeurId: lead.vendeurPapId, leadId: lead.id, base: new Prisma.Decimal(base.toFixed(2)), taux: new Prisma.Decimal(taux.toFixed(6)),
    montant: new Prisma.Decimal(montant.toFixed(2)), statut: "CALCULEE", calculeeLe: quote.signedAt ?? new Date(), dueLe: null, payeeLe: null, annuleeLe: null,
    note: opts.forcer ? "Forcée par la gestion (antériorité ignorée)." : null,
  };
  const c = existante
    ? await db.commissionPap.update({ where: { id: existante.id }, data })
    : await db.commissionPap.create({ data: { organizationId: org, quoteId, ...data } }).catch(async (e) => {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return db.commissionPap.findFirstOrThrow({ where: { quoteId } });
        throw e;
      });
  await poserStatutAutomatique(org, lead.id, CODE_STATUT.vendu).catch((e) => journal.warn("[pap] statut Vendu", e));
  journal.info(`[pap] commission ${c.id} : ${montant.toFixed(2)} $ (${(taux * 100).toFixed(2)} % de ${base.toFixed(2)} $) pour la soumission ${quoteId}`);
  return { ok: true, commissionId: c.id, montant, deja: false };
}

/** Contrat : annule la commission d'une soumission (refusée, expirée, revenue en arrière). PAYEE : jamais annulée. */
export async function annulerCommission(quoteId: string, orgId?: string, motif = "Soumission annulée ou refusée."): Promise<boolean> {
  const org = orgId ?? (await getOrgId());
  const db = prismaPourOrg(prisma, org);
  const c = await db.commissionPap.findFirst({ where: { quoteId } });
  if (!c || c.statut === "ANNULEE") return false;
  if (c.statut === "PAYEE") {
    journal.warn(`[pap] commission ${c.id} déjà PAYÉE : soumission ${quoteId} annulée, ajustement à faire à la main`);
    return false;
  }
  await db.commissionPap.updateMany({ where: { id: c.id }, data: { statut: "ANNULEE", annuleeLe: new Date(), note: motif } });
  return true;
}

/**
 * Branchement au statut d'une soumission (page de signature, devis.setQuoteStatus) : ACCEPTE → calcul ; autre statut
 * alors qu'une commission existe → annulation. Au mieux : n'empêche jamais le changement de statut.
 */
export async function surStatutSoumission(quoteId: string, statut: string, orgId?: string): Promise<void> {
  try {
    if (statut === "ACCEPTE") {
      const r = await calculerCommission(quoteId, orgId);
      if (!r.ok && !/sans vendeur/.test(r.raison)) journal.info(`[pap] soumission ${quoteId} : ${r.raison}`);
    } else {
      await annulerCommission(quoteId, orgId, statut === "REFUSE" ? "Soumission refusée." : `Soumission repassée à ${statut}.`);
    }
  } catch (e) {
    journal.error(`[pap] commission de la soumission ${quoteId}`, e);
  }
}

/** Contrat : tâche quotidienne. CALCULEE → DUE quand le contrat est payé au complet. Renvoie le nombre passé à DUE. */
export async function verifierCommissionsDues(orgId: string, maintenant = new Date()): Promise<number> {
  const db = prismaPourOrg(prisma, orgId);
  const calculees = await db.commissionPap.findMany({ where: { statut: "CALCULEE" }, select: { id: true, quoteId: true } });
  let n = 0;
  for (const c of calculees) {
    const quote = await db.quote.findFirst({ where: { id: c.quoteId }, select: { total: true, projectId: true, status: true } });
    if (!quote) continue;
    if (quote.status !== "ACCEPTE") {
      await annulerCommission(c.quoteId, orgId, "Soumission plus signée.");
      continue;
    }
    const factures = await db.invoice.findMany({
      where: { OR: [{ quoteId: c.quoteId }, ...(quote.projectId ? [{ projectId: quote.projectId }] : [])] },
      select: { statut: true, total: true },
    });
    if (contratPaye(factures.map((f) => ({ statut: f.statut, total: Number(f.total) })), Number(quote.total))) {
      await db.commissionPap.updateMany({ where: { id: c.id, statut: "CALCULEE" }, data: { statut: "DUE", dueLe: maintenant } });
      n++;
    }
  }
  if (n) journal.info(`[pap] ${n} commission(s) devenue(s) due(s) (organisation ${orgId})`);
  return n;
}

/** Gestion : approuver une commission DUE (L'admin), puis la marquer PAYÉE (avec la période de paie, gardée dans la note). */
export async function approuverCommission(orgId: string, id: string): Promise<boolean> {
  const r = await prismaPourOrg(prisma, orgId).commissionPap.updateMany({ where: { id, statut: "DUE" }, data: { statut: "APPROUVEE" } });
  return r.count === 1;
}

export async function marquerCommissionPayee(orgId: string, id: string, periode: { debut: string; fin: string } | null, maintenant = new Date()): Promise<boolean> {
  const note = periode ? `Paie du ${periode.debut} au ${periode.fin}` : null;
  const r = await prismaPourOrg(prisma, orgId).commissionPap.updateMany({
    where: { id, statut: { in: ["DUE", "APPROUVEE"] } },
    data: { statut: "PAYEE", payeeLe: maintenant, ...(note ? { note } : {}) },
  });
  return r.count === 1;
}

// ─── Rapport de paie (T3.7) ───────────────────────────────────────────────────

export interface LignePaie {
  vendeurId: string;
  vendeur: string;
  heures: number;
  tauxHoraire: number | null;
  salaire: number | null;
  nbCommissions: number;
  commissions: number;
  total: number | null;
}

/** CSV (pur) du rapport de paie : séparateur « ; », décimales avec virgule (Excel en français), BOM UTF-8. */
export function csvPaie(lignes: LignePaie[], periode: { debut: string; fin: string }): string {
  const f = (n: number | null) => (n == null ? "" : n.toFixed(2).replace(".", ","));
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const tete = ["Période", "Vendeur", "Heures (pointage)", "Taux horaire", "Salaire", "Commissions dues (nb)", "Commissions dues ($)", "Total"];
  const corps = lignes.map((l) => [q(`${periode.debut} au ${periode.fin}`), q(l.vendeur), f(l.heures), f(l.tauxHoraire), f(l.salaire), String(l.nbCommissions), f(l.commissions), f(l.total)].join(";"));
  return "﻿" + [tete.join(";"), ...corps].join("\r\n") + "\r\n";
}

/**
 * Rapport de paie d'une période (dates « AAAA-MM-JJ », Québec, fin incluse) : heures du pointage (TimeClockEntry fermées)
 * × coût horaire de la ressource, plus les commissions DUE ou APPROUVÉE devenues dues au plus tard à la fin.
 */
export async function rapportPaie(orgId: string, debut: Date, fin: Date): Promise<LignePaie[]> {
  const db = prismaPourOrg(prisma, orgId);
  const vendeurs = await prisma.membership.findMany({ where: { organizationId: orgId, role: "VENDEUR_PAP" }, select: { user: { select: { id: true, name: true, email: true } } } });
  const avecCommissions = await db.commissionPap.findMany({ where: { statut: { in: ["DUE", "APPROUVEE"] }, dueLe: { lte: fin } }, select: { vendeurId: true, montant: true } });
  const ids = [...new Set([...vendeurs.map((v) => v.user.id), ...avecCommissions.map((c) => c.vendeurId)])];
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } });
  const ressources = await db.resource.findMany({ where: { userId: { in: ids }, type: "EMPLOYE" }, select: { id: true, userId: true, coutHoraire: true } });
  const entrees = await db.timeClockEntry.findMany({
    where: { resourceId: { in: ressources.map((r) => r.id) }, clockIn: { gte: debut, lte: fin }, clockOut: { not: null } },
    select: { resourceId: true, heuresTravaillees: true },
  });
  return users
    .map((u) => {
      const r = ressources.find((x) => x.userId === u.id);
      const heures = Math.round(entrees.filter((e) => e.resourceId === r?.id).reduce((s, e) => s + Number(e.heuresTravaillees ?? 0), 0) * 100) / 100;
      const tauxHoraire = r?.coutHoraire != null ? Number(r.coutHoraire) : null;
      const salaire = tauxHoraire != null ? Math.round(heures * tauxHoraire * 100) / 100 : null;
      const siennes = avecCommissions.filter((c) => c.vendeurId === u.id);
      const commissions = siennes.reduce((s, c) => s + Math.round(Number(c.montant) * 100), 0) / 100;
      return { vendeurId: u.id, vendeur: u.name ?? u.email ?? u.id, heures, tauxHoraire, salaire, nbCommissions: siennes.length, commissions, total: salaire != null ? Math.round((salaire + commissions) * 100) / 100 : null };
    })
    .sort((a, b) => a.vendeur.localeCompare(b.vendeur, "fr"));
}

// ─── Liste (gestion : tout ; vendeur : les siennes, sans la base de la soumission) ──────────────

export interface CommissionVue {
  id: string;
  vendeurId: string;
  vendeur: string;
  leadId: string;
  lead: string;
  quoteId: string;
  numero: string | null;
  /** Gestion seulement (null pour le vendeur : pas de montant de soumission). */
  base: number | null;
  taux: number;
  montant: number;
  statut: string;
  calculeeLe: string;
  dueLe: string | null;
  payeeLe: string | null;
  annuleeLe: string | null;
  note: string | null;
}

export async function listerCommissions(orgId: string, f: { vendeurId?: string | null; statut?: string | null; pourVendeur?: boolean } = {}): Promise<CommissionVue[]> {
  const db = prismaPourOrg(prisma, orgId);
  const cs = await db.commissionPap.findMany({
    where: { ...(f.vendeurId ? { vendeurId: f.vendeurId } : {}), ...(f.statut && STATUTS_COMMISSION.includes(f.statut as StatutCommission) ? { statut: f.statut } : {}) },
    orderBy: { calculeeLe: "desc" },
    take: 500,
    include: { lead: { select: { title: true } }, vendeur: { select: { name: true, email: true } } },
  });
  const quotes = await db.quote.findMany({ where: { id: { in: cs.map((c) => c.quoteId) } }, select: { id: true, numero: true } });
  return cs.map((c) => ({
    id: c.id, vendeurId: c.vendeurId, vendeur: c.vendeur.name ?? c.vendeur.email ?? "Vendeur", leadId: c.leadId, lead: c.lead.title, quoteId: c.quoteId,
    numero: quotes.find((q) => q.id === c.quoteId)?.numero ?? null, base: f.pourVendeur ? null : Number(c.base), taux: Number(c.taux), montant: Number(c.montant),
    statut: c.statut, calculeeLe: c.calculeeLe.toISOString(), dueLe: c.dueLe?.toISOString() ?? null, payeeLe: c.payeeLe?.toISOString() ?? null,
    annuleeLe: c.annuleeLe?.toISOString() ?? null, note: c.note,
  }));
}
