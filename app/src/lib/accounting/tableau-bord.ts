import { Prisma } from "@prisma/client";
import { exigerAccesBanque } from "@/lib/finances-privees/verrou";
import { etatResultats, sommaireTaxes } from "./reports";
import { aujourdhuiQuebec, jourComptable, partiesQuebec } from "@/lib/fuseau-quebec";
import { estFactureDeSoumission, resteAFacturer } from "@/lib/projects/versements";

/**
 * Données du tableau de bord comptable (lot 1 du plan « façon QuickBooks ») et des trimestres TPS/TVQ.
 * Lecture seule ; le client reçu est celui de l'organisation (prismaPourOrg / prismaOrg).
 * Exemple déclare la TPS/TVQ aux 3 mois (décision de l'admin, 2026-11-23) : trimestres civils, échéance = fin du mois suivant.
 */

type Db = Prisma.TransactionClient;
const n = (v: Prisma.Decimal | number | null | undefined) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;
const JOUR = 86400000;
const MOIS_COURT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

// ── TPS/TVQ par trimestre ────────────────────────────────────────────────────

export interface Trimestre {
  annee: number;
  numero: 1 | 2 | 3 | 4;
  label: string;
  du: string;
  au: string;
  echeance: string;
  etat: "a_venir" | "en_cours" | "a_produire" | "passee";
  tpsPercue: number;
  cti: number;
  tpsNette: number;
  tvqPercue: number;
  rti: number;
  tvqNette: number;
  aRemettre: number;
  /** Remises de taxes enregistrées au grand livre dans le trimestre (à part de la taxe perçue, L2B-20). */
  remises: number;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

// Bornes en jours UTC (les pièces sont datées à midi ou minuit UTC de leur jour de Québec : lib/fuseau-quebec.ts).
export function bornesTrimestre(annee: number, numero: number) {
  const de = new Date(Date.UTC(annee, (numero - 1) * 3, 1));
  const finExcl = new Date(Date.UTC(annee, numero * 3, 1));
  const a = new Date(finExcl.getTime() - 1);
  const echeance = new Date(Date.UTC(annee, numero * 3 + 1, 1) - 1); // dernier jour du mois suivant
  return { de, a, echeance };
}

/** Trimestre civil de « maintenant », lu en heure de Québec (le 31 mars à 21 h est encore au T1). */
export function trimestreDe(maintenant = new Date()): { annee: number; numero: number } {
  const q = partiesQuebec(maintenant);
  return { annee: q.annee, numero: Math.floor((q.mois - 1) / 3) + 1 };
}

/** État d'un trimestre à une date : comparé au JOUR de Québec de « maintenant » (midi UTC), pas à l'instant UTC. */
export function etatTrimestre(annee: number, numero: number, maintenant = new Date()): Trimestre["etat"] {
  const { de, a, echeance } = bornesTrimestre(annee, numero);
  const jour = jourComptable(maintenant);
  return jour < de ? "a_venir" : jour <= a ? "en_cours" : jour <= echeance ? "a_produire" : "passee";
}

export async function trimestresTaxes(db: Db, annee: number, maintenant = new Date()): Promise<Trimestre[]> {
  const out: Trimestre[] = [];
  for (const numero of [1, 2, 3, 4] as const) {
    const { de, a, echeance } = bornesTrimestre(annee, numero);
    const etat = etatTrimestre(annee, numero, maintenant);
    const t = etat === "a_venir" ? null : await sommaireTaxes(db, { dateFrom: de, dateTo: a });
    out.push({
      annee, numero, label: `T${numero} ${annee}`, du: ymd(de), au: ymd(a), echeance: ymd(echeance), etat,
      tpsPercue: r2(n(t?.tpsPercue)), cti: r2(n(t?.cti)), tpsNette: r2(n(t?.tpsNette)),
      tvqPercue: r2(n(t?.tvqPercue)), rti: r2(n(t?.rti)), tvqNette: r2(n(t?.tvqNette)), aRemettre: r2(n(t?.aRemettre)),
      remises: r2(n(t?.remises)),
    });
  }
  return out;
}

/** Prochaine déclaration à produire : le trimestre terminé dont l'échéance n'est pas passée, sinon le trimestre en cours. */
export async function prochaineRemise(db: Db, maintenant = new Date()): Promise<Trimestre> {
  const { annee: y, numero: q } = trimestreDe(maintenant);
  const precedent = q === 1 ? { y: y - 1, q: 4 } : { y, q: q - 1 };
  const { echeance } = bornesTrimestre(precedent.y, precedent.q);
  const cible = jourComptable(maintenant) <= echeance ? precedent : { y, q };
  const ts = await trimestresTaxes(db, cible.y, maintenant);
  return ts[cible.q - 1];
}

// ── Tableau de bord ──────────────────────────────────────────────────────────

export interface SegmentArgent { cle: string; label: string; montant: number; nombre: number; href: string; ton: "neutre" | "attention" | "alerte" | "positif" }

export interface DonneesTableauBord {
  ventes: SegmentArgent[];
  achats: SegmentArgent[];
  mensuel: { mois: string; produits: number; charges: number; net: number }[];
  annee: { produits: number; charges: number; net: number };
  depensesCategories: { numero: string; nom: string; montant: number; id: string | null }[];
  depensesTotal: number;
  tresorerie: { label: string; entrees: number; sorties: number }[];
  banque: null | {
    comptes: { id: string; nom: string; carte: boolean; soldeLivre: number; soldeBanque: number | null; soldeLe: string | null; aClasser: number }[];
    aClasser: number;
  };
  aFaire: { label: string; detail?: string; href: string; ton: "attention" | "alerte" | "neutre" }[];
  taxes: Trimestre;
}

type Ouverte = { total: Prisma.Decimal; dateEcheance: Date | null; date: Date; payments: { montant: Prisma.Decimal }[] };
const soldeDe = (f: Ouverte) => n(f.total) - f.payments.reduce((s, p) => s + n(p.montant), 0);

/** Prochaines occurrences d'un récurrent dans [debut, fin[. */
function occurrences(prochaine: Date, frequence: string, debut: Date, fin: Date): Date[] {
  const pas = frequence === "TRIMESTRIEL" ? 3 : frequence === "SEMESTRIEL" ? 6 : frequence === "ANNUEL" ? 12 : 1;
  const out: Date[] = [];
  let d = new Date(prochaine);
  for (let i = 0; i < 24 && d < fin; i++) {
    if (d >= debut) out.push(new Date(d));
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + pas, d.getUTCDate(), d.getUTCHours()));
  }
  return out;
}

