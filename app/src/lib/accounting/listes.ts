import { Prisma, type BillStatut, type InvoiceStatut } from "@prisma/client";
import { billStatutLabel, billStatutVariant, invoiceStatutLabel, invoiceStatutVariant } from "./labels";
import { partiesQuebec } from "@/lib/fuseau-quebec";

/**
 * Listes du module Comptabilité (lot 0 du plan « façon QuickBooks ») : pagination côté serveur, tri, filtre de
 * période, de statut et recherche, totaux de la vue filtrée. Une seule définition par liste, lue par la page,
 * par l'export Excel (/api/export/compta/[liste]) et par l'outil MCP `liste_comptable`.
 * Le client reçu est celui de l'organisation (prismaPourOrg / prismaOrg) : aucune lecture hors de l'entreprise.
 */

type Db = Prisma.TransactionClient;
type Variant = "default" | "secondary" | "destructive" | "outline";

export const TAILLE_PAGE = 50;
/** Plafond de l'export (et de l'outil MCP en mode « tout »). */
export const MAX_EXPORT = 10000;

export type TypeColonne = "texte" | "date" | "montant" | "badge" | "nombre";

export interface Colonne {
  cle: string;
  label: string;
  type?: TypeColonne;
  /** Clé de tri (absente = colonne non triable). */
  tri?: string;
  /** Cachée sur téléphone. */
  secondaire?: boolean;
  /** La cellule est un lien vers la fiche de la ligne. */
  lien?: boolean;
}

export interface Ligne {
  id: string;
  href?: string;
  valeurs: Record<string, string | number | null>;
  badges?: Record<string, { label: string; variant: Variant }>;
  /** Petit pictogramme après la 1re cellule (ex. reçu attaché). */
  marque?: string;
  action?: { label: string; href: string };
}

export interface ResultatListe {
  lignes: Ligne[];
  total: number;
  /** Totaux de TOUTE la vue filtrée (pas seulement de la page), par clé de colonne. */
  totaux: Record<string, number>;
}

export type Periode =
  | "tout" | "mois" | "mois_passe" | "trimestre" | "trimestre_passe" | "annee" | "annee_passe" | "douze_mois" | "perso";

export const PERIODES: { value: Periode; label: string }[] = [
  { value: "tout", label: "Toutes les dates" },
  { value: "mois", label: "Ce mois-ci" },
  { value: "mois_passe", label: "Le mois passé" },
  { value: "trimestre", label: "Ce trimestre" },
  { value: "trimestre_passe", label: "Le trimestre passé" },
  { value: "annee", label: "Cette année" },
  { value: "annee_passe", label: "L'année passée" },
  { value: "douze_mois", label: "12 derniers mois" },
  { value: "perso", label: "Personnalisée…" },
];

export interface ParamsListe {
  q: string;
  statut: string;
  periode: Periode;
  du: string;
  au: string;
  page: number;
  tri: string;
  sens: "asc" | "desc";
}

type Brut = Record<string, string | string[] | undefined>;
const un = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const dateOk = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "");

export function lireParams(sp: Brut, def: DefinitionListe): ParamsListe {
  const periode = (PERIODES.some((p) => p.value === un(sp.periode)) ? un(sp.periode) : "tout") as Periode;
  const tri = def.colonnes.some((c) => c.tri === un(sp.tri)) ? un(sp.tri) : def.triDefaut;
  const sensBrut = un(sp.sens);
  return {
    q: un(sp.q).trim().slice(0, 100),
    statut: def.statuts?.some((s) => s.value === un(sp.statut)) ? un(sp.statut) : "",
    periode,
    du: dateOk(un(sp.du)),
    au: dateOk(un(sp.au)),
    page: Math.max(1, Math.min(10000, parseInt(un(sp.page), 10) || 1)),
    tri,
    sens: sensBrut === "asc" || sensBrut === "desc" ? sensBrut : def.sensDefaut,
  };
}

/**
 * Bornes d'une période (dates civiles). « Maintenant » est lu en heure de QUÉBEC (le 31 mars à 21 h est encore en mars) ;
 * les bornes restent en UTC (minuit UTC du 1er → 23:59:59.999 UTC du dernier jour), car les pièces sont datées à midi
 * ou minuit UTC de leur jour (lib/fuseau-quebec.ts, jourComptable).
 */
