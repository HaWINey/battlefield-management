/**
 * Surveillance financière : détections DÉTERMINISTES (doublons, anomalies)
 * servies à la page « IA comptable » et à la vérification quotidienne du worker.
 */

import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { reglagesOrg } from "@/lib/reglages";
import { verifierInvariantsComptables } from "./invariants";
import { aujourdhuiQuebec } from "@/lib/fuseau-quebec";

export interface DoublonDepense {
  cle: string; // identifiant stable de la paire (pour ne pas ré-alerter)
  /** Ids des deux pièces, alignés sur `numeros` (liens cliquables). */
  ids: string[];
  fournisseur: string;
  total: number;
  dates: string[];
  numeros: string[];
  joursEcart: number;
}

export interface DoublonFacture {
  cle: string;
  /** Ids des deux pièces, alignés sur `numeros` (liens cliquables). */
  ids: string[];
  client: string;
  total: number;
  dates: string[];
  numeros: string[];
}

export interface Anomalie {
  type: "TAXE_INCOHERENTE" | "BANQUE_NEGATIVE" | "AR_AGE" | "DEPENSE_ELEVEE";
  gravite: "info" | "attention" | "critique";
  message: string;
  /** Lien vers la pièce ou le rapport concerné. */
  href?: string;
}

export interface FinanceWatchReport {
  generatedAt: string;
  doublonsDepenses: DoublonDepense[];
  doublonsFactures: DoublonFacture[];
  anomalies: Anomalie[];
}

const d2 = (v: unknown) => Math.round(Number(v) * 100) / 100;

/** Dépenses suspectes : même fournisseur, même total, à ≤ 7 jours d'écart. */
export async function detectDoublonsDepenses(organizationId?: string): Promise<DoublonDepense[]> {
  const db = prismaPourOrg(prisma, organizationId ?? (await getOrgId()));
  const expenses = await db.expense.findMany({
    select: { id: true, numero: true, date: true, total: true, vendor: { select: { nom: true } } },
    orderBy: { date: "asc" },
  });
  const parCle = new Map<string, typeof expenses>();
  for (const e of expenses) {
    if (!e.vendor || Number(e.total) <= 0) continue;
    const cle = `${e.vendor.nom.toLowerCase()}|${d2(e.total).toFixed(2)}`;
    const arr = parCle.get(cle) ?? [];
    arr.push(e);
    parCle.set(cle, arr);
  }
  const out: DoublonDepense[] = [];
  for (const groupe of parCle.values()) {
    if (groupe.length < 2) continue;
    for (let i = 1; i < groupe.length; i++) {
      const a = groupe[i - 1];
      const b = groupe[i];
      const jours = Math.abs(b.date.getTime() - a.date.getTime()) / 86400000;
      if (jours <= 7) {
        out.push({
          cle: `dep:${a.id}:${b.id}`,
          ids: [a.id, b.id],
          fournisseur: b.vendor!.nom,
          total: d2(b.total),
          dates: [a.date.toISOString().slice(0, 10), b.date.toISOString().slice(0, 10)],
          numeros: [a.numero, b.numero],
          joursEcart: Math.round(jours),
        });
      }
    }
  }
  return out;
}

