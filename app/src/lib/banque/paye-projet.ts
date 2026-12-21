/**
 * Combien le client a payé sur un projet (fiche du projet, rôles des finances ; virements clients).
 *
 *  attendu = total TTC des soumissions ACCEPTÉES du projet (toutes additionnées, lib/projects/soumissions-signees.ts)
 *            + avenants acceptés (HT → TTC, TPS 5 %, TVQ 9,975 %) ;
 *            sans soumission acceptée : total des factures du projet (hors brouillons et annulées) ;
 *  payé    = paiements REÇUS sur les factures du projet (ou de sa soumission)
 *          + dépôt marqué reçu s'il n'est PAS déjà dans une facture (aucune facture du montant du dépôt, et aucun
 *            paiement enregistré avant qu'il soit marqué reçu — sinon c'est ce paiement qui l'a marqué)
 *          + versements confirmés depuis la banque sans paiement enregistré (virements clients) ;
 *  rien n'est compté deux fois : un virement relié à un paiement (lienType PAYMENT) compte comme ce paiement seulement.
 * Ne révèle AUCUNE transaction bancaire : seulement des totaux (pas de banquePrivee).
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { TPS_RATE, TVQ_RATE } from "@/lib/taxes";
import { lireRapprochementClient } from "./virements-etat";
import { sommeAuCent, soumissionsSigneesParProjet } from "@/lib/projects/soumissions-signees";
import { momentsVersements, montantsVersements, versementsDe, versementsValides } from "@/lib/soumission-versements";

const r2 = (n: number) => Math.round(n * 100) / 100;
const egal = (a: number, b: number) => Math.abs(a - b) < 0.005;

export interface SoumissionPaye { numero: string; total: number; versements: number[] | null }

export interface EntreePaye {
  /** Soumission du plan (son dépôt est celui du démarrage), sinon la 1re signée. */
  soumission: SoumissionPaye | null;
  /** Autres soumissions acceptées du même projet : leurs versements suivent ceux de la première. */
  autresSoumissions?: SoumissionPaye[];
  /** Montants HT des avenants ACCEPTÉS. */
  avenantsHt: number[];
  /** Factures du projet (ou de sa soumission). */
  factures: { total: number; statut: string }[];
  /** Paiements REÇUS sur ces factures. */
  paiements: { montant: number; createdAt: Date }[];
  depot: { montant: number | null; recuLe: Date | null } | null;
  /** Versements confirmés depuis la banque, sans paiement enregistré. */
  versementsConfirmes: number[];
}

export interface LigneVersement {
  rang: number;
  libelle: string;
  moment: string;
  montant: number;
  paye: number;
  reste: number;
}

export interface PayeProjet {
  attenduTotal: number;
  paye: number;
  reste: number;
  prochainVersement: { rang: number; libelle: string; montant: number; moment: string } | null;
  versements: LigneVersement[];
  detail: { paiements: number; depotHorsFacture: number; versementsConfirmes: number; avenants: number; source: "soumission" | "factures" | "aucune"; soumission: string | null };
}

/** HT → TTC (taxes du Québec, arrondies chacune au cent). */
export const ttcDepuisHt = (ht: number) => r2(ht + r2(ht * TPS_RATE) + r2(ht * TVQ_RATE));

export function libelleVersement(rang: number, n: number): string {
  return rang === 1 ? `dépôt (versement 1 de ${n})` : `versement ${rang} de ${n}`;
}