export function bornesPeriode(periode: Periode, du = "", au = "", maintenant = new Date()): { de?: Date; a?: Date } {
  const q = partiesQuebec(maintenant);
  const y = q.annee;
  const m = q.mois - 1;
  const t = Math.floor(m / 3) * 3;
  const le1er = (annee: number, mois: number) => new Date(Date.UTC(annee, mois, 1));
  const fin = (d: Date) => new Date(d.getTime() - 1);
  switch (periode) {
    case "mois": return { de: le1er(y, m), a: fin(le1er(y, m + 1)) };
    case "mois_passe": return { de: le1er(y, m - 1), a: fin(le1er(y, m)) };
    case "trimestre": return { de: le1er(y, t), a: fin(le1er(y, t + 3)) };
    case "trimestre_passe": return { de: le1er(y, t - 3), a: fin(le1er(y, t)) };
    case "annee": return { de: le1er(y, 0), a: fin(le1er(y + 1, 0)) };
    case "annee_passe": return { de: le1er(y - 1, 0), a: fin(le1er(y, 0)) };
    case "douze_mois": return { de: le1er(y, m - 11), a: fin(le1er(y, m + 1)) };
    case "perso": return { de: du ? new Date(`${du}T00:00:00.000Z`) : undefined, a: au ? new Date(`${au}T23:59:59.999Z`) : undefined };
    default: return {};
  }
}

function filtreDate(p: ParamsListe): Prisma.DateTimeFilter | undefined {
  const { de, a } = bornesPeriode(p.periode, p.du, p.au);
  if (!de && !a) return undefined;
  return { ...(de ? { gte: de } : {}), ...(a ? { lte: a } : {}) };
}

const ci = (q: string) => ({ contains: q, mode: "insensitive" as const });
/** « 1 234,50 » / « 1234.5 » → 1234.5 (recherche par montant). */
function montantCherche(q: string): number | null {
  const s = q.replace(/[\s$]/g, "").replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : null;
}
const n = (v: Prisma.Decimal | number | null | undefined) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

function page<T>(rows: T[], p: ParamsListe, tout: boolean): T[] {
  return tout ? rows.slice(0, MAX_EXPORT) : rows.slice((p.page - 1) * TAILLE_PAGE, p.page * TAILLE_PAGE);
}
function prendre(p: ParamsListe, tout: boolean): { skip: number; take: number } {
  return tout ? { skip: 0, take: MAX_EXPORT } : { skip: (p.page - 1) * TAILLE_PAGE, take: TAILLE_PAGE };
}
/** Tri en mémoire (listes calculées : clients, fournisseurs, plan comptable). */
function trier<T extends { valeurs: Record<string, string | number | null> }>(rows: T[], cle: string, sens: "asc" | "desc"): T[] {
  const f = sens === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = a.valeurs[cle], y = b.valeurs[cle];
    if (x === y) return 0;
    if (x === null || x === undefined) return 1;
    if (y === null || y === undefined) return -1;
    return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "fr")) * f;
  });
}

export interface DefinitionListe {
  nom: string;
  titre: string;
  description: string;
  colonnes: Colonne[];
  statuts?: { value: string; label: string }[];
  /** Le filtre de période s'applique-t-il ? */
  periode?: boolean;
  triDefaut: string;
  sensDefaut: "asc" | "desc";
  recherche: string;
  charger: (db: Db, p: ParamsListe, tout?: boolean) => Promise<ResultatListe>;
}

// ── Factures clients ─────────────────────────────────────────────────────────

const OUVERTES_FC: InvoiceStatut[] = ["ENVOYEE", "EN_RETARD"];