export async function donneesTableauBord(
  db: Db,
  opts: { banque: boolean; periodeDepenses?: { de: Date; a: Date }; maintenant?: Date } ,
): Promise<DonneesTableauBord> {
  const now = opts.maintenant ?? new Date();
  const il30 = new Date(now.getTime() - 30 * JOUR);
  // « Maintenant » en heure de Québec ; bornes en jours UTC (dates des pièces : midi ou minuit UTC de leur jour).
  const { annee: y, mois: moisQc } = partiesQuebec(now);
  const m = moisQc - 1;
  const le1er = (annee: number, mois: number) => new Date(Date.UTC(annee, mois, 1));
  const finAujourdhui = new Date(`${aujourdhuiQuebec(now)}T23:59:59.999Z`);

  // ── Barres d'argent ──
  const [nonFactures, facturesOuvertes, recus30, billsOuvertes, emis30, depenses30] = await Promise.all([
    db.quote.findMany({ where: { status: "ACCEPTE", invoice: { is: null } }, select: { total: true, numero: true, projectId: true } }),
    db.invoice.findMany({ where: { statut: { in: ["ENVOYEE", "EN_RETARD"] } }, select: { total: true, date: true, dateEcheance: true, payments: { select: { montant: true } } } }),
    db.payment.aggregate({ where: { sens: "RECU", date: { gte: il30 } }, _sum: { montant: true }, _count: { _all: true } }),
    db.bill.findMany({ where: { statut: { in: ["A_PAYER", "EN_RETARD"] } }, select: { total: true, date: true, dateEcheance: true, payments: { select: { montant: true } } } }),
    db.payment.aggregate({ where: { sens: "EMIS", date: { gte: il30 } }, _sum: { montant: true }, _count: { _all: true } }),
    db.expense.aggregate({ where: { date: { gte: il30 } }, _sum: { total: true }, _count: { _all: true } }),
  ]);
  // L2B-18 : « Non facturé » = total de la soumission − ses factures de versement non annulées (plus le total entier).
  // Une seule lecture des factures de versement des projets concernés (pas une requête par soumission).
  const projetsNonFactures = [...new Set(nonFactures.map((q) => q.projectId).filter((x): x is string => !!x))];
  const facturesProjets = projetsNonFactures.length
    ? await db.invoice.findMany({
      where: { projectId: { in: projetsNonFactures }, quoteId: null, statut: { not: "ANNULEE" } },
      select: { projectId: true, total: true, notes: true, lignes: { select: { description: true } } },
    })
    : [];
  const restesNonFactures = nonFactures
    .map((q) => resteAFacturer(n(q.total), facturesProjets
      .filter((f) => f.projectId === q.projectId && estFactureDeSoumission([f.notes, ...f.lignes.map((l) => l.description)], q.numero))
      .map((f) => ({ total: n(f.total) }))))
    .filter((x) => x > 0.004);
  const retard = (f: Ouverte) => !!f.dateEcheance && f.dateEcheance < now;
  const fo = facturesOuvertes.filter((f) => soldeDe(f) > 0.004);
  const bo = billsOuvertes.filter((f) => soldeDe(f) > 0.004);
  const somme = (xs: Ouverte[]) => r2(xs.reduce((s, f) => s + soldeDe(f), 0));

  const ventes: SegmentArgent[] = [
    { cle: "non_facture", label: "Non facturé", montant: r2(restesNonFactures.reduce((s, x) => s + x, 0)), nombre: restesNonFactures.length, href: "/devis", ton: "neutre" },
    { cle: "ouvert", label: "Ouvert", montant: somme(fo.filter((f) => !retard(f))), nombre: fo.filter((f) => !retard(f)).length, href: "/comptabilite/factures?statut=ouvertes", ton: "attention" },
    { cle: "retard", label: "En retard", montant: somme(fo.filter(retard)), nombre: fo.filter(retard).length, href: "/comptabilite/factures?statut=en_retard", ton: "alerte" },
    { cle: "paye", label: "Payé (30 jours)", montant: r2(n(recus30._sum.montant)), nombre: recus30._count._all, href: "/comptabilite/ventes/paiements?periode=mois", ton: "positif" },
  ];
  const achats: SegmentArgent[] = [
    { cle: "ouvert", label: "À payer", montant: somme(bo.filter((f) => !retard(f))), nombre: bo.filter((f) => !retard(f)).length, href: "/comptabilite/fournisseurs?statut=ouvertes", ton: "attention" },
    { cle: "retard", label: "En retard", montant: somme(bo.filter(retard)), nombre: bo.filter(retard).length, href: "/comptabilite/fournisseurs?statut=en_retard", ton: "alerte" },
    {
      cle: "paye", label: "Payé (30 jours)", montant: r2(n(emis30._sum.montant) + n(depenses30._sum.total)), nombre: emis30._count._all + depenses30._count._all,
      href: "/comptabilite/depenses?periode=mois", ton: "positif",
    },
  ];

  // ── Résultat mois par mois (12 mois) ──
  // Les 12 mois, l'année, la période des dépenses et les récurrents sont indépendants : une seule vague (L10-04).
  const mois = Array.from({ length: 12 }, (_, i) => le1er(y, m - 11 + i));
  const pd = opts.periodeDepenses ?? { de: le1er(y, 0), a: finAujourdhui };
  const [resultats, ra, rd, recurrents] = await Promise.all([
    Promise.all(mois.map((d) => etatResultats(db, { dateFrom: d, dateTo: new Date(le1er(d.getUTCFullYear(), d.getUTCMonth() + 1).getTime() - 1) }))),
    etatResultats(db, { dateFrom: le1er(y, 0), dateTo: finAujourdhui }),
    etatResultats(db, { dateFrom: pd.de, dateTo: pd.a }),
    db.recurringExpense.findMany({ where: { actif: true }, select: { montant: true, frequence: true, prochaineDate: true } }),
  ]);
  const mensuel = mois.map((d, i) => ({
    mois: `${MOIS_COURT[d.getUTCMonth()]}${d.getUTCMonth() === 0 || i === 0 ? ` ${String(d.getUTCFullYear()).slice(2)}` : ""}`,
    produits: r2(n(resultats[i].totalProduits)),
    charges: r2(n(resultats[i].totalCharges)),
    net: r2(n(resultats[i].resultatNet)),
  }));

  // ── Dépenses par catégorie ──
  const tries = [...rd.charges].sort((a, b) => n(b.montant) - n(a.montant));
  const comptesCharges = await db.account.findMany({ where: { numero: { in: tries.slice(0, 7).map((c) => c.numero) } }, select: { id: true, numero: true } });
  const idDe = new Map(comptesCharges.map((c) => [c.numero, c.id]));
  const depensesCategories = tries.slice(0, 7).map((c) => ({ numero: c.numero, nom: c.nom, montant: r2(n(c.montant)), id: idDe.get(c.numero) ?? null }));
  const reste = tries.slice(7).reduce((s, c) => s + n(c.montant), 0);
  if (reste > 0) depensesCategories.push({ numero: "", nom: `Autres (${tries.length - 7})`, montant: r2(reste), id: null });

  // ── Trésorerie prévue sur 90 jours ──
  const tranches = [0, 1, 2].map((i) => ({ de: new Date(now.getTime() + i * 30 * JOUR), a: new Date(now.getTime() + (i + 1) * 30 * JOUR) }));
  const tranche = (d: Date) => { const i = Math.floor((d.getTime() - now.getTime()) / (30 * JOUR)); return i < 0 ? 0 : i; };
  const tresorerie = tranches.map((t, i) => ({ label: i === 0 ? "30 prochains jours" : `${i * 30 + 1} à ${(i + 1) * 30} jours`, entrees: 0, sorties: 0 }));
  for (const f of fo) { const i = tranche(f.dateEcheance ?? f.date); if (i < 3) tresorerie[i].entrees += soldeDe(f); }
  for (const f of bo) { const i = tranche(f.dateEcheance ?? f.date); if (i < 3) tresorerie[i].sorties += soldeDe(f); }
  for (const rc of recurrents) {
    for (const d of occurrences(rc.prochaineDate, rc.frequence, new Date(now.getTime() - 60 * JOUR), tranches[2].a)) tresorerie[tranche(d)].sorties += n(rc.montant);
  }
  for (const t of tresorerie) { t.entrees = r2(t.entrees); t.sorties = r2(t.sorties); }

  // ── Banque (responsable seulement) ──
  let banque: DonneesTableauBord["banque"] = null;
  let aClasserTotal = 0;
  if (opts.banque) {
    await exigerAccesBanque(); // plan 20 : soldes et transactions = responsable seulement (même si l'appelant a déjà vérifié)
    const comptes = await db.bankAccount.findMany({ orderBy: { nom: "asc" }, select: { id: true, nom: true, accountId: true, soldeBanque: true, soldeLe: true, account: { select: { type: true } } } });
    const [sommes, classer] = await Promise.all([
      db.journalLine.groupBy({ by: ["accountId"], where: { accountId: { in: comptes.map((c) => c.accountId) }, journalEntry: { statut: "COMPTABILISE" } }, _sum: { debit: true, credit: true } }),
      db.bankTransaction.groupBy({ by: ["bankAccountId"], where: { statut: { in: ["A_CLASSER", "PROPOSE"] } }, _count: { _all: true } }),
    ]);
    const s = new Map(sommes.map((x) => [x.accountId, n(x._sum.debit) - n(x._sum.credit)]));
    const c = new Map(classer.map((x) => [x.bankAccountId, x._count._all]));
    banque = {
      comptes: comptes.map((b) => ({
        id: b.id, nom: b.nom, carte: b.account.type === "PASSIF",
        // Carte de crédit (passif) : solde positif = montant dû, comme la trésorerie en direct.
        soldeLivre: r2((b.account.type === "PASSIF" ? -1 : 1) * (s.get(b.accountId) ?? 0)),
        soldeBanque: b.soldeBanque === null ? null : r2(n(b.soldeBanque)), soldeLe: b.soldeLe ? b.soldeLe.toISOString() : null, aClasser: c.get(b.id) ?? 0,
      })),
      aClasser: [...c.values()].reduce((a, b) => a + b, 0),
    };
    aClasserTotal = banque.aClasser;
  }

  // ── À faire ──
  const taxes = await prochaineRemise(db, now);
  const [brouillonsFc, sansRecu, cloture] = await Promise.all([
    db.invoice.count({ where: { statut: "BROUILLON" } }),
    db.expense.count({ where: { receiptDocumentId: null, date: { gte: le1er(y, m - 2) } } }),
    db.periodClosing.findFirst({ orderBy: { dateCloture: "desc" }, select: { dateCloture: true } }),
  ]);
  const semaine = new Date(now.getTime() + 7 * JOUR);
  const fmt = new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD" });
  const aFaire: DonneesTableauBord["aFaire"] = [];
  const fr = fo.filter(retard);
  if (fr.length) aFaire.push({ label: `${fr.length} facture${fr.length > 1 ? "s" : ""} client en retard`, detail: fmt.format(somme(fr)), href: "/comptabilite/factures?statut=en_retard", ton: "alerte" });
  const bSemaine = bo.filter((f) => f.dateEcheance && f.dateEcheance <= semaine);
  if (bSemaine.length) aFaire.push({ label: `${bSemaine.length} facture${bSemaine.length > 1 ? "s" : ""} fournisseur à payer d'ici 7 jours`, detail: fmt.format(somme(bSemaine)), href: "/comptabilite/fournisseurs?statut=ouvertes", ton: "attention" });
  if (aClasserTotal) aFaire.push({ label: `${aClasserTotal} transaction${aClasserTotal > 1 ? "s" : ""} bancaire${aClasserTotal > 1 ? "s" : ""} à classer`, href: "/comptabilite/banque/classer", ton: "attention" });
  if (brouillonsFc) aFaire.push({ label: `${brouillonsFc} facture${brouillonsFc > 1 ? "s" : ""} en brouillon à envoyer`, href: "/comptabilite/factures?statut=BROUILLON", ton: "neutre" });
  if (sansRecu) aFaire.push({ label: `${sansRecu} dépense${sansRecu > 1 ? "s" : ""} récente${sansRecu > 1 ? "s" : ""} sans reçu`, detail: "depuis 2 mois", href: "/comptabilite/depenses?statut=sans_recu", ton: "neutre" });
  if (taxes.etat === "a_produire") {
    aFaire.push({ label: `Déclaration TPS/TVQ ${taxes.label} à produire`, detail: `${fmt.format(taxes.aRemettre)} avant le ${taxes.echeance}`, href: "/comptabilite/taxes", ton: new Date(taxes.echeance).getTime() - now.getTime() < 14 * JOUR ? "alerte" : "attention" });
  }
  const finMoisPasse = new Date(le1er(y, m).getTime() - 1);
  if (!cloture || cloture.dateCloture < le1er(y, m - 1)) {
    aFaire.push({ label: `Clôturer ${MOIS_COURT[finMoisPasse.getUTCMonth()]} ${finMoisPasse.getUTCFullYear()}`, detail: cloture ? `dernière clôture : ${cloture.dateCloture.toISOString().slice(0, 10)}` : "aucune clôture", href: "/comptabilite/cloture", ton: "neutre" });
  }

  return {
    ventes, achats, mensuel,
    annee: { produits: r2(n(ra.totalProduits)), charges: r2(n(ra.totalCharges)), net: r2(n(ra.resultatNet)) },
    depensesCategories, depensesTotal: r2(n(rd.totalCharges)), tresorerie, banque, aFaire, taxes,
  };
}