/** Fonction PURE (testée). */
export function calculerPaye(e: EntreePaye): PayeProjet {
  const paiements = r2(e.paiements.reduce((s, p) => s + p.montant, 0));
  const factures = e.factures.filter((f) => f.statut !== "ANNULEE" && f.statut !== "BROUILLON");
  const d = e.depot;
  let depotHorsFacture = 0;
  if (d?.recuLe && d.montant && d.montant > 0) {
    const dansFacture = factures.some((f) => egal(f.total, d.montant!)) || e.paiements.some((p) => p.createdAt.getTime() <= d.recuLe!.getTime() + 60_000);
    if (!dansFacture) depotHorsFacture = r2(d.montant);
  }
  const versementsConfirmes = r2(e.versementsConfirmes.reduce((s, m) => s + m, 0));
  const paye = r2(paiements + depotHorsFacture + versementsConfirmes);
  const avenants = r2(e.avenantsHt.reduce((s, m) => s + ttcDepuisHt(m), 0));

  const versements: LigneVersement[] = [];
  let attenduTotal = 0;
  let source: PayeProjet["detail"]["source"] = "aucune";
  const soumissions = [e.soumission, ...(e.autresSoumissions ?? [])].filter((x): x is SoumissionPaye => !!x && x.total > 0);
  if (soumissions.length) {
    source = "soumission";
    attenduTotal = sommeAuCent([...soumissions.map((x) => r2(x.total)), avenants]);
    soumissions.forEach((sou, k) => {
      // Plusieurs soumissions : les lignes des suivantes sont nommées par leur numéro.
      const prefixe = k > 0 ? `${sou.numero} : ` : "";
      const v = sou.versements && versementsValides(sou.versements) ? sou.versements : null;
      if (v) {
        const montants = montantsVersements(sou.total, v);
        const moments = momentsVersements(v.length);
        montants.forEach((m, i) => versements.push({ rang: versements.length + 1, libelle: `${prefixe}${libelleVersement(i + 1, v.length)}`, moment: moments[i], montant: m, paye: 0, reste: m }));
      } else {
        // Soumission sans modalités de paiement : jamais de versements inventés, une seule ligne.
        versements.push({ rang: versements.length + 1, libelle: `soumission ${sou.numero}`, moment: "selon entente", montant: r2(sou.total), paye: 0, reste: r2(sou.total) });
      }
    });
    const n = versements.length;
    if (avenants > 0) versements.push({ rang: n + 1, libelle: "avenants", moment: "à la fin des travaux", montant: avenants, paye: 0, reste: avenants });
  } else if (factures.length) {
    source = "factures";
    attenduTotal = r2(factures.reduce((s, f) => s + f.total, 0));
  }

  // Ce qui est payé remplit les versements dans l'ordre.
  let reste = paye;
  for (const l of versements) {
    const p = r2(Math.min(l.montant, Math.max(0, reste)));
    l.paye = p;
    l.reste = r2(l.montant - p);
    reste = r2(reste - p);
  }
  const prochain = versements.find((l) => l.reste > 0.005) ?? null;
  return {
    attenduTotal,
    paye,
    reste: r2(Math.max(0, attenduTotal - paye)),
    prochainVersement: prochain ? { rang: prochain.rang, libelle: prochain.libelle, montant: prochain.reste, moment: prochain.moment } : null,
    versements,
    detail: { paiements, depotHorsFacture, versementsConfirmes, avenants, source, soumission: soumissions.length ? soumissions.map((x) => x.numero).join(" + ") : null },
  };
}

/** Versements (en %) d'une soumission, tels qu'à la génération (lib/projects/start.ts). null = pas de modalités. */
export function versementsDeSoumission(aiDraft: unknown): number[] | null {
  const b = (aiDraft as { draft?: { acomptePct?: unknown; versements?: unknown } } | null)?.draft;
  if (!b) return null;
  if (versementsValides(b.versements)) return b.versements;
  const pct = Number(b.acomptePct);
  return Number.isFinite(pct) && pct > 0 && pct < 100 ? versementsDe({ acomptePct: pct, versements: null }) : null;
}

type Db = PrismaClient;