const factures: DefinitionListe = {
  nom: "factures",
  titre: "Factures clients",
  description: "Factures de vente, avec le solde dû de chacune.",
  recherche: "Rechercher (n°, client, montant…)",
  periode: true,
  triDefaut: "date",
  sensDefaut: "desc",
  statuts: [
    { value: "ouvertes", label: "Ouvertes (à encaisser)" },
    { value: "en_retard", label: "En retard" },
    ...Object.entries(invoiceStatutLabel).map(([value, label]) => ({ value, label })),
  ],
  colonnes: [
    { cle: "numero", label: "N°", tri: "numero", lien: true },
    { cle: "client", label: "Client", tri: "client" },
    { cle: "date", label: "Date", type: "date", tri: "date", secondaire: true },
    { cle: "echeance", label: "Échéance", type: "date", tri: "echeance", secondaire: true },
    { cle: "total", label: "Total", type: "montant", tri: "total" },
    { cle: "solde", label: "Solde dû", type: "montant" },
    { cle: "statut", label: "Statut", type: "badge" },
  ],
  async charger(db, p, tout = false) {
    const now = new Date();
    const where: Prisma.InvoiceWhereInput = {};
    const d = filtreDate(p);
    if (d) where.date = d;
    if (p.statut === "ouvertes") where.statut = { in: OUVERTES_FC };
    else if (p.statut === "en_retard") { where.statut = { in: OUVERTES_FC }; where.dateEcheance = { lt: now }; }
    else if (p.statut) where.statut = p.statut as InvoiceStatut;
    if (p.q) {
      const m = montantCherche(p.q);
      where.OR = [{ numero: ci(p.q) }, { client: { name: ci(p.q) } }, { notes: ci(p.q) }, ...(m !== null ? [{ total: m }] : [])];
    }
    const sens = p.sens;
    const orderBy: Prisma.InvoiceOrderByWithRelationInput[] =
      p.tri === "numero" ? [{ numero: sens }] :
      p.tri === "client" ? [{ client: { name: sens } }, { date: "desc" }] :
      p.tri === "echeance" ? [{ dateEcheance: { sort: sens, nulls: "last" } }] :
      p.tri === "total" ? [{ total: sens }] : [{ date: sens }, { numero: sens }];
    const [rows, total, tous] = await Promise.all([
      db.invoice.findMany({ where, orderBy, ...prendre(p, tout), include: { client: { select: { name: true } }, payments: { select: { montant: true } } } }),
      db.invoice.count({ where }),
      db.invoice.findMany({ where, select: { total: true, statut: true, payments: { select: { montant: true } } } }),
    ]);
    const solde = (f: { total: Prisma.Decimal; statut: InvoiceStatut; payments: { montant: Prisma.Decimal }[] }) =>
      f.statut === "BROUILLON" || f.statut === "ANNULEE" ? 0 : r2(n(f.total) - f.payments.reduce((s, x) => s + n(x.montant), 0));
    return {
      total,
      totaux: {
        total: r2(tous.filter((f) => f.statut !== "ANNULEE").reduce((s, f) => s + n(f.total), 0)),
        solde: r2(tous.reduce((s, f) => s + solde(f), 0)),
      },
      lignes: rows.map((f) => {
        const du = solde(f);
        const retard = du > 0 && OUVERTES_FC.includes(f.statut) && !!f.dateEcheance && f.dateEcheance < now;
        const href = `/comptabilite/factures/${f.id}`;
        return {
          id: f.id,
          href,
          valeurs: { numero: f.numero, client: f.client.name, date: ymd(f.date), echeance: ymd(f.dateEcheance), total: n(f.total), solde: du, statut: retard ? "En retard" : invoiceStatutLabel[f.statut] },
          badges: { statut: retard ? { label: "En retard", variant: "destructive" } : { label: invoiceStatutLabel[f.statut], variant: invoiceStatutVariant[f.statut] } },
          action:
            f.statut === "BROUILLON" ? { label: "Envoyer", href } :
            du > 0 && OUVERTES_FC.includes(f.statut) ? { label: "Recevoir un paiement", href: `${href}#paiement` } :
            { label: "Voir", href },
        };
      }),
    };
  },
};

// ── Factures fournisseurs ────────────────────────────────────────────────────

const OUVERTES_FF: BillStatut[] = ["A_PAYER", "EN_RETARD"];

const facturesFournisseurs: DefinitionListe = {
  nom: "factures-fournisseurs",
  titre: "Factures fournisseurs",
  description: "Factures d'achat à payer et payées.",
  recherche: "Rechercher (n°, n° du fournisseur, fournisseur, montant…)",
  periode: true,
  triDefaut: "date",
  sensDefaut: "desc",
  statuts: [
    { value: "ouvertes", label: "À payer (toutes)" },
    { value: "en_retard", label: "En retard" },
    ...Object.entries(billStatutLabel).map(([value, label]) => ({ value, label })),
  ],
  colonnes: [
    { cle: "numero", label: "N°", tri: "numero", lien: true },
    { cle: "numeroFournisseur", label: "N° fournisseur", secondaire: true },
    { cle: "fournisseur", label: "Fournisseur", tri: "fournisseur" },
    { cle: "date", label: "Date", type: "date", tri: "date", secondaire: true },
    { cle: "echeance", label: "Échéance", type: "date", tri: "echeance", secondaire: true },
    { cle: "total", label: "Total", type: "montant", tri: "total" },
    { cle: "solde", label: "Solde dû", type: "montant" },
    { cle: "statut", label: "Statut", type: "badge" },
  ],
  async charger(db, p, tout = false) {
    const now = new Date();
    const where: Prisma.BillWhereInput = {};
    const d = filtreDate(p);
    if (d) where.date = d;
    if (p.statut === "ouvertes") where.statut = { in: OUVERTES_FF };
    else if (p.statut === "en_retard") { where.statut = { in: OUVERTES_FF }; where.dateEcheance = { lt: now }; }
    else if (p.statut) where.statut = p.statut as BillStatut;
    if (p.q) {
      const m = montantCherche(p.q);
      where.OR = [{ numero: ci(p.q) }, { numeroFournisseur: ci(p.q) }, { vendor: { nom: ci(p.q) } }, { notes: ci(p.q) }, ...(m !== null ? [{ total: m }] : [])];
    }
    const sens = p.sens;
    const orderBy: Prisma.BillOrderByWithRelationInput[] =
      p.tri === "numero" ? [{ numero: sens }] :
      p.tri === "fournisseur" ? [{ vendor: { nom: sens } }, { date: "desc" }] :
      p.tri === "echeance" ? [{ dateEcheance: { sort: sens, nulls: "last" } }] :
      p.tri === "total" ? [{ total: sens }] : [{ date: sens }, { numero: sens }];
    const [rows, total, tous] = await Promise.all([
      db.bill.findMany({ where, orderBy, ...prendre(p, tout), include: { vendor: { select: { nom: true } }, payments: { select: { montant: true } } } }),
      db.bill.count({ where }),
      db.bill.findMany({ where, select: { total: true, statut: true, payments: { select: { montant: true } } } }),
    ]);
    const solde = (f: { total: Prisma.Decimal; statut: BillStatut; payments: { montant: Prisma.Decimal }[] }) =>
      f.statut === "BROUILLON" || f.statut === "ANNULEE" ? 0 : r2(n(f.total) - f.payments.reduce((s, x) => s + n(x.montant), 0));
    return {
      total,
      totaux: {
        total: r2(tous.filter((f) => f.statut !== "ANNULEE").reduce((s, f) => s + n(f.total), 0)),
        solde: r2(tous.reduce((s, f) => s + solde(f), 0)),
      },
      lignes: rows.map((f) => {
        const du = solde(f);
        const retard = du > 0 && OUVERTES_FF.includes(f.statut) && !!f.dateEcheance && f.dateEcheance < now;
        const href = `/comptabilite/fournisseurs/${f.id}`;
        return {
          id: f.id,
          href,
          valeurs: { numero: f.numero, numeroFournisseur: f.numeroFournisseur, fournisseur: f.vendor.nom, date: ymd(f.date), echeance: ymd(f.dateEcheance), total: n(f.total), solde: du, statut: retard ? "En retard" : billStatutLabel[f.statut] },
          badges: { statut: retard ? { label: "En retard", variant: "destructive" } : { label: billStatutLabel[f.statut], variant: billStatutVariant[f.statut] } },
          action:
            f.statut === "BROUILLON" ? { label: "Comptabiliser", href } :
            du > 0 && OUVERTES_FF.includes(f.statut) ? { label: "Payer", href: `${href}#paiement` } :
            { label: "Voir", href },
        };
      }),
    };
  },
};