/** Factures clients suspectes : même client, même total, à ≤ 30 jours. */
export async function detectDoublonsFactures(organizationId?: string): Promise<DoublonFacture[]> {
  const db = prismaPourOrg(prisma, organizationId ?? (await getOrgId()));
  const invoices = await db.invoice.findMany({
    where: { statut: { not: "ANNULEE" } },
    select: { id: true, numero: true, date: true, total: true, client: { select: { name: true } } },
    orderBy: { date: "asc" },
  });
  const parCle = new Map<string, typeof invoices>();
  for (const f of invoices) {
    if (Number(f.total) <= 0) continue;
    const cle = `${f.client.name.toLowerCase()}|${d2(f.total).toFixed(2)}`;
    const arr = parCle.get(cle) ?? [];
    arr.push(f);
    parCle.set(cle, arr);
  }
  const out: DoublonFacture[] = [];
  for (const groupe of parCle.values()) {
    if (groupe.length < 2) continue;
    for (let i = 1; i < groupe.length; i++) {
      const a = groupe[i - 1];
      const b = groupe[i];
      if (Math.abs(b.date.getTime() - a.date.getTime()) / 86400000 <= 30) {
        out.push({
          cle: `fac:${a.id}:${b.id}`,
          ids: [a.id, b.id],
          client: b.client.name,
          total: d2(b.total),
          dates: [a.date.toISOString().slice(0, 10), b.date.toISOString().slice(0, 10)],
          numeros: [a.numero, b.numero],
        });
      }
    }
  }
  return out;
}

/** Anomalies : taxes incohérentes, banque à découvert, comptes clients âgés. */
export async function detectAnomalies(organizationId?: string): Promise<Anomalie[]> {
  const db = prismaPourOrg(prisma, organizationId ?? (await getOrgId()));
  const out: Anomalie[] = [];

  // Taxes incohérentes sur les dépenses (TPS présente mais loin de ~5 %)
  const expenses = await db.expense.findMany({
    select: { id: true, numero: true, montant: true, tps: true, tvq: true, vendor: { select: { nom: true } } },
  });
  for (const e of expenses) {
    const m = Number(e.montant);
    const tps = Number(e.tps);
    if (m > 0 && tps > 0) {
      const taux = tps / m;
      if (taux > 0.065 || taux < 0.035) {
        out.push({
          type: "TAXE_INCOHERENTE",
          gravite: "attention",
          message: `${e.numero} (${e.vendor?.nom ?? "?"}) : TPS ${tps.toFixed(2)} $ = ${(taux * 100).toFixed(1)} % du sous-total (attendu ~5 %).`,
          href: `/comptabilite/depenses/${e.id}`,
        });
      }
    }
  }

  // Solde de trésorerie négatif
  const treso = await db.account.findMany({ where: { sousType: "Trésorerie" } });
  for (const c of treso) {
    const agg = await db.journalLine.aggregate({
      _sum: { debit: true, credit: true },
      where: { accountId: c.id, journalEntry: { statut: "COMPTABILISE" } },
    });
    const solde = d2(Number(agg._sum?.debit ?? 0) - Number(agg._sum?.credit ?? 0));
    if (solde < 0) {
      out.push({
        type: "BANQUE_NEGATIVE",
        gravite: "critique",
        message: `${c.numero} ${c.nom} : solde négatif de ${solde.toFixed(2)} $ au grand livre.`,
        href: "/comptabilite/rapports/grand-livre",
      });
    }
  }

  // Factures clients impayées depuis plus de 45 jours
  const vieilles = await db.invoice.findMany({
    where: { statut: { in: ["ENVOYEE", "EN_RETARD"] }, date: { lt: new Date(Date.now() - 45 * 86400000) } },
    select: { id: true, numero: true, total: true, date: true, client: { select: { name: true } }, payments: { select: { montant: true } } },
  });
  for (const f of vieilles) {
    const du = d2(Number(f.total) - f.payments.reduce((s, p) => s + Number(p.montant), 0));
    if (du > 0) {
      out.push({
        type: "AR_AGE",
        gravite: "attention",
        message: `Facture ${f.numero} (${f.client.name}) : ${du.toFixed(2)} $ impayé depuis le ${f.date.toISOString().slice(0, 10)}.`,
        href: `/comptabilite/factures/${f.id}`,
      });
    }
  }

  // Dépense anormalement élevée vs la moyenne de son fournisseur (≥ 5×, min 500 $)
  const parVendor = new Map<string, { id: string; total: number }[]>();
  for (const e of expenses) {
    const nom = e.vendor?.nom;
    if (!nom) continue;
    const arr = parVendor.get(nom) ?? [];
    arr.push({ id: e.id, total: Number(e.montant) + Number(e.tps) + Number(e.tvq) });
    parVendor.set(nom, arr);
  }
  for (const [nom, items] of parVendor.entries()) {
    if (items.length < 4) continue;
    const maxItem = items.reduce((a, b) => (b.total > a.total ? b : a));
    const max = maxItem.total;
    const moyenneSansMax = (items.reduce((s, v) => s + v.total, 0) - max) / (items.length - 1);
    if (max >= 500 && moyenneSansMax > 0 && max / moyenneSansMax >= 5) {
      out.push({
        type: "DEPENSE_ELEVEE",
        gravite: "info",
        message: `${nom} : une dépense de ${max.toFixed(2)} $ vs une moyenne habituelle de ${moyenneSansMax.toFixed(2)} $ — à valider.`,
        href: `/comptabilite/depenses/${maxItem.id}`,
      });
    }
  }

  return out;
}