/** Données d'un ou plusieurs projets (une lecture par table) → EntreePaye par projet. */
export async function entreesPaye(db: Db, projectIds: string[]): Promise<Map<string, EntreePaye>> {
  const out = new Map<string, EntreePaye>();
  if (!projectIds.length) return out;
  const [starts, signees, avenants] = await Promise.all([
    db.projectStart.findMany({ where: { projectId: { in: projectIds } }, select: { projectId: true, quoteId: true, acompteMontant: true, acompteRecuLe: true } }),
    soumissionsSigneesParProjet(db, projectIds),
    db.changeOrder.findMany({ where: { projectId: { in: projectIds }, status: "ACCEPTE" }, select: { projectId: true, montant: true } }),
  ]);
  // Soumission du plan (ProjectStart.quoteId) même si elle n'est plus ACCEPTE (comportement d'avant), puis les acceptées.
  const startQuoteIds = starts.map((s) => s.quoteId).filter((id) => ![...signees.values()].some((l) => l.some((q) => q.id === id)));
  const quotesStart = startQuoteIds.length
    ? await db.quote.findMany({ where: { id: { in: startQuoteIds } }, select: { id: true, projectId: true, numero: true, total: true, aiDraft: true } })
    : [];
  const soumissionsDe = (pid: string) => {
    const s = starts.find((x) => x.projectId === pid);
    const horsAcceptees = s ? quotesStart.filter((q) => q.id === s.quoteId).map((q) => ({ id: q.id, numero: q.numero, total: Number(q.total), aiDraft: q.aiDraft })) : [];
    return [...horsAcceptees, ...(signees.get(pid) ?? [])];
  };
  const quoteIds = projectIds.flatMap((p) => soumissionsDe(p).map((q) => q.id));
  const factures = await db.invoice.findMany({
    where: { OR: [{ projectId: { in: projectIds } }, ...(quoteIds.length ? [{ quoteId: { in: quoteIds } }] : [])] },
    select: { id: true, projectId: true, quoteId: true, total: true, statut: true, payments: { where: { sens: "RECU" }, select: { montant: true, createdAt: true } } },
  });
  const confirmes = await versementsConfirmesBanque(db, projectIds);
  for (const pid of projectIds) {
    const qs = soumissionsDe(pid);
    const ids = new Set(qs.map((q) => q.id));
    const s = starts.find((x) => x.projectId === pid);
    const fs = factures.filter((f) => f.projectId === pid || (f.quoteId != null && ids.has(f.quoteId)));
    const versPaye = (q: (typeof qs)[number]): SoumissionPaye => ({ numero: q.numero, total: q.total, versements: versementsDeSoumission(q.aiDraft) });
    out.set(pid, {
      soumission: qs[0] ? versPaye(qs[0]) : null,
      autresSoumissions: qs.slice(1).map(versPaye),
      avenantsHt: avenants.filter((a) => a.projectId === pid).map((a) => Number(a.montant)),
      factures: fs.map((f) => ({ total: Number(f.total), statut: f.statut })),
      paiements: fs.flatMap((f) => f.payments.map((p) => ({ montant: Number(p.montant), createdAt: p.createdAt }))),
      depot: s ? { montant: s.acompteMontant != null ? Number(s.acompteMontant) : null, recuLe: s.acompteRecuLe } : null,
      versementsConfirmes: confirmes.get(pid) ?? [],
    });
  }
  return out;
}

/**
 * Versements confirmés depuis la banque (BankTransaction.rapprochementClient.confirmation, type VERSEMENT) sans paiement
 * relié : seulement leurs montants attendus, par projet. Aucune autre donnée bancaire ne sort d'ici.
 */
async function versementsConfirmesBanque(db: Db, projectIds: string[]): Promise<Map<string, number[]>> {
  const txs = await db.bankTransaction.findMany({
    where: { lienType: null, montant: { gt: 0 }, NOT: { rapprochementClient: { equals: Prisma.AnyNull } } },
    select: { rapprochementClient: true },
  });
  const out = new Map<string, number[]>();
  const ids = new Set(projectIds);
  for (const t of txs) {
    const c = lireRapprochementClient(t.rapprochementClient).confirmation;
    if (!c) continue;
    for (const a of c.attendus) {
      if (a.type !== "VERSEMENT" || !a.projectId || !ids.has(a.projectId)) continue;
      out.set(a.projectId, [...(out.get(a.projectId) ?? []), a.montant]);
    }
  }
  return out;
}

/** Combien le client a payé sur ce projet (organisation courante). null si le projet est introuvable. */
export async function payeParProjet(projectId: string): Promise<PayeProjet | null> {
  const { prismaOrg } = await import("@/lib/organisation/db");
  const { db } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id: projectId }, select: { id: true } });
  if (!p) return null;
  const e = (await entreesPaye(db, [projectId])).get(projectId);
  return e ? calculerPaye(e) : null;
}