// ── Dépenses ─────────────────────────────────────────────────────────────────

const depenses: DefinitionListe = {
  nom: "depenses",
  titre: "Dépenses",
  description: "Dépenses directes (payées comptant, par carte ou depuis la banque).",
  recherche: "Rechercher (n°, fournisseur, compte, projet, montant…)",
  periode: true,
  triDefaut: "date",
  sensDefaut: "desc",
  statuts: [
    { value: "sans_recu", label: "Sans reçu" },
    { value: "avec_recu", label: "Avec reçu" },
    { value: "avec_projet", label: "Liées à un projet" },
    { value: "sans_projet", label: "Sans projet" },
  ],
  colonnes: [
    { cle: "numero", label: "N°", tri: "numero", lien: true },
    { cle: "date", label: "Date", type: "date", tri: "date" },
    { cle: "fournisseur", label: "Fournisseur", tri: "fournisseur" },
    { cle: "compte", label: "Catégorie", tri: "compte", secondaire: true },
    { cle: "projet", label: "Projet", secondaire: true },
    { cle: "taxes", label: "Taxes", type: "montant", secondaire: true },
    { cle: "total", label: "Total", type: "montant", tri: "total" },
  ],
  async charger(db, p, tout = false) {
    const where: Prisma.ExpenseWhereInput = {};
    const d = filtreDate(p);
    if (d) where.date = d;
    if (p.statut === "sans_recu") where.receiptDocumentId = null;
    else if (p.statut === "avec_recu") where.receiptDocumentId = { not: null };
    else if (p.statut === "avec_projet") where.projectId = { not: null };
    else if (p.statut === "sans_projet") where.projectId = null;
    if (p.q) {
      const m = montantCherche(p.q);
      where.OR = [
        { numero: ci(p.q) }, { vendor: { nom: ci(p.q) } }, { compte: { nom: ci(p.q) } }, { compte: { numero: { startsWith: p.q } } },
        { project: { name: ci(p.q) } }, { note: ci(p.q) }, ...(m !== null ? [{ total: m }, { montant: m }] : []),
      ];
    }
    const sens = p.sens;
    const orderBy: Prisma.ExpenseOrderByWithRelationInput[] =
      p.tri === "numero" ? [{ numero: sens }] :
      p.tri === "fournisseur" ? [{ vendor: { nom: sens } }, { date: "desc" }] :
      p.tri === "compte" ? [{ compte: { numero: sens } }, { date: "desc" }] :
      p.tri === "total" ? [{ total: sens }] : [{ date: sens }, { numero: sens }];
    const [rows, total, agg] = await Promise.all([
      db.expense.findMany({
        where, orderBy, ...prendre(p, tout),
        include: { compte: { select: { numero: true, nom: true } }, vendor: { select: { nom: true } }, project: { select: { name: true } } },
      }),
      db.expense.count({ where }),
      db.expense.aggregate({ where, _sum: { tps: true, tvq: true, total: true } }),
    ]);
    return {
      total,
      totaux: { taxes: r2(n(agg._sum.tps) + n(agg._sum.tvq)), total: r2(n(agg._sum.total)) },
      lignes: rows.map((x) => ({
        id: x.id,
        href: `/comptabilite/depenses/${x.id}`,
        marque: x.receiptDocumentId ? "📎" : undefined,
        valeurs: {
          numero: x.numero, date: ymd(x.date), fournisseur: x.vendor?.nom ?? null, compte: `${x.compte.numero} · ${x.compte.nom}`,
          projet: x.project?.name ?? null, taxes: r2(n(x.tps) + n(x.tvq)), total: n(x.total),
        },
      })),
    };
  },
};