export async function runFinanceWatch(): Promise<FinanceWatchReport> {
  const [doublonsDepenses, doublonsFactures, anomalies] = await Promise.all([
    detectDoublonsDepenses(),
    detectDoublonsFactures(),
    detectAnomalies(),
  ]);
  return { generatedAt: new Date().toISOString(), doublonsDepenses, doublonsFactures, anomalies };
}

/**
 * Vérification quotidienne (appelée par le worker) : une fois par jour,
 * alerte (Todo) pour tout NOUVEAU doublon jamais signalé.
 */
export async function dailyFinanceWatch(now = new Date()): Promise<number> {
  const KEY = "financeWatch:etat";
  const today = aujourdhuiQuebec(now);
  const reglages = await reglagesOrg();
  const setting = await reglages.lire(KEY);
  const etat: { lastRun?: string; signales?: string[] } = setting !== null ? JSON.parse(setting) : {};
  if (etat.lastRun === today) return 0;

  const report = await runFinanceWatch();
  const signales = new Set(etat.signales ?? []);
  const nouveaux: string[] = [];

  for (const d of report.doublonsDepenses) {
    if (signales.has(d.cle)) continue;
    signales.add(d.cle);
    nouveaux.push(`Dépense en double possible : ${d.fournisseur} — ${d.total.toFixed(2)} $ (${d.numeros.join(" et ")}, ${d.dates.join(" / ")})`);
  }
  for (const f of report.doublonsFactures) {
    if (signales.has(f.cle)) continue;
    signales.add(f.cle);
    nouveaux.push(`Facture en double possible : ${f.client} — ${f.total.toFixed(2)} $ (${f.numeros.join(" et ")})`);
  }

  // Étape 0 R5 — invariants : balance globale nulle, soldes des rapports = soldes des lignes.
  const inv = await verifierInvariantsComptables(prisma);
  if (inv.balanceGlobale !== "0.00" || inv.ecarts.length || !inv.equilibreRapport) {
    const detail = `balance globale ${inv.balanceGlobale} ; écarts rapport/lignes : ${inv.ecarts.map((e) => `${e.compte} (${e.lignes} ≠ ${e.rapport})`).join(", ") || "aucun"}`;
    journal.error("[comptabilite] invariants violés :", detail);
    nouveaux.push(`INVARIANT COMPTABLE VIOLÉ — ${detail}`);
  }

  if (nouveaux.length) {
    await prismaPourOrg(prisma, await getOrgId()).todo.create({
      data: {
        organizationId: await getOrgId(),
        titre: `🧮 IA comptable : ${nouveaux.length} doublon(s) possible(s) détecté(s)`,
        description: nouveaux.join("\n") + "\n\nVérifier dans Comptabilité → IA comptable.",
        priorite: "HAUTE",
        statut: "A_FAIRE",
      },
    });
  }

  const value = JSON.stringify({ lastRun: today, signales: Array.from(signales).slice(-500) });
  await reglages.ecrire(KEY, value);
  return nouveaux.length;
}