// ── Paiements reçus / émis ───────────────────────────────────────────────────

function definitionPaiements(sensPaiement: "RECU" | "EMIS"): DefinitionListe {
  const recu = sensPaiement === "RECU";
  return {
    nom: recu ? "paiements-recus" : "paiements-emis",
    titre: recu ? "Paiements reçus" : "Paiements émis",
    description: recu ? "Encaissements des clients, appliqués aux factures." : "Paiements faits aux fournisseurs sur leurs factures.",
    recherche: recu ? "Rechercher (n°, client, facture, montant…)" : "Rechercher (n°, fournisseur, facture, montant…)",
    periode: true,
    triDefaut: "date",
    sensDefaut: "desc",
    colonnes: [
      { cle: "numero", label: "N°", tri: "numero" },
      { cle: "date", label: "Date", type: "date", tri: "date" },
      { cle: "tiers", label: recu ? "Client" : "Fournisseur" },
      { cle: "piece", label: "Facture", lien: true },
      { cle: "compte", label: recu ? "Déposé dans" : "Payé depuis", secondaire: true },
      { cle: "note", label: "Note", secondaire: true },
      { cle: "montant", label: "Montant", type: "montant", tri: "montant" },
    ],
    async charger(db, p, tout = false) {
      const where: Prisma.PaymentWhereInput = { sens: sensPaiement };
      const d = filtreDate(p);
      if (d) where.date = d;
      if (p.q) {
        const m = montantCherche(p.q);
        where.OR = [
          { numero: ci(p.q) }, { note: ci(p.q) },
          ...(recu
            ? [{ invoice: { is: { numero: ci(p.q) } } }, { invoice: { is: { client: { name: ci(p.q) } } } }]
            : [{ bill: { is: { numero: ci(p.q) } } }, { bill: { is: { vendor: { nom: ci(p.q) } } } }]),
          ...(m !== null ? [{ montant: m }] : []),
        ];
      }
      const orderBy: Prisma.PaymentOrderByWithRelationInput[] =
        p.tri === "numero" ? [{ numero: p.sens }] : p.tri === "montant" ? [{ montant: p.sens }] : [{ date: p.sens }, { numero: p.sens }];
      const [rows, total, agg] = await Promise.all([
        db.payment.findMany({
          where, orderBy, ...prendre(p, tout),
          include: {
            compteBanque: { select: { numero: true, nom: true } },
            invoice: { select: { id: true, numero: true, client: { select: { name: true } } } },
            bill: { select: { id: true, numero: true, vendor: { select: { nom: true } } } },
          },
        }),
        db.payment.count({ where }),
        db.payment.aggregate({ where, _sum: { montant: true } }),
      ]);
      return {
        total,
        totaux: { montant: r2(n(agg._sum.montant)) },
        lignes: rows.map((x) => ({
          id: x.id,
          href: x.invoice ? `/comptabilite/factures/${x.invoice.id}` : x.bill ? `/comptabilite/fournisseurs/${x.bill.id}` : undefined,
          valeurs: {
            numero: x.numero, date: ymd(x.date),
            tiers: x.invoice?.client.name ?? x.bill?.vendor.nom ?? null,
            piece: x.invoice?.numero ?? x.bill?.numero ?? null,
            compte: `${x.compteBanque.numero} · ${x.compteBanque.nom}`,
            note: x.note, montant: n(x.montant),
          },
        })),
      };
    },
  };
}

// ── Clients (soldes) ─────────────────────────────────────────────────────────

const clients: DefinitionListe = {
  nom: "clients",
  titre: "Clients",
  description: "Facturé, encaissé et solde dû par client (factures envoyées ; la période filtre les factures).",
  recherche: "Rechercher un client…",
  periode: true,
  triDefaut: "solde",
  sensDefaut: "desc",
  statuts: [{ value: "avec_solde", label: "Avec un solde dû" }, { value: "en_retard", label: "En retard" }],
  colonnes: [
    { cle: "client", label: "Client", tri: "client", lien: true },
    { cle: "nb", label: "Factures", type: "nombre", tri: "nb", secondaire: true },
    { cle: "facture", label: "Facturé", type: "montant", tri: "facture" },
    { cle: "paye", label: "Encaissé", type: "montant", tri: "paye", secondaire: true },
    { cle: "solde", label: "Solde dû", type: "montant", tri: "solde" },
    { cle: "retard", label: "En retard", type: "montant", tri: "retard" },
    { cle: "derniere", label: "Dernière facture", type: "date", tri: "derniere", secondaire: true },
  ],
  async charger(db, p, tout = false) {
    const now = new Date();
    const where: Prisma.InvoiceWhereInput = { statut: { in: ["ENVOYEE", "EN_RETARD", "PAYEE"] } };
    const d = filtreDate(p);
    if (d) where.date = d;
    if (p.q) where.client = { name: ci(p.q) };
    const fs = await db.invoice.findMany({
      where,
      select: { total: true, date: true, dateEcheance: true, clientId: true, client: { select: { name: true } }, payments: { select: { montant: true } } },
    });
    const par = new Map<string, { nom: string; nb: number; facture: number; paye: number; retard: number; derniere: Date }>();
    for (const f of fs) {
      const e = par.get(f.clientId) ?? { nom: f.client.name, nb: 0, facture: 0, paye: 0, retard: 0, derniere: f.date };
      const paye = f.payments.reduce((s, x) => s + n(x.montant), 0);
      const du = n(f.total) - paye;
      e.nb += 1; e.facture += n(f.total); e.paye += paye;
      if (du > 0.004 && f.dateEcheance && f.dateEcheance < now) e.retard += du;
      if (f.date > e.derniere) e.derniere = f.date;
      par.set(f.clientId, e);
    }
    let rows: Ligne[] = [...par.entries()].map(([id, e]) => ({
      id,
      href: `/clients/${id}`,
      valeurs: { client: e.nom, nb: e.nb, facture: r2(e.facture), paye: r2(e.paye), solde: r2(e.facture - e.paye), retard: r2(e.retard), derniere: ymd(e.derniere) },
      action: { label: "Nouvelle facture", href: `/comptabilite/factures/nouvelle?clientId=${id}` },
    }));
    if (p.statut === "avec_solde") rows = rows.filter((x) => Number(x.valeurs.solde) > 0.004);
    if (p.statut === "en_retard") rows = rows.filter((x) => Number(x.valeurs.retard) > 0.004);
    rows = trier(rows, p.tri, p.sens);
    const somme = (k: string) => r2(rows.reduce((s, x) => s + Number(x.valeurs[k] ?? 0), 0));
    return { total: rows.length, totaux: { facture: somme("facture"), paye: somme("paye"), solde: somme("solde"), retard: somme("retard") }, lignes: page(rows, p, tout) };
  },
};

// ── Fournisseurs (achats et soldes) ──────────────────────────────────────────

const fournisseurs: DefinitionListe = {
  nom: "fournisseurs",
  titre: "Fournisseurs",
  description: "Achats (dépenses + factures fournisseurs) et solde dû par fournisseur sur la période.",
  recherche: "Rechercher un fournisseur…",
  periode: true,
  triDefaut: "achats",
  sensDefaut: "desc",
  statuts: [{ value: "avec_solde", label: "Avec un solde à payer" }],
  colonnes: [
    { cle: "fournisseur", label: "Fournisseur", tri: "fournisseur", lien: true },
    { cle: "nb", label: "Pièces", type: "nombre", tri: "nb", secondaire: true },
    { cle: "achats", label: "Achats", type: "montant", tri: "achats" },
    { cle: "solde", label: "À payer", type: "montant", tri: "solde" },
    { cle: "dernier", label: "Dernier achat", type: "date", tri: "dernier", secondaire: true },
  ],
  async charger(db, p, tout = false) {
    const d = filtreDate(p);
    const [deps, bills] = await Promise.all([
      db.expense.groupBy({ by: ["vendorId"], where: { vendorId: { not: null }, ...(d ? { date: d } : {}) }, _sum: { total: true }, _count: { _all: true }, _max: { date: true } }),
      db.bill.findMany({
        where: { statut: { in: ["A_PAYER", "EN_RETARD", "PAYEE"] }, ...(d ? { date: d } : {}) },
        select: { vendorId: true, total: true, date: true, statut: true, payments: { select: { montant: true } } },
      }),
    ]);
    const par = new Map<string, { nb: number; achats: number; solde: number; dernier: Date | null }>();
    const prendreV = (id: string) => par.get(id) ?? { nb: 0, achats: 0, solde: 0, dernier: null };
    for (const g of deps) {
      if (!g.vendorId) continue;
      const e = prendreV(g.vendorId);
      e.nb += g._count._all; e.achats += n(g._sum.total);
      if (g._max.date && (!e.dernier || g._max.date > e.dernier)) e.dernier = g._max.date;
      par.set(g.vendorId, e);
    }
    for (const b of bills) {
      const e = prendreV(b.vendorId);
      e.nb += 1; e.achats += n(b.total);
      if (b.statut !== "PAYEE") e.solde += n(b.total) - b.payments.reduce((s, x) => s + n(x.montant), 0);
      if (!e.dernier || b.date > e.dernier) e.dernier = b.date;
      par.set(b.vendorId, e);
    }
    const noms = await db.vendor.findMany({ where: { id: { in: [...par.keys()] } }, select: { id: true, nom: true } });
    const nomDe = new Map(noms.map((v) => [v.id, v.nom]));
    let rows: Ligne[] = [...par.entries()].map(([id, e]) => ({
      id,
      href: `/fournisseurs/${id}`,
      valeurs: { fournisseur: nomDe.get(id) ?? "—", nb: e.nb, achats: r2(e.achats), solde: r2(e.solde), dernier: ymd(e.dernier) },
      action: { label: "Nouvelle dépense", href: "/comptabilite/depenses/nouvelle" },
    }));
    if (p.q) {
      const q = p.q.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
      rows = rows.filter((x) => String(x.valeurs.fournisseur).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(q));
    }
    if (p.statut === "avec_solde") rows = rows.filter((x) => Number(x.valeurs.solde) > 0.004);
    rows = trier(rows, p.tri, p.sens);
    const somme = (k: string) => r2(rows.reduce((s, x) => s + Number(x.valeurs[k] ?? 0), 0));
    return { total: rows.length, totaux: { achats: somme("achats"), solde: somme("solde") }, lignes: page(rows, p, tout) };
  },
};

// ── Journal général ──────────────────────────────────────────────────────────

export const SOURCE_LABEL: Record<string, string> = {
  MANUEL: "Écriture manuelle",
  OUVERTURE: "Ouverture",
  FACTURE_CLIENT: "Facture client",
  PAIEMENT_RECU: "Paiement reçu",
  FACTURE_FOURNISSEUR: "Facture fournisseur",
  PAIEMENT_EMIS: "Paiement émis",
  DEPENSE: "Dépense",
  DEPENSE_FIXE: "Dépense récurrente",
  MAIN_OEUVRE: "Main-d'œuvre",
  AMORTISSEMENT: "Amortissement",
  REMISE_TAXES: "Remise de taxes",
  CONTREPASSATION: "Contrepassation",
};

const journal: DefinitionListe = {
  nom: "journal",
  titre: "Journal général",
  description: "Toutes les écritures du grand livre, avec leur origine.",
  recherche: "Rechercher (n° d'écriture, description, montant…)",
  periode: true,
  triDefaut: "date",
  sensDefaut: "desc",
  statuts: [{ value: "BROUILLON", label: "Brouillons" }, ...Object.entries(SOURCE_LABEL).map(([value, label]) => ({ value: `src:${value}`, label }))],
  colonnes: [
    { cle: "numero", label: "N°", tri: "numero", lien: true },
    { cle: "date", label: "Date", type: "date", tri: "date" },
    { cle: "description", label: "Description" },
    { cle: "source", label: "Origine", secondaire: true },
    { cle: "montant", label: "Montant", type: "montant" },
    { cle: "statut", label: "Statut", type: "badge", secondaire: true },
  ],
  async charger(db, p, tout = false) {
    const where: Prisma.JournalEntryWhereInput = {};
    const d = filtreDate(p);
    if (d) where.date = d;
    if (p.statut === "BROUILLON") where.statut = "BROUILLON";
    else if (p.statut.startsWith("src:")) where.sourceType = p.statut.slice(4) as Prisma.JournalEntryWhereInput["sourceType"];
    if (p.q) {
      const m = montantCherche(p.q);
      where.OR = [{ numero: ci(p.q) }, { description: ci(p.q) }, ...(m !== null ? [{ lignes: { some: { OR: [{ debit: m }, { credit: m }] } } }] : [])];
    }
    const orderBy: Prisma.JournalEntryOrderByWithRelationInput[] = p.tri === "numero" ? [{ numero: p.sens }] : [{ date: p.sens }, { numero: p.sens }];
    const [rows, total] = await Promise.all([
      db.journalEntry.findMany({ where, orderBy, ...prendre(p, tout), include: { lignes: { select: { debit: true } }, reversedBy: { select: { id: true } } } }),
      db.journalEntry.count({ where }),
    ]);
    return {
      total,
      totaux: {},
      lignes: rows.map((e) => ({
        id: e.id,
        href: `/comptabilite/journal/${e.id}`,
        valeurs: {
          numero: e.numero, date: ymd(e.date), description: e.description, source: SOURCE_LABEL[e.sourceType] ?? e.sourceType,
          montant: r2(e.lignes.reduce((s, l) => s + n(l.debit), 0)),
          statut: e.statut === "BROUILLON" ? "Brouillon" : e.reversedBy ? "Contrepassée" : "Comptabilisée",
        },
        badges: {
          statut: e.statut === "BROUILLON" ? { label: "Brouillon", variant: "outline" } : e.reversedBy ? { label: "Contrepassée", variant: "secondary" } : { label: "Comptabilisée", variant: "default" },
        },
      })),
    };
  },
};

// ── Plan comptable (soldes) ──────────────────────────────────────────────────

export const TYPE_COMPTE_LABEL: Record<string, string> = { ACTIF: "Actif", PASSIF: "Passif", CAPITAUX: "Capitaux propres", PRODUITS: "Produits", CHARGES: "Charges" };

const planComptable: DefinitionListe = {
  nom: "plan-comptable",
  titre: "Plan comptable",
  description: "Tous les comptes avec leur solde au grand livre (la période filtre les mouvements ; « Toutes les dates » = solde à ce jour).",
  recherche: "Rechercher (numéro, nom…)",
  periode: true,
  triDefaut: "numero",
  sensDefaut: "asc",
  statuts: [...Object.entries(TYPE_COMPTE_LABEL).map(([value, label]) => ({ value, label })), { value: "inactifs", label: "Comptes inactifs" }],
  colonnes: [
    { cle: "numero", label: "N°", tri: "numero", lien: true },
    { cle: "nom", label: "Compte", tri: "nom" },
    { cle: "type", label: "Type", tri: "type", secondaire: true },
    { cle: "sousType", label: "Détail", secondaire: true },
    { cle: "mouvements", label: "Mouvements", type: "nombre", tri: "mouvements", secondaire: true },
    { cle: "solde", label: "Solde", type: "montant", tri: "solde" },
  ],
  async charger(db, p, tout = false) {
    const d = filtreDate(p);
    const where: Prisma.AccountWhereInput = p.statut === "inactifs" ? { actif: false } : p.statut ? { type: p.statut as Prisma.AccountWhereInput["type"] } : {};
    if (p.q) where.OR = [{ numero: { startsWith: p.q } }, { nom: ci(p.q) }];
    const [comptes, sommes] = await Promise.all([
      db.account.findMany({ where, orderBy: { numero: "asc" } }),
      db.journalLine.groupBy({
        by: ["accountId"],
        where: { journalEntry: { statut: "COMPTABILISE", ...(d ? { date: d } : {}) } },
        _sum: { debit: true, credit: true },
        _count: { _all: true },
      }),
    ]);
    const s = new Map(sommes.map((x) => [x.accountId, x]));
    let rows: Ligne[] = comptes.map((a) => {
      const x = s.get(a.id);
      const deb = n(x?._sum.debit), cre = n(x?._sum.credit);
      const solde = a.type === "ACTIF" || a.type === "CHARGES" ? deb - cre : cre - deb;
      return {
        id: a.id,
        href: `/comptabilite/rapports/grand-livre?compte=${a.id}`,
        valeurs: { numero: a.numero, nom: a.nom, type: TYPE_COMPTE_LABEL[a.type] ?? a.type, sousType: a.sousType, mouvements: x?._count._all ?? 0, solde: r2(solde) },
        action: { label: "Grand livre", href: `/comptabilite/rapports/grand-livre?compte=${a.id}` },
      };
    });
    rows = trier(rows, p.tri, p.sens);
    return { total: rows.length, totaux: {}, lignes: page(rows, p, tout) };
  },
};

export const LISTES: Record<string, DefinitionListe> = Object.fromEntries(
  [factures, facturesFournisseurs, depenses, definitionPaiements("RECU"), definitionPaiements("EMIS"), clients, fournisseurs, journal, planComptable].map((d) => [d.nom, d]),
);

/** Paramètres de l'adresse (pour les liens de tri, de page et d'export). */
export function versRecherche(p: ParamsListe, def: DefinitionListe, changements: Partial<ParamsListe> = {}): string {
  const x = { ...p, ...changements };
  const u = new URLSearchParams();
  if (x.q) u.set("q", x.q);
  if (x.statut) u.set("statut", x.statut);
  if (x.periode !== "tout") u.set("periode", x.periode);
  if (x.periode === "perso") { if (x.du) u.set("du", x.du); if (x.au) u.set("au", x.au); }
  if (x.tri !== def.triDefaut || x.sens !== def.sensDefaut) { u.set("tri", x.tri); u.set("sens", x.sens); }
  if (x.page > 1) u.set("page", String(x.page));
  const s = u.toString();
  return s ? `?${s}` : "";
}
