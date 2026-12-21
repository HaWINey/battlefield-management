/**
 * Pont MCP — module comptabilite (plan 18). Voir modules/leads.ts pour le modèle.
 * Sources : app/(app)/comptabilite/actions.ts, treso-actions.ts, recurrents/actions.ts, rapports/consolide/actions.ts,
 * lib/actions/send-invoice.ts.
 *
 * Catégories (règle du domaine) : tout ce qui comptabilise, paie, annule, clôture, importe un relevé ou change ce qui
 * sera comptabilisé automatiquement = argent. Seuls les BROUILLONS de factures (createInvoice / createBill /
 * updateInvoice / updateBill / creerFactureDepuisDevis : statut BROUILLON, aucune écriture) et la fiche fournisseur
 * sont interne. Les formulaires complets (updateInvoice, updateBill, updateExpense) relisent la pièce et fusionnent.
 */
import { etatConnexions, verifierConnexions } from "@/app/(app)/comptabilite/connexions/actions";
import { importerTransactionsAuto } from "@/app/(app)/comptabilite/treso-actions";
import { tresorerieEnDirect } from "@/app/(app)/comptabilite/banque/tresorerie-actions";
import {
  candidatsTransaction, creerDepenseDepuisTransaction, delierTransaction, ignorerTransaction, lierTransaction, rapprocherCompteBancaire,
} from "@/app/(app)/comptabilite/banque/rapprochement-actions";
import { classerBanqueAuto, classerGroupeBanque, groupesBanqueAClasser } from "@/app/(app)/comptabilite/banque/classement-actions";
import { beneficiairesBancaires, demanderOperationBancaire, executerOperationBancaire } from "@/app/(app)/comptabilite/banque/operations-actions";
import {
  cancelBill,
  cancelInvoice,
  createBill,
  createExpense,
  createInvoice,
  createVendor,
  creerFactureDepuisDevis,
  deleteBill,
  deleteExpense,
  deleteInvoice,
  getAccountingOptions,
  postBillAction,
  recordPaymentEmis,
  recordPaymentRecu,
  sendAndPostInvoice,
  postInvoice,
  updateBill,
  updateExpense,
  updateInvoice,
} from "@/app/(app)/comptabilite/actions";
import { closePeriod, createBankAccount, importBankCsv, reopenLastPeriod, toggleReconcile } from "@/app/(app)/comptabilite/treso-actions";
import {
  createAsset,
  createRecurring,
  generateRecurringNow,
  postAmortissementMois,
  postLaborPeriode,
  toggleAsset,
  toggleRecurring,
} from "@/app/(app)/comptabilite/recurrents/actions";
import { marquerIntercompagnie } from "@/app/(app)/comptabilite/rapports/consolide/actions";
import { envoyerRecuPaiement, sendInvoiceToClient } from "@/lib/actions/send-invoice";
import { prismaOrg } from "@/lib/organisation/db";
import type { MappageCsv } from "@/lib/accounting/bank";
import { getOrgId } from "@/lib/organisation/contexte";
import { rolesPour } from "@/lib/securite/permissions";
import { Prisma, type FrequenceRecurrence, type MethodeAmortissement } from "@prisma/client";
import { S, booleen, exigerRole, nombre, str, strOu, type ActionMcp } from "../types";
import { NUMERO_COMPTE_PORTAIL_OPERATRICE } from "@/lib/banque/numero-compte-portail";

// ── Aides ─────────────────────────────────────────────────────────────────────

/** Decimal → Number, Date → ISO, récursif (rapports compacts pour le modèle). */
function plat(v: unknown): unknown {
  if (v instanceof Prisma.Decimal) return Number(v);
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(plat);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plat(x)]));
  return v;
}

const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/** Période comme les pages de rapports (resolvePeriod) : défaut = 1er janvier de l'année courante → aujourd'hui. */
function periode(a: Record<string, unknown>) {
  const now = new Date();
  const du = strOu(a.du);
  const au = strOu(a.au);
  return {
    dateFrom: du ? new Date(du) : new Date(now.getFullYear(), 0, 1),
    dateTo: au ? new Date(`${au}T23:59:59`) : now,
    du: (du ?? `${now.getFullYear()}-01-01`).slice(0, 10),
    au: (au ?? now.toISOString().slice(0, 10)).slice(0, 10),
  };
}

const dbCompta = async () => (await prismaOrg()).db;
const finance = () => exigerRole(...rolesPour("factures"));
const ecritureCompta = () => exigerRole(...rolesPour("comptabilite.ecriture"));

const SCHEMA_LIGNE = {
  type: "array",
  description:
    "Lignes (REMPLACE la liste). Chaque ligne : { description, quantite, prixUnitaire (HT), compteId (compte de produit pour une facture client, de charge/actif pour une facture fournisseur), taxCodeId? (TPS+TVQ : voir comptabilite.options), projectId? }",
  items: {
    type: "object",
    properties: {
      description: { type: "string" },
      quantite: { type: "number" },
      prixUnitaire: { type: "number" },
      compteId: { type: "string" },
      taxCodeId: { type: "string" },
      projectId: { type: "string" },
    },
    required: ["description", "quantite", "prixUnitaire", "compteId"],
  },
};

type Ligne = { description: string; quantite: number; prixUnitaire: number; compteId: string; taxCodeId: string | null; projectId: string | null };

const lignesDe = (v: unknown): Ligne[] =>
  Array.isArray(v)
    ? v.map((l: Record<string, unknown>) => ({
        description: str(l.description),
        quantite: nombre(l.quantite) ?? 0,
        prixUnitaire: nombre(l.prixUnitaire) ?? 0,
        compteId: str(l.compteId),
        taxCodeId: strOu(l.taxCodeId) ?? null,
        projectId: strOu(l.projectId) ?? null,
      }))
    : [];

/** Valeur fournie (même vide = effacer) ou valeur actuelle. */
const ou = (a: Record<string, unknown>, k: string, actuel: string | null): string | null => (a[k] !== undefined ? strOu(a[k]) ?? null : actuel);

const FREQUENCES = ["MENSUEL", "TRIMESTRIEL", "SEMESTRIEL", "ANNUEL"] as const;
const METHODES = ["LINEAIRE", "DEGRESSIF"] as const;
const STATUTS_FACTURE = ["BROUILLON", "ENVOYEE", "PAYEE", "EN_RETARD", "ANNULEE"] as const;
const STATUTS_FF = ["BROUILLON", "A_PAYER", "PAYEE", "EN_RETARD", "ANNULEE"] as const;
const PERIODE = { du: S.date("Début de période AAAA-MM-JJ (défaut : 1er janvier de l'année courante)"), au: S.date("Fin de période AAAA-MM-JJ incluse (défaut : aujourd'hui)") };

export const ACTIONS_COMPTABILITE: ActionMcp[] = [
  // ═══ LECTURES ═══════════════════════════════════════════════════════════════
  {
    nom: "comptabilite.options",
    module: "comptabilite",
    outil: "options_comptables",
    categorie: "lecture",
    description:
      "Identifiants pour remplir une pièce comptable : comptes de produits, de charges/actif et de paiement (comptes reliés à un compte bancaire, trésorerie, cartes de crédit), codes de taxes (TPS/TVQ), fournisseurs actifs, projets, clients et véhicules. À appeler avant de créer une facture, une facture fournisseur, une dépense ou un récurrent (list_accounts ne donne pas les id).",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      const o = await getAccountingOptions();
      return { ...o, clients: o.clients.slice(0, 300).map((c) => ({ id: c.id, name: c.name, city: c.city })) };
    },
  },
  {
    nom: "comptabilite.etatsFinanciers",
    module: "comptabilite",
    outil: "etats_financiers",
    categorie: "lecture",
    description:
      "États financiers tirés du grand livre (écritures comptabilisées) : rapport = resultats (état des résultats sur la période), bilan (au `au`, résultat de l'exercice non fermé inclus dans les capitaux), balance (balance de vérification de la période), flux (flux de trésorerie, méthode directe) ou rentabilite (produits / charges / marge par projet, toutes dates).",
    schema: {
      type: "object",
      properties: { rapport: S.choix(["resultats", "bilan", "balance", "flux", "rentabilite"], "Rapport voulu"), ...PERIODE, projectId: S.id("rentabilite : un seul projet (optionnel)") },
      required: ["rapport"],
    },
    appeler: async (a) => {
      await finance();
      const R = await import("@/lib/accounting/reports");
      const db = await dbCompta();
      const p = periode(a);
      switch (str(a.rapport)) {
        case "bilan":
          return plat({ au: p.au, ...(await R.bilan(db, { dateTo: p.dateTo })) });
        case "balance":
          return plat({ du: p.du, au: p.au, ...(await R.balanceVerification(db, { dateFrom: p.dateFrom, dateTo: p.dateTo })) });
        case "flux":
          return plat({ du: p.du, au: p.au, ...(await R.fluxTresorerie(db, { dateFrom: p.dateFrom, dateTo: p.dateTo })) });
        case "rentabilite": {
          const rows = await R.rentabiliteProjets(db, { projectId: strOu(a.projectId) });
          return plat({ projets: rows.sort((x, y) => Number(y.marge) - Number(x.marge)).slice(0, 50) });
        }
        default:
          return plat({ du: p.du, au: p.au, ...(await R.etatResultats(db, { dateFrom: p.dateFrom, dateTo: p.dateTo })) });
      }
    },
  },
  {
    nom: "comptabilite.taxes",
    module: "comptabilite",
    outil: "taxes_tps_tvq",
    categorie: "lecture",
    description:
      "Sommaire TPS / TVQ d'une période (grand livre) : TPS et TVQ perçues, CTI et RTI (taxes payées récupérables), nettes et total à remettre (négatif = remboursement). Les écritures de remise de taxes (et leurs contrepassations) sont exclues de ces montants ; `remises` = remises enregistrées dans la période, à part (négatif = remboursement reçu). Avec `trimestre` (ex. 2026-T3) : la DÉCLARATION prête à recopier (page /comptabilite/taxes/2026-T3) — cases dans l'ordre du formulaire (ventes, TPS perçue, CTI, TPS nette, TVQ perçue, RTI, TVQ nette, net à remettre ou remboursement), détail des écritures par compte de taxes, remise déjà enregistrée et pièces en brouillon du trimestre. Lecture seule : rien n'est transmis à Revenu Québec.",
    schema: { type: "object", properties: { ...PERIODE, trimestre: S.texte("Trimestre AAAA-Tn (ex. 2026-T3) : renvoie la déclaration prête à recopier au lieu du sommaire (du / au ignorés)") } },
    appeler: async (a) => {
      await finance();
      const trimestre = strOu(a.trimestre);
      if (trimestre) {
        const { declarationTaxes } = await import("@/lib/accounting/declaration-taxes");
        const d = await declarationTaxes(await dbCompta(), trimestre);
        // Détail compact pour le modèle : 50 lignes par compte au plus (le total couvre toutes les lignes).
        return { ...d, detail: d.detail.map((c) => ({ ...c, lignes: c.lignes.slice(0, 50), tronque: c.tronque || c.lignes.length > 50 })) };
      }
      const { sommaireTaxes } = await import("@/lib/accounting/reports");
      const p = periode(a);
      return plat({ du: p.du, au: p.au, ...(await sommaireTaxes(await dbCompta(), { dateFrom: p.dateFrom, dateTo: p.dateTo })) });
    },
  },
  {
    nom: "comptabilite.grandLivre",
    module: "comptabilite",
    outil: "grand_livre_compte",
    categorie: "lecture",
    description:
      "Grand livre d'un compte (par id ou numéro, ex. 1000) : mouvements comptabilisés de la période (date, n° d'écriture, description, débit, crédit, solde courant débit−crédit depuis le début de la période) ; les 50 derniers mouvements sont retournés, avec le solde final.",
    schema: { type: "object", properties: { accountId: S.id("Compte (id)"), numero: S.texte("ou numéro du compte (ex. 1000, 4000)"), du: S.date("Début (optionnel : sans date = tout l'historique)"), au: S.date("Fin incluse (optionnel)") } },
    appeler: async (a) => {
      await finance();
      const { grandLivre } = await import("@/lib/accounting/reports");
      const db = await dbCompta();
      const compte = await db.account.findFirst({
        where: strOu(a.accountId) ? { id: str(a.accountId) } : { numero: str(a.numero) },
        select: { id: true, numero: true, nom: true, type: true },
      });
      if (!compte) return { ok: false, error: "Compte introuvable (donner accountId ou numero)." };
      const du = strOu(a.du);
      const au = strOu(a.au);
      const gl = await grandLivre(db, compte.id, { dateFrom: du ? new Date(du) : undefined, dateTo: au ? new Date(`${au}T23:59:59`) : undefined });
      return plat({ compte, du: du ?? null, au: au ?? null, nbMouvements: gl.mouvements.length, soldeFinal: gl.soldeFinal, mouvements: gl.mouvements.slice(-50) });
    },
  },
  {
    nom: "comptabilite.ages",
    module: "comptabilite",
    categorie: "lecture",
    description: "Âge des comptes clients et/ou fournisseurs à une date (montants dus par tranche : courant, 1-30, 31-60, 61-90, 90+ jours ; « credit » = trop-perçus et notes de crédit). Seules les factures et les paiements datés au plus tard ce jour-là comptent. `controle` compare le total au solde du compte 1100 (clients) ou 2000 (fournisseurs) au même jour : un écart ≠ 0 est à vérifier.",
    schema: { type: "object", properties: { cote: S.choix(["clients", "fournisseurs", "les_deux"], "Défaut : les_deux"), au: S.date("Date de référence (défaut : aujourd'hui)") } },
    appeler: async (a) => {
      await finance();
      const { ageClients, ageFournisseurs } = await import("@/lib/accounting/reports");
      const db = await dbCompta();
      const asOf = strOu(a.au) ? new Date(`${str(a.au)}T23:59:59`) : new Date();
      const cote = str(a.cote) || "les_deux";
      const out: Record<string, unknown> = { au: ymd(asOf) };
      if (cote !== "fournisseurs") {
        const r = await ageClients(db, { asOf });
        out.clients = { totaux: r.totaux, totalDu: r.totalDu, controle: r.controle, factures: r.rows.slice(0, 50) };
      }
      if (cote !== "clients") {
        const r = await ageFournisseurs(db, { asOf });
        out.fournisseurs = { totaux: r.totaux, totalDu: r.totalDu, controle: r.controle, factures: r.rows.slice(0, 50) };
      }
      return plat(out);
    },
  },
  {
    nom: "comptabilite.factures",
    module: "comptabilite",
    outil: "factures_clients",
    categorie: "lecture",
    description:
      "Liste des factures clients (tous statuts, plus récentes d'abord, 50 max) avec total, payé et solde. Filtres : statut, client, projet. Pour les seules factures impayées en retard : list_receivables.",
    schema: { type: "object", properties: { statut: S.choix(STATUTS_FACTURE, "Filtre de statut"), clientId: S.id("Client"), projectId: S.id("Projet"), max: S.nombre("Nombre max (défaut 30, max 50)") } },
    appeler: async (a) => {
      await finance();
      const rows = await (await dbCompta()).invoice.findMany({
        where: { ...(strOu(a.statut) ? { statut: str(a.statut) as never } : {}), ...(strOu(a.clientId) ? { clientId: str(a.clientId) } : {}), ...(strOu(a.projectId) ? { projectId: str(a.projectId) } : {}) },
        select: { id: true, numero: true, date: true, dateEcheance: true, statut: true, total: true, client: { select: { name: true } }, project: { select: { name: true } }, payments: { select: { montant: true } } },
        orderBy: { date: "desc" },
        take: Math.min(50, Math.max(1, Math.floor(nombre(a.max) ?? 30))),
      });
      return {
        count: rows.length,
        factures: rows.map((r) => {
          const paye = r.payments.reduce((s, p) => s + Number(p.montant), 0);
          return { id: r.id, numero: r.numero, date: ymd(r.date), dateEcheance: ymd(r.dateEcheance), statut: r.statut, client: r.client.name, projet: r.project?.name ?? null, total: Number(r.total), paye, solde: Math.round((Number(r.total) - paye) * 100) / 100 };
        }),
      };
    },
  },
  {
    nom: "comptabilite.detailFacture",
    module: "comptabilite",
    categorie: "lecture",
    description: "Détail d'une facture client : en-tête, lignes (description, quantité, prix, compte, code de taxe, projet), taxes, encaissements.",
    schema: { type: "object", properties: { id: S.id("Facture") }, required: ["id"] },
    appeler: async (a) => {
      await finance();
      const f = await (await dbCompta()).invoice.findUnique({
        where: { id: str(a.id) },
        select: {
          id: true, numero: true, date: true, dateEcheance: true, statut: true, notes: true, quoteId: true, sousTotal: true, tps: true, tvq: true, total: true,
          client: { select: { id: true, name: true } }, project: { select: { id: true, name: true } },
          lignes: { orderBy: { ordre: "asc" }, select: { description: true, quantite: true, prixUnitaire: true, montant: true, compteProduitId: true, compteProduit: { select: { numero: true, nom: true } }, taxCodeId: true, projectId: true } },
          payments: { select: { numero: true, date: true, montant: true } },
        },
      });
      return f ? plat(f) : { ok: false, error: "Facture introuvable." };
    },
  },
  {
    nom: "comptabilite.facturesFournisseurs",
    module: "comptabilite",
    categorie: "lecture",
    description: "Liste des factures fournisseurs (tous statuts, plus récentes d'abord, 50 max) avec total, payé et solde. Pour celles à payer bientôt : list_bills_due.",
    schema: { type: "object", properties: { statut: S.choix(STATUTS_FF, "Filtre de statut"), vendorId: S.id("Fournisseur"), projectId: S.id("Projet"), max: S.nombre("Nombre max (défaut 30, max 50)") } },
    appeler: async (a) => {
      await finance();
      const rows = await (await dbCompta()).bill.findMany({
        where: { ...(strOu(a.statut) ? { statut: str(a.statut) as never } : {}), ...(strOu(a.vendorId) ? { vendorId: str(a.vendorId) } : {}), ...(strOu(a.projectId) ? { projectId: str(a.projectId) } : {}) },
        select: { id: true, numero: true, numeroFournisseur: true, date: true, dateEcheance: true, statut: true, total: true, vendor: { select: { nom: true } }, project: { select: { name: true } }, payments: { select: { montant: true } } },
        orderBy: { date: "desc" },
        take: Math.min(50, Math.max(1, Math.floor(nombre(a.max) ?? 30))),
      });
      return {
        count: rows.length,
        factures: rows.map((r) => {
          const paye = r.payments.reduce((s, p) => s + Number(p.montant), 0);
          return { id: r.id, numero: r.numero, numeroFournisseur: r.numeroFournisseur, date: ymd(r.date), dateEcheance: ymd(r.dateEcheance), statut: r.statut, fournisseur: r.vendor.nom, projet: r.project?.name ?? null, total: Number(r.total), paye, solde: Math.round((Number(r.total) - paye) * 100) / 100 };
        }),
      };
    },
  },
  {
    nom: "comptabilite.detailFactureFournisseur",
    module: "comptabilite",
    categorie: "lecture",
    description: "Détail d'une facture fournisseur : en-tête, lignes (description, quantité, prix, compte, code de taxe, projet), taxes, paiements.",
    schema: { type: "object", properties: { id: S.id("Facture fournisseur") }, required: ["id"] },
    appeler: async (a) => {
      await finance();
      const f = await (await dbCompta()).bill.findUnique({
        where: { id: str(a.id) },
        select: {
          id: true, numero: true, numeroFournisseur: true, date: true, dateEcheance: true, statut: true, notes: true, sousTotal: true, tps: true, tvq: true, total: true,
          vendor: { select: { id: true, nom: true } }, project: { select: { id: true, name: true } },
          lignes: { orderBy: { ordre: "asc" }, select: { description: true, quantite: true, prixUnitaire: true, montant: true, compteId: true, compte: { select: { numero: true, nom: true } }, taxCodeId: true, projectId: true } },
          payments: { select: { numero: true, date: true, montant: true } },
        },
      });
      return f ? plat(f) : { ok: false, error: "Facture fournisseur introuvable." };
    },
  },
  {
    nom: "comptabilite.depenses",
    module: "comptabilite",
    categorie: "lecture",
    description: "Dépenses directes (comptabilisées dès la saisie) d'une période, plus récentes d'abord (50 max) : montant HT, TPS, TVQ, total, compte, payé par, fournisseur, projet, véhicule, note.",
    schema: { type: "object", properties: { ...PERIODE, projectId: S.id("Projet"), vendorId: S.id("Fournisseur") } },
    appeler: async (a) => {
      await finance();
      const p = periode(a);
      const rows = await (await dbCompta()).expense.findMany({
        where: { date: { gte: p.dateFrom, lte: p.dateTo }, ...(strOu(a.projectId) ? { projectId: str(a.projectId) } : {}), ...(strOu(a.vendorId) ? { vendorId: str(a.vendorId) } : {}) },
        select: {
          id: true, numero: true, date: true, montant: true, tps: true, tvq: true, total: true, note: true, recurringExpenseId: true,
          compte: { select: { numero: true, nom: true } }, compteBanque: { select: { numero: true, nom: true } },
          vendor: { select: { nom: true } }, project: { select: { name: true } }, vehicle: { select: { nom: true } },
        },
        orderBy: { date: "desc" },
        take: 50,
      });
      return plat({ du: p.du, au: p.au, count: rows.length, depenses: rows });
    },
  },
  {
    nom: "comptabilite.rapprochement",
    module: "comptabilite",
    outil: "rapprochement_bancaire",
    categorie: "lecture",
    description:
      "Rapprochement bancaire. Sans bankAccountId : liste des comptes bancaires avec leur écart. Avec : solde au grand livre, total du relevé importé, total rapproché, écart, et les transactions du relevé (non rapprochées d'abord, 50 max, avec leur id pour comptabilite.toggleReconcile).",
    schema: { type: "object", properties: { bankAccountId: S.id("Compte bancaire (optionnel)") } },
    banquePrivee: true,
    appeler: async (a) => {
      await ecritureCompta();
      await (await import("@/lib/finances-privees/verrou")).exigerAccesBanque(); // plan 20
      const { reconciliationSummary } = await import("@/lib/accounting/bank");
      const db = await dbCompta();
      if (!strOu(a.bankAccountId)) {
        const comptes = await db.bankAccount.findMany({ orderBy: { nom: "asc" }, select: { id: true, nom: true, numeroCompte: true, account: { select: { numero: true, nom: true } } }, take: 50 });
        const out = [];
        for (const c of comptes) {
          const s = await reconciliationSummary(db, c.id);
          out.push({ ...c, soldeGL: s.soldeGL, totalReleve: s.totalReleve, totalRapproche: s.totalRapproche, ecart: s.ecart, nbNonRapproche: s.nbNonRapproche });
        }
        return plat({ comptes: out });
      }
      const ba = await db.bankAccount.findUnique({ where: { id: str(a.bankAccountId) }, select: { id: true, nom: true } });
      if (!ba) return { ok: false, error: "Compte bancaire introuvable." };
      const s = await reconciliationSummary(db, ba.id);
      const txs = [...s.transactions].sort((x, y) => Number(x.rapproche) - Number(y.rapproche)).slice(0, 50)
        .map((t) => ({ id: t.id, date: ymd(t.date), description: t.description, montant: t.montant, rapproche: t.rapproche }));
      return plat({ compte: ba, compteGL: s.compteNom, soldeGL: s.soldeGL, totalReleve: s.totalReleve, totalRapproche: s.totalRapproche, ecart: s.ecart, nbTransactions: s.transactions.length, nbNonRapproche: s.nbNonRapproche, transactions: txs });
    },
  },
  {
    nom: "comptabilite.recurrentsEtImmobilisations",
    module: "comptabilite",
    categorie: "lecture",
    description:
      "Dépenses récurrentes (montant, fréquence, prochaine date, actif, nombre de dépenses générées) et immobilisations (coût, méthode, durée/taux, valeur résiduelle, amortissement cumulé, dotation mensuelle prévue).",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await ecritureCompta();
      const { montantAmortissementMensuel } = await import("@/lib/accounting/documents");
      const db = await dbCompta();
      const [recurrents, assets] = await Promise.all([
        db.recurringExpense.findMany({
          orderBy: [{ actif: "desc" }, { prochaineDate: "asc" }],
          take: 50,
          select: {
            id: true, nom: true, montant: true, frequence: true, prochaineDate: true, actif: true,
            compte: { select: { numero: true, nom: true } }, compteBanque: { select: { numero: true, nom: true } },
            vendor: { select: { nom: true } }, project: { select: { name: true } }, taxCode: { select: { code: true } }, _count: { select: { expenses: true } },
          },
        }),
        db.fixedAsset.findMany({ orderBy: [{ actif: "desc" }, { nom: "asc" }], take: 50, include: { compteActif: { select: { numero: true, nom: true } } } }),
      ]);
      const immobilisations = [];
      for (const x of assets) {
        const agg = await db.journalLine.aggregate({
          _sum: { credit: true },
          where: { accountId: x.compteAmortCumuleId, journalEntry: { sourceType: "AMORTISSEMENT", sourceId: { startsWith: `${x.id}:` }, statut: "COMPTABILISE", reversalOfId: null } },
        });
        const cumul = new Prisma.Decimal(agg._sum?.credit ?? 0);
        let dotationMensuelle = 0;
        try { dotationMensuelle = Number(montantAmortissementMensuel(x, cumul)); } catch { dotationMensuelle = 0; }
        immobilisations.push({
          id: x.id, nom: x.nom, categorie: x.categorie, actif: x.actif, cout: x.coutAcquisition, dateAcquisition: ymd(x.dateAcquisition),
          methode: x.methodeAmortissement, tauxOuDuree: x.tauxOuDuree, valeurResiduelle: x.valeurResiduelle, amortissementCumule: cumul, dotationMensuelle,
          compteActif: `${x.compteActif.numero} · ${x.compteActif.nom}`,
        });
      }
      return plat({ recurrents: recurrents.map(({ _count, ...r }) => ({ ...r, prochaineDate: ymd(r.prochaineDate), depensesGenerees: _count.expenses })), immobilisations });
    },
  },
  {
    nom: "comptabilite.periodesCloturees",
    module: "comptabilite",
    categorie: "lecture",
    description: "Clôtures de période (la plus récente d'abord) : date de clôture, note, par qui. Aucune écriture ne peut être datée avant la dernière clôture.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await ecritureCompta();
      const rows = await (await dbCompta()).periodClosing.findMany({ orderBy: { dateCloture: "desc" }, take: 50, select: { id: true, dateCloture: true, note: true, createdAt: true, closedBy: { select: { name: true } } } });
      return { derniere: rows[0] ? ymd(rows[0].dateCloture) : null, clotures: rows.map((r) => ({ id: r.id, dateCloture: ymd(r.dateCloture), note: r.note, par: r.closedBy?.name ?? null, le: ymd(r.createdAt) })) };
    },
  },
  {
    nom: "comptabilite.clotureControles",
    module: "comptabilite",
    categorie: "lecture",
    description:
      "Assistant « Fermer le mois » (page /comptabilite/cloture?mois=AAAA-MM) : ce qui empêche de fermer un mois — factures clients à envoyer, factures fournisseurs et écritures en brouillon, reçus scannés à valider, heures pointées non approuvées, transactions bancaires non classées ou non rapprochées (« réservé » sans accès à la banque), écritures déséquilibrées ou ajoutées dans une période fermée. Chaque ligne : nombre, statut (ok, bloquant, attention, reserve) et écran qui règle le point. Lecture seule : pour fermer, comptabilite.closePeriod (date = dernier jour du mois).",
    schema: { type: "object", properties: { mois: S.texte("Mois AAAA-MM (défaut : le mois précédent, heure de Québec)") } },
    appeler: async (a) => {
      await ecritureCompta();
      const { controlesClotureMois, moisAFermer } = await import("@/lib/accounting/cloture-mois");
      const { accesBanqueCourant } = await import("@/lib/finances-privees/verrou");
      return controlesClotureMois(await dbCompta(), strOu(a.mois) ?? moisAFermer(), { banque: await accesBanqueCourant() });
    },
  },
  {
    nom: "comptabilite.comptesIntercompagnies",
    module: "comptabilite",
    categorie: "lecture",
    description: "Comptes actifs de l'entreprise courante avec leur marque « intercompagnie » (éliminés dans les états consolidés, consultables dans le CRM).",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole(...rolesPour("comptabilite.lecture", "lire"));
      const comptes = await (await dbCompta()).account.findMany({ where: { actif: true }, select: { id: true, numero: true, nom: true, type: true, intercompagnie: true }, orderBy: { numero: "asc" } });
      return { comptes };
    },
  },

  // ═══ CENTRES « FAÇON QUICKBOOKS » (lots 0-1) ═════════════════════════════════
  {
    nom: "comptabilite.tableauDeBord",
    module: "comptabilite",
    categorie: "lecture",
    description:
      "Tableau de bord de la comptabilité (page /comptabilite) : barres d'argent des ventes (non facturé, ouvert, en retard, payé 30 jours) et des achats, résultat mois par mois sur 12 mois, résultat de l'année, dépenses par catégorie (année), trésorerie prévue sur 90 jours, liste « à faire » et prochaine déclaration TPS/TVQ. Sans les soldes bancaires (section privée).",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await finance();
      const { donneesTableauBord } = await import("@/lib/accounting/tableau-bord");
      const d = await donneesTableauBord(await dbCompta(), { banque: false });
      return plat({ ...d, banque: undefined });
    },
  },
  {
    nom: "comptabilite.liste",
    module: "comptabilite",
    outil: "liste_comptable",
    categorie: "lecture",
    description:
      "Listes du module Comptabilité avec les mêmes filtres que les pages : factures (clients), factures-fournisseurs, depenses, paiements-recus, paiements-emis, clients (facturé / encaissé / solde par client), fournisseurs (achats / à payer par fournisseur), journal (écritures du grand livre), plan-comptable (comptes et soldes). Retourne le nombre total, les totaux de toute la vue filtrée et 50 lignes par page.",
    schema: {
      type: "object",
      properties: {
        liste: S.choix(["factures", "factures-fournisseurs", "depenses", "paiements-recus", "paiements-emis", "clients", "fournisseurs", "journal", "plan-comptable"], "Liste voulue"),
        q: S.texte("Recherche (n°, nom, montant…)"),
        statut: S.texte("Filtre de la liste (ex. factures : ouvertes, en_retard, BROUILLON, PAYEE ; depenses : sans_recu, avec_projet ; journal : BROUILLON ou src:DEPENSE ; plan-comptable : ACTIF, CHARGES…)"),
        periode: S.choix(["tout", "mois", "mois_passe", "trimestre", "trimestre_passe", "annee", "annee_passe", "douze_mois", "perso"], "Période (défaut : tout)"),
        du: S.date("periode=perso : début AAAA-MM-JJ"),
        au: S.date("periode=perso : fin incluse AAAA-MM-JJ"),
        tri: S.texte("Clé de tri (ex. date, total, numero, client, solde)"),
        sens: S.choix(["asc", "desc"], "Sens du tri"),
        page: S.nombre("Page (50 lignes par page, défaut 1)"),
      },
      required: ["liste"],
    },
    appeler: async (a) => {
      await finance();
      const { LISTES, lireParams } = await import("@/lib/accounting/listes");
      const def = LISTES[str(a.liste)];
      if (!def) return { ok: false, error: "Liste inconnue" };
      const brut: Record<string, string> = {};
      for (const k of ["q", "statut", "periode", "du", "au", "tri", "sens"]) { const v = strOu(a[k]); if (v) brut[k] = v; }
      const pg = nombre(a.page);
      if (pg !== undefined) brut.page = String(pg);
      const p = lireParams(brut, def);
      const r = await def.charger(await dbCompta(), p);
      return {
        liste: def.nom, page: p.page, total: r.total, totaux: r.totaux,
        lignes: r.lignes.map((l) => ({ id: l.id, ...l.valeurs })),
      };
    },
  },
  {
    nom: "comptabilite.rapport",
    module: "comptabilite",
    categorie: "lecture",
    description:
      "Rapports détaillés du centre de rapports (mêmes options que les pages) : resultats (état des résultats : revenus, coût des travaux, bénéfice brut, charges, bénéfice net), bilan, depenses-categorie, ventes-client, depenses-fournisseur, grand-livre (compte requis : id du compte). Options : période, comparaison avec la période précédente ou l'année précédente (écart $ et %), colonnes par mois ou par trimestre, % des produits. Retourne les colonnes et les lignes du tableau.",
    schema: {
      type: "object",
      properties: {
        rapport: S.choix(["resultats", "bilan", "depenses-categorie", "ventes-client", "depenses-fournisseur", "grand-livre"], "Rapport voulu"),
        periode: S.choix(["mois", "mois_passe", "trimestre", "trimestre_passe", "annee", "annee_passe", "douze_mois", "perso"], "Période (défaut : cette année à ce jour)"),
        du: S.date("periode=perso : début AAAA-MM-JJ"),
        au: S.date("periode=perso : fin incluse AAAA-MM-JJ"),
        comparer: S.choix(["aucune", "precedente", "annee"], "Comparaison (défaut : aucune)"),
        colonnes: S.choix(["total", "mois", "trimestre"], "Colonnes (défaut : total ; depenses-categorie : mois)"),
        pct: S.bool("resultats : ajouter la colonne % des produits"),
        compte: S.texte("grand-livre : id du compte (voir comptabilite.liste plan-comptable)"),
      },
      required: ["rapport"],
    },
    appeler: async (a) => {
      await finance();
      const { RAPPORTS, lireOptions } = await import("@/lib/accounting/rapports-detail");
      const def = RAPPORTS[str(a.rapport)];
      if (!def) return { ok: false, error: "Rapport inconnu" };
      const brut: Record<string, string> = {};
      for (const k of ["periode", "du", "au", "comparer", "colonnes", "compte"]) { const v = strOu(a[k]); if (v) brut[k] = v; }
      if (booleen(a.pct)) brut.pct = "1";
      const o = lireOptions(brut, { colonnes: def.colonnesDefaut });
      const t = await def.construire(await dbCompta(), o);
      return {
        rapport: def.nom, titre: t.titre, periode: t.sousTitre, note: t.note,
        colonnes: [t.libelleColonne, ...t.colonnes.map((c) => c.label)],
        lignes: t.lignes.map((l) => ({ libelle: l.label, type: l.style ?? "ligne", valeurs: l.valeurs })),
      };
    },
  },
  {
    nom: "comptabilite.taxesTrimestres",
    module: "comptabilite",
    categorie: "lecture",
    description:
      "TPS/TVQ par trimestre civil d'une année (Exemple déclare aux 3 mois) : perçues, CTI, RTI, nettes, à remettre, échéance (fin du mois suivant) et état (à venir, en cours, à produire, terminée).",
    schema: { type: "object", properties: { annee: S.nombre("Année (défaut : l'année courante)") } },
    appeler: async (a) => {
      await finance();
      const { trimestresTaxes } = await import("@/lib/accounting/tableau-bord");
      const annee = nombre(a.annee) ?? new Date().getFullYear();
      return { annee, trimestres: await trimestresTaxes(await dbCompta(), annee) };
    },
  },
  {
    nom: "comptabilite.ecriture",
    module: "comptabilite",
    categorie: "lecture",
    description: "Détail d'une écriture du journal (par id ou par numéro EJ-…) : date, description, origine, statut, lignes (compte, débit, crédit, projet) et contrepassation.",
    schema: { type: "object", properties: { id: S.id("Écriture (id)"), numero: S.texte("ou numéro (ex. EJ-2026-00123)") } },
    appeler: async (a) => {
      await finance();
      const db = await dbCompta();
      const id = strOu(a.id);
      const numero = strOu(a.numero);
      if (!id && !numero) return { ok: false, error: "id ou numero requis" };
      const e = await db.journalEntry.findFirst({
        where: id ? { id } : { numero },
        include: {
          lignes: { orderBy: { ordre: "asc" }, include: { account: { select: { numero: true, nom: true } }, project: { select: { id: true, name: true } } } },
          reversalOf: { select: { numero: true } },
          reversedBy: { select: { numero: true } },
        },
      });
      if (!e) return { ok: false, error: "Écriture introuvable" };
      return plat({
        id: e.id, numero: e.numero, date: ymd(e.date), description: e.description, origine: e.sourceType, sourceId: e.sourceId, statut: e.statut,
        contrepasse: e.reversalOf?.numero ?? null, contrepasseePar: e.reversedBy?.numero ?? null,
        lignes: e.lignes.map((l) => ({ compte: `${l.account.numero} ${l.account.nom}`, debit: l.debit, credit: l.credit, description: l.description, projet: l.project?.name ?? null })),
      });
    },
  },

  // ═══ FACTURES CLIENTS ═══════════════════════════════════════════════════════
  {
    nom: "comptabilite.createInvoice",
    module: "comptabilite",
    categorie: "interne",
    description:
      "Crée une facture client en BROUILLON (numéro FAC-, totaux et TPS/TVQ calculés par ligne). Rien n'est comptabilisé ni envoyé : pour ça, comptabilite.sendAndPostInvoice. Ids des comptes et taxes : comptabilite.options.",
    schema: { type: "object", properties: { clientId: S.id("Client"), projectId: S.id("Projet (optionnel)"), dateEcheance: S.date("Échéance (optionnel)"), notes: S.texte("Notes"), lignes: SCHEMA_LIGNE }, required: ["clientId", "lignes"] },
    appeler: (a) => createInvoice({ clientId: str(a.clientId), projectId: strOu(a.projectId) ?? null, dateEcheance: strOu(a.dateEcheance) ?? null, notes: strOu(a.notes) ?? null, lignes: lignesDe(a.lignes) }),
  },
  {
    nom: "comptabilite.creerFactureDepuisDevis",
    module: "comptabilite",
    categorie: "interne",
    description:
      "Crée une facture client en BROUILLON depuis un devis ACCEPTÉ (options retenues à la signature, sinon toutes les lignes ; compte de produit et TPS+TVQ par défaut). Si le devis est déjà facturé, retourne la facture existante. REFUSÉ si la soumission est déjà facturée par versements (acompte, mi-chantier… : continuer par l'échéancier, projets → versements) : jamais une 2e facture à 100 %. Rien n'est comptabilisé ni envoyé.",
    schema: { type: "object", properties: { quoteId: S.id("Devis accepté") }, required: ["quoteId"] },
    appeler: (a) => creerFactureDepuisDevis(str(a.quoteId)),
  },
  {
    nom: "comptabilite.updateInvoice",
    module: "comptabilite",
    categorie: "interne",
    description:
      "Modifie une facture client encore en BROUILLON (refusé sinon : une facture comptabilisée se corrige par annulation/contrepassation). Seuls les champs fournis changent ; `lignes`, si fourni, remplace toutes les lignes (sinon elles sont gardées).",
    schema: { type: "object", properties: { id: S.id("Facture"), clientId: S.id("Client"), projectId: S.id("Projet (vide = aucun)"), dateEcheance: S.date("Échéance (vide = aucune)"), notes: S.texte("Notes"), lignes: SCHEMA_LIGNE }, required: ["id"] },
    appeler: async (a) => {
      const id = str(a.id);
      const f = await (await dbCompta()).invoice.findUnique({ where: { id }, include: { lignes: { orderBy: { ordre: "asc" } } } });
      if (!f) return { ok: false, error: "Facture introuvable." };
      const lignes: Ligne[] = a.lignes !== undefined ? lignesDe(a.lignes)
        : f.lignes.map((l) => ({ description: l.description, quantite: Number(l.quantite), prixUnitaire: Number(l.prixUnitaire), compteId: l.compteProduitId, taxCodeId: l.taxCodeId, projectId: l.projectId }));
      return updateInvoice(id, {
        clientId: strOu(a.clientId) ?? f.clientId,
        projectId: ou(a, "projectId", f.projectId),
        dateEcheance: ou(a, "dateEcheance", ymd(f.dateEcheance)),
        notes: ou(a, "notes", f.notes),
        lignes,
      });
    },
  },
  {
    nom: "comptabilite.deleteInvoice",
    module: "comptabilite",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT une facture client en brouillon (refusé si comptabilisée ou si des encaissements existent).",
    schema: { type: "object", properties: { id: S.id("Facture") }, required: ["id"] },
    appeler: (a) => deleteInvoice(str(a.id)),
  },
  {
    nom: "comptabilite.cancelInvoice",
    module: "comptabilite",
    categorie: "argent",
    description: "Annule une facture client comptabilisée : écriture de contrepassation au journal + statut ANNULEE (refusé s'il y a des encaissements). N'avise pas le client.",
    schema: { type: "object", properties: { id: S.id("Facture") }, required: ["id"] },
    appeler: (a) => cancelInvoice(str(a.id)),
  },
  {
    nom: "comptabilite.sendAndPostInvoice",
    module: "comptabilite",
    categorie: "argent",
    description:
      "Comptabilise une facture client (statut ENVOYEE, écriture au journal : Dr comptes clients / Cr produits + TPS/TVQ) PUIS l'envoie au client par courriel ET texto (lien vers le PDF, aucun montant dans le message). L'envoi est non bloquant : la facture reste comptabilisée même s'il échoue. Refusé si la facture n'est pas en BROUILLON (envoyée, payée ou annulée : jamais recomptabilisée ; pour renvoyer une facture émise : comptabilite.sendInvoiceToClient).",
    schema: { type: "object", properties: { id: S.id("Facture en brouillon") }, required: ["id"] },
    appeler: (a) => sendAndPostInvoice(str(a.id)),
  },
  {
    nom: "comptabilite.postInvoice",
    module: "comptabilite",
    categorie: "argent",
    description:
      "Comptabilise une facture client en brouillon SANS RIEN ENVOYER au client (statut ENVOYEE = émise, écriture au journal : Dr comptes clients / Cr produits + TPS/TVQ). Pour une facture déjà réglée hors CRM (dépôt reçu par virement) : inscrire ensuite le paiement (comptabilite.recordPaymentRecu). Pour comptabiliser ET envoyer : comptabilite.sendAndPostInvoice.",
    schema: { type: "object", properties: { id: S.id("Facture en brouillon") }, required: ["id"] },
    appeler: (a) => postInvoice(str(a.id)),
  },
  {
    nom: "comptabilite.sendInvoiceToClient",
    module: "comptabilite",
    categorie: "sortant",
    description:
      "Envoie (ou renvoie) au client une facture déjà comptabilisée : courriel et/ou texto avec le lien public du PDF (aucun montant dans le message). Refusé pour un brouillon ou une facture annulée. Ne comptabilise rien.",
    schema: { type: "object", properties: { id: S.id("Facture"), viaEmail: S.bool("Par courriel (défaut true)"), viaSms: S.bool("Par texto (défaut true)") }, required: ["id"] },
    appeler: (a) => sendInvoiceToClient(str(a.id), { viaEmail: a.viaEmail === undefined ? true : booleen(a.viaEmail), viaSms: a.viaSms === undefined ? true : booleen(a.viaSms) }),
  },
  {
    nom: "comptabilite.envoyerRecuPaiement",
    module: "comptabilite",
    categorie: "sortant",
    description:
      "Envoie au client le REÇU d'un encaissement par courriel : montant reçu, date, facture réglée, total payé et solde restant, lien du PDF de la facture (courriel transactionnel : montants permis ; jamais de texto). paymentId = l'encaissement (PAY-…) d'une facture client. Refusé pour un remboursement ou une facture annulée. Approbation de l'admin.",
    schema: { type: "object", properties: { paymentId: S.id("Encaissement (Payment) d'une facture client") }, required: ["paymentId"] },
    appeler: (a) => envoyerRecuPaiement(str(a.paymentId)),
  },
  {
    nom: "comptabilite.recordPaymentRecu",
    module: "comptabilite",
    categorie: "argent",
    description: "Enregistre et comptabilise un encaissement sur une facture client (PAY-, Dr banque / Cr comptes clients) ; la facture passe PAYEE quand le total est couvert. Montant négatif = remboursement d'une note de crédit. Refusé : facture en brouillon, annulée ou déjà payée, montant nul ou de signe contraire au total, montant supérieur au reste dû (trop-perçu = écriture manuelle). Deux appels simultanés sont traités l'un après l'autre (jamais de double paiement).",
    schema: { type: "object", properties: { invoiceId: S.id("Facture"), montant: S.nombre("Montant reçu ($, taxes incluses)"), compteBanqueId: S.id("Compte de banque qui reçoit (comptabilite.options → comptesBanque)"), date: S.date("Date du paiement AAAA-MM-JJ, jour de Québec (défaut : aujourd'hui à Québec)") }, required: ["invoiceId", "montant", "compteBanqueId"] },
    appeler: (a) => recordPaymentRecu(str(a.invoiceId), nombre(a.montant) ?? 0, str(a.compteBanqueId), strOu(a.date)),
  },

  // ═══ FACTURES FOURNISSEURS ══════════════════════════════════════════════════
  {
    nom: "comptabilite.createBill",
    module: "comptabilite",
    categorie: "interne",
    description: "Crée une facture fournisseur en BROUILLON (numéro FF-, totaux et TPS/TVQ calculés). Rien n'est comptabilisé : pour ça, comptabilite.postBillAction.",
    schema: { type: "object", properties: { vendorId: S.id("Fournisseur"), projectId: S.id("Projet (optionnel)"), numeroFournisseur: S.texte("N° de facture du fournisseur"), dateEcheance: S.date("Échéance"), lignes: SCHEMA_LIGNE }, required: ["vendorId", "lignes"] },
    appeler: (a) => createBill({ vendorId: str(a.vendorId), projectId: strOu(a.projectId) ?? null, numeroFournisseur: strOu(a.numeroFournisseur) ?? null, dateEcheance: strOu(a.dateEcheance) ?? null, lignes: lignesDe(a.lignes) }),
  },
  {
    nom: "comptabilite.updateBill",
    module: "comptabilite",
    categorie: "interne",
    description: "Modifie une facture fournisseur encore en BROUILLON (refusé sinon). Seuls les champs fournis changent ; `lignes`, si fourni, remplace toutes les lignes.",
    schema: { type: "object", properties: { id: S.id("Facture fournisseur"), vendorId: S.id("Fournisseur"), projectId: S.id("Projet (vide = aucun)"), numeroFournisseur: S.texte("N° du fournisseur"), dateEcheance: S.date("Échéance (vide = aucune)"), lignes: SCHEMA_LIGNE }, required: ["id"] },
    appeler: async (a) => {
      const id = str(a.id);
      const b = await (await dbCompta()).bill.findUnique({ where: { id }, include: { lignes: { orderBy: { ordre: "asc" } } } });
      if (!b) return { ok: false, error: "Facture fournisseur introuvable." };
      const lignes: Ligne[] = a.lignes !== undefined ? lignesDe(a.lignes)
        : b.lignes.map((l) => ({ description: l.description, quantite: Number(l.quantite), prixUnitaire: Number(l.prixUnitaire), compteId: l.compteId, taxCodeId: l.taxCodeId, projectId: l.projectId }));
      return updateBill(id, {
        vendorId: strOu(a.vendorId) ?? b.vendorId,
        projectId: ou(a, "projectId", b.projectId),
        numeroFournisseur: ou(a, "numeroFournisseur", b.numeroFournisseur),
        dateEcheance: ou(a, "dateEcheance", ymd(b.dateEcheance)),
        lignes,
      });
    },
  },
  {
    nom: "comptabilite.postBillAction",
    module: "comptabilite",
    categorie: "argent",
    description: "Comptabilise une facture fournisseur (statut A_PAYER, écriture : Dr charges + CTI/RTI / Cr comptes fournisseurs). Refusé si elle n'est pas en BROUILLON (payée ou annulée : jamais recomptabilisée).",
    schema: { type: "object", properties: { id: S.id("Facture fournisseur en brouillon") }, required: ["id"] },
    appeler: (a) => postBillAction(str(a.id)),
  },
  {
    nom: "comptabilite.recordPaymentEmis",
    module: "comptabilite",
    categorie: "argent",
    description: "Enregistre et comptabilise un paiement à un fournisseur (PAY-, Dr comptes fournisseurs / Cr banque) ; la facture passe PAYEE quand le total est couvert. Refusé : facture en brouillon, annulée ou déjà payée, montant nul ou de signe contraire au total (note de crédit = montant négatif), montant supérieur au reste dû. Deux appels simultanés sont traités l'un après l'autre (jamais de double paiement).",
    schema: { type: "object", properties: { billId: S.id("Facture fournisseur"), montant: S.nombre("Montant payé ($)"), compteBanqueId: S.id("Compte qui paie (comptabilite.options → comptesBanque)"), date: S.date("Date du paiement AAAA-MM-JJ, jour de Québec (défaut : aujourd'hui à Québec)") }, required: ["billId", "montant", "compteBanqueId"] },
    appeler: (a) => recordPaymentEmis(str(a.billId), nombre(a.montant) ?? 0, str(a.compteBanqueId), strOu(a.date)),
  },
  {
    nom: "comptabilite.deleteBill",
    module: "comptabilite",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT une facture fournisseur en brouillon (refusé si comptabilisée ou payée en partie).",
    schema: { type: "object", properties: { id: S.id("Facture fournisseur") }, required: ["id"] },
    appeler: (a) => deleteBill(str(a.id)),
  },
  {
    nom: "comptabilite.cancelBill",
    module: "comptabilite",
    categorie: "argent",
    description: "Annule une facture fournisseur comptabilisée : contrepassation de l'écriture + statut ANNULEE (refusé s'il y a des paiements).",
    schema: { type: "object", properties: { id: S.id("Facture fournisseur") }, required: ["id"] },
    appeler: (a) => cancelBill(str(a.id)),
  },
  {
    nom: "comptabilite.createVendor",
    module: "comptabilite",
    categorie: "interne",
    description: "Crée une fiche fournisseur (nom seulement) pour les factures fournisseurs et dépenses. Aucune écriture comptable.",
    schema: { type: "object", properties: { nom: S.texte("Nom du fournisseur") }, required: ["nom"] },
    appeler: (a) => createVendor(str(a.nom)),
  },

  // ═══ DÉPENSES DIRECTES ══════════════════════════════════════════════════════
  {
    nom: "comptabilite.createExpense",
    module: "comptabilite",
    categorie: "argent",
    description:
      "Crée ET comptabilise une dépense payée (DEP-, Dr charge + CTI/RTI / Cr compte de paiement) ; TPS/TVQ calculées depuis le montant HT et le code de taxe. Un odomètre plus récent met à jour le véhicule.",
    schema: {
      type: "object",
      properties: {
        compteId: S.id("Compte de charge"), montant: S.nombre("Montant HT ($, > 0)"), compteBanqueId: S.id("Compte de paiement (banque, carte)"),
        taxCodeId: S.id("Code de taxe (optionnel)"), date: S.date("Date AAAA-MM-JJ, jour de Québec (défaut : aujourd'hui à Québec)"), vendorId: S.id("Fournisseur"), projectId: S.id("Projet"),
        vehicleId: S.id("Véhicule"), odometre: S.nombre("Odomètre (km)"), litres: S.nombre("Litres (carburant)"), note: S.texte("Note"),
      },
      required: ["compteId", "montant", "compteBanqueId"],
    },
    appeler: (a) =>
      createExpense({
        compteId: str(a.compteId), montant: nombre(a.montant) ?? 0, compteBanqueId: str(a.compteBanqueId), taxCodeId: strOu(a.taxCodeId) ?? null,
        date: strOu(a.date) ?? null, vendorId: strOu(a.vendorId) ?? null, projectId: strOu(a.projectId) ?? null, vehicleId: strOu(a.vehicleId) ?? null,
        odometre: nombre(a.odometre) ?? null, litres: nombre(a.litres) ?? null, note: strOu(a.note) ?? null,
      }),
  },
  {
    nom: "comptabilite.updateExpense",
    module: "comptabilite",
    categorie: "argent",
    description:
      "Corrige une dépense comptabilisée : contrepassation de l'ancienne écriture puis nouvelle écriture avec les valeurs corrigées. Seuls les champs fournis changent (montant HT, TPS et TVQ exacts du reçu ; sans tps/tvq, les taxes actuelles sont gardées). Refusé si la dépense est rapprochée d'une transaction du relevé et que le nouveau total diffère du relevé (la délier d'abord : comptabilite.delierTransaction).",
    schema: {
      type: "object",
      properties: {
        id: S.id("Dépense"), date: S.date("Date"), compteId: S.id("Compte de charge"), montant: S.nombre("Montant HT (négatif = remboursement)"), tps: S.nombre("TPS exacte"), tvq: S.nombre("TVQ exacte"),
        compteBanqueId: S.id("Compte de paiement"), vendorId: S.id("Fournisseur (vide = aucun)"), projectId: S.id("Projet (vide = aucun)"), note: S.texte("Note"),
      },
      required: ["id"],
    },
    appeler: async (a) => {
      const id = str(a.id);
      const e = await (await dbCompta()).expense.findUnique({ where: { id } });
      if (!e) return { ok: false, error: "Dépense introuvable." };
      return updateExpense(id, {
        date: strOu(a.date) ?? ymd(e.date)!,
        compteId: strOu(a.compteId) ?? e.compteId,
        montant: nombre(a.montant) ?? Number(e.montant),
        tps: nombre(a.tps) ?? Number(e.tps),
        tvq: nombre(a.tvq) ?? Number(e.tvq),
        compteBanqueId: strOu(a.compteBanqueId) ?? e.compteBanqueId,
        vendorId: ou(a, "vendorId", e.vendorId),
        projectId: ou(a, "projectId", e.projectId),
        note: ou(a, "note", e.note),
      });
    },
  },
  {
    nom: "comptabilite.deleteExpense",
    module: "comptabilite",
    categorie: "suppression",
    description: "Supprime une dépense : son écriture est d'abord contrepassée au journal, puis la pièce est retirée définitivement. La transaction du relevé bancaire qui y était reliée redevient « À classer ».",
    schema: { type: "object", properties: { id: S.id("Dépense") }, required: ["id"] },
    appeler: (a) => deleteExpense(str(a.id)),
  },

  // ═══ CLÔTURE ET BANQUE (treso-actions) ══════════════════════════════════════
  {
    nom: "comptabilite.closePeriod",
    module: "comptabilite",
    categorie: "argent",
    description: "Clôture la période comptable jusqu'à une date (incluse) : plus aucune écriture datée avant ne pourra être comptabilisée. Doit être postérieure à la dernière clôture.",
    schema: { type: "object", properties: { date: S.date("Date de clôture AAAA-MM-JJ"), note: S.texte("Note") }, required: ["date"] },
    appeler: (a) => closePeriod(str(a.date), strOu(a.note)),
  },
  {
    nom: "comptabilite.reopenLastPeriod",
    module: "comptabilite",
    categorie: "argent",
    description: "Réouvre la DERNIÈRE période clôturée (supprime cette clôture). Réservé ADMIN / SUPERADMIN.",
    schema: { type: "object", properties: {} },
    appeler: () => reopenLastPeriod(),
  },
  {
    nom: "comptabilite.createBankAccount",
    module: "comptabilite",
    banquePrivee: true,
    categorie: "argent",
    description: "Crée un compte bancaire pour le rapprochement, relié à un compte de trésorerie du grand livre. Avec sourceChrome + refExterne : relié au téléchargement automatique des transactions (AccèsD Affaires / BNC, réservé à l'administrateur désigné).",
    schema: { type: "object", properties: { nom: S.texte("Nom (ex. Desjardins opérations)"), accountId: S.id("Compte GL de trésorerie (comptabilite.options → comptesBanque)"), numeroCompte: S.texte("Numéro de compte (optionnel)"), sourceChrome: S.texte("Import automatique : accesd ou bnc (optionnel)"), refExterne: S.texte(`Numéro du compte dans le portail de la banque, ex. ${NUMERO_COMPTE_PORTAIL_OPERATRICE} (requis avec sourceChrome)`) }, required: ["nom", "accountId"] },
    appeler: (a) => createBankAccount(str(a.nom), str(a.accountId), strOu(a.numeroCompte), strOu(a.sourceChrome), strOu(a.refExterne)),
  },
  {
    nom: "comptabilite.importBankCsv",
    module: "comptabilite",
    banquePrivee: true,
    categorie: "argent",
    description:
      "Importe un relevé bancaire à partir du TEXTE CSV dans un compte bancaire, pour le rapprochement. Colonnes lues dans l'en-tête (date, description, montant signé — ou retrait et dépôt ; le solde n'est jamais lu ; guillemets et milliers compris), ou 3 colonnes date | description | montant sans en-tête, ou `mappage`. Un second import ne double plus rien : une transaction déjà au compte (même jour, même montant) est ignorée et comptée (`ignorees`). `apercu: true` lit seulement (colonnes détectées, 10 premières lignes, nombre de nouvelles) sans rien importer. Aucune écriture comptable.",
    schema: {
      type: "object",
      properties: {
        bankAccountId: S.id("Compte bancaire"),
        csv: S.texte("Contenu CSV du relevé (texte)"),
        mappage: S.objet("Optionnel : colonnes à lire (index à partir de 0) { date, description: [index…], montant } ou { date, description, retrait, depot } ; défaut : en-tête du fichier"),
        apercu: S.bool("Optionnel : vrai = aperçu seulement, rien n'est importé"),
      },
      required: ["bankAccountId", "csv"],
    },
    appeler: (a) => importBankCsv(str(a.bankAccountId), typeof a.csv === "string" ? a.csv : "", {
      mappage: a.mappage && typeof a.mappage === "object" && !Array.isArray(a.mappage) ? (a.mappage as MappageCsv) : undefined,
      apercu: booleen(a.apercu),
    }),
  },
  {
    nom: "comptabilite.toggleReconcile",
    module: "comptabilite",
    banquePrivee: true,
    categorie: "argent",
    description: "Inverse l'état « rapprochée » d'une transaction du relevé bancaire (rapprochée ↔ non rapprochée). Id : comptabilite.rapprochement.",
    schema: { type: "object", properties: { txId: S.id("Transaction bancaire") }, required: ["txId"] },
    appeler: (a) => toggleReconcile(str(a.txId)),
  },

  // ═══ RAPPROCHEMENT BANCAIRE (plan 20 étape 3 : transactions ↔ dépenses / paiements, jamais de doublon) ═══
  {
    nom: "comptabilite.rapprocherCompte",
    module: "comptabilite",
    categorie: "interne",
    banquePrivee: true,
    outil: "rapprocher_compte_bancaire",
    description: "Catalogue les transactions du relevé d'un compte bancaire (achat, virement, frais…) et relie chacune à la dépense ou au paiement DÉJÀ saisi au même montant : correspondance unique = liée d'office, plusieurs = à confirmer, aucune = à classer. Ne crée aucune écriture. Id du compte : comptabilite.rapprochement.",
    schema: { type: "object", properties: { bankAccountId: S.id("Compte bancaire") }, required: ["bankAccountId"] },
    appeler: (a) => rapprocherCompteBancaire(str(a.bankAccountId)),
  },
  {
    nom: "comptabilite.tresorerieEnDirect",
    module: "comptabilite",
    outil: "tresorerie_en_direct",
    categorie: "lecture",
    banquePrivee: true,
    description: "Trésorerie en direct : solde de chaque compte bancaire relié (lu sur le portail bancaire au dernier import, sinon grand livre) et écart avec le grand livre, liquidités et dettes (carte, marge), entrées/sorties du mois, dépenses par catégorie, prévision 30 jours (clients à encaisser, fournisseurs à payer, point bas) et alertes (solde bas, doublon, dépense inhabituelle, frais bancaires). Lecture seule. Réservé à l'administrateur désigné.",
    schema: { type: "object", properties: {} },
    appeler: () => tresorerieEnDirect(),
  },
  {
    nom: "comptabilite.candidatsTransaction",
    module: "comptabilite",
    categorie: "lecture",
    banquePrivee: true,
    description: "Pièces du CRM (dépenses, paiements) qui peuvent correspondre à une transaction bancaire : même montant, même compte de paiement, dates proches, pas déjà reliées. Id de la transaction : comptabilite.rapprochement.",
    schema: { type: "object", properties: { txId: S.id("Transaction bancaire") }, required: ["txId"] },
    appeler: (a) => candidatsTransaction(str(a.txId)),
  },
  {
    nom: "comptabilite.lierTransaction",
    module: "comptabilite",
    categorie: "interne",
    banquePrivee: true,
    description: "Relie une transaction bancaire à UNE dépense (type EXPENSE) ou UN paiement (type PAYMENT) proposé par comptabilite.candidatsTransaction. Refusé si la pièce ne correspond pas ou est déjà reliée ailleurs. Aucune écriture.",
    schema: { type: "object", properties: { txId: S.id("Transaction bancaire"), type: S.texte("EXPENSE ou PAYMENT"), id: S.id("Dépense ou paiement") }, required: ["txId", "type", "id"] },
    appeler: (a) => lierTransaction(str(a.txId), str(a.type), str(a.id)),
  },
  {
    nom: "comptabilite.delierTransaction",
    module: "comptabilite",
    categorie: "interne",
    banquePrivee: true,
    description: "Retire le lien entre une transaction bancaire et sa pièce (la transaction redevient « à classer »). Aucune écriture.",
    schema: { type: "object", properties: { txId: S.id("Transaction bancaire") }, required: ["txId"] },
    appeler: (a) => delierTransaction(str(a.txId)),
  },
  {
    nom: "comptabilite.ignorerTransaction",
    module: "comptabilite",
    categorie: "interne",
    banquePrivee: true,
    description: "Marque une transaction bancaire comme ne demandant aucune pièce (transfert entre comptes, paiement de la carte de crédit, mouvement personnel), ou la remet « à classer » (ignorer=false).",
    schema: { type: "object", properties: { txId: S.id("Transaction bancaire"), ignorer: S.bool("true = ignorer (défaut), false = remettre à classer") }, required: ["txId"] },
    appeler: (a) => ignorerTransaction(str(a.txId), a.ignorer === undefined ? true : booleen(a.ignorer)),
  },
  {
    nom: "comptabilite.creerDepenseDepuisTransaction",
    module: "comptabilite",
    categorie: "argent",
    banquePrivee: true,
    description: "Crée ET comptabilise la dépense qui manque à partir d'une sortie du relevé bancaire (date, total TTC EXACT au cent et compte de paiement repris de la transaction ; avec un code de taxe, HT/TPS/TVQ extraits et la TVQ ajustée au cent), puis la relie à la transaction, le tout d'un seul bloc : elle ne pourra pas donner une 2e dépense (2e appel refusé). Vérifier d'abord comptabilite.candidatsTransaction (une pièce existe peut-être déjà).",
    schema: {
      type: "object",
      properties: {
        txId: S.id("Transaction bancaire (sortie d'argent, pas encore reliée)"), compteId: S.id("Compte de charge (comptabilite.options)"),
        taxCodeId: S.id("Code de taxes inclus dans le montant (optionnel ; absent = aucune taxe)"), vendorId: S.id("Fournisseur (optionnel)"),
        projectId: S.id("Projet (optionnel)"), note: S.texte("Note (optionnel)"),
      },
      required: ["txId", "compteId"],
    },
    appeler: (a) => creerDepenseDepuisTransaction(str(a.txId), { compteId: str(a.compteId), taxCodeId: strOu(a.taxCodeId) ?? null, vendorId: strOu(a.vendorId) ?? null, projectId: strOu(a.projectId) ?? null, note: strOu(a.note) ?? null }),
  },

  {
    nom: "comptabilite.groupesBanqueAClasser",
    module: "comptabilite",
    categorie: "lecture",
    banquePrivee: true,
    outil: "banque_groupes_a_classer",
    description: "Transactions bancaires encore à classer, regroupées par marchand et par compte bancaire : nombre, sorties, entrées, période, exemples de libellés et proposition (Exemple / personnel / à décider, compte de charge suggéré, taxes). Lecture seule. Réservé à l'administrateur désigné.",
    schema: { type: "object", properties: {} },
    appeler: () => groupesBanqueAClasser(),
  },
  {
    nom: "comptabilite.classerBanqueAuto",
    module: "comptabilite",
    categorie: "argent",
    banquePrivee: true,
    description: "Classe automatiquement les transactions bancaires à classer : reçu déjà saisi sur le mauvais compte de paiement = compte corrigé (contrepassation + nouvelle écriture) et lien ; marchand sûr de Exemple (quincaillerie, location, pavage…) = dépense créée depuis la transaction ; personnel sûr = ignorée sans écriture. appliquer=false = à blanc (bilan seul).",
    schema: { type: "object", properties: { appliquer: S.bool("false = à blanc, rien n'est écrit (défaut true)") } },
    appeler: (a) => classerBanqueAuto(a.appliquer === undefined ? true : booleen(a.appliquer)),
  },
  {
    nom: "comptabilite.classerGroupeBanque",
    module: "comptabilite",
    categorie: "argent",
    banquePrivee: true,
    description: "Décision pour un groupe entier de transactions à classer (clé et compte bancaire : comptabilite.groupesBanqueAClasser ; clé « __inconnus__ » = tous les marchands inconnus du compte) : PERSONNEL = ignorées sans écriture ; DEPENSE = une dépense créée et comptabilisée par sortie, au compte de charge donné, taxes QC incluses (taxe=QC) ou aucune (AUCUNE).",
    schema: {
      type: "object",
      properties: {
        bankAccountId: S.id("Compte bancaire"), cle: S.texte("Clé du groupe"), type: S.texte("PERSONNEL ou DEPENSE"),
        compteId: S.id("Compte de charge (DEPENSE)"), taxe: S.texte("QC ou AUCUNE (DEPENSE, défaut QC)"),
      },
      required: ["bankAccountId", "cle", "type"],
    },
    appeler: (a) => classerGroupeBanque(str(a.bankAccountId), str(a.cle),
      str(a.type) === "DEPENSE" ? { type: "DEPENSE", compteId: str(a.compteId), taxe: str(a.taxe) === "AUCUNE" ? "AUCUNE" : "QC" } : { type: "PERSONNEL" }),
  },

  // ═══ VIREMENTS ET PAIEMENTS DANS ACCÈSD (plan 20 phase 2c : chaque opération approuvée par l'admin) ═══
  {
    nom: "comptabilite.beneficiairesBancaires",
    // Banque privée de Exemple (AccèsD / poste local) : n'existe pas pour une autre entreprise (audit 2e organisation, M8).
    operateurSeulement: true,
    module: "comptabilite",
    categorie: "lecture",
    banquePrivee: true,
    outil: "banque_beneficiaires",
    description: "Bénéficiaires déjà inscrits dans le portail bancaire : destinataires Interac, fournisseurs de paiement de factures, comptes de destination des virements (Visa Affaires de Exemple). Seuls eux peuvent recevoir un virement ou un paiement. Lecture seule. Réservé à l'administrateur désigné.",
    schema: { type: "object", properties: { rafraichir: S.bool("true = relire le portail bancaire (sinon liste gardée 30 min)") } },
    appeler: (a) => beneficiairesBancaires(a.rafraichir === undefined ? false : booleen(a.rafraichir)),
  },
  {
    nom: "comptabilite.demanderOperationBancaire",
    // Banque privée de Exemple (AccèsD / poste local) : n'existe pas pour une autre entreprise (audit 2e organisation, M8).
    operateurSeulement: true,
    module: "comptabilite",
    categorie: "interne",
    banquePrivee: true,
    description: `Prépare une demande de virement Interac, de paiement de facture ou de virement vers la Visa de Exemple, depuis le compte ${NUMERO_COMPTE_PORTAIL_OPERATRICE} : crée seulement la demande dans Approbations ; RIEN n'est envoyé tant que l'admin n'a pas approuvé.`,
    schema: {
      type: "object",
      properties: {
        type: S.texte("interac (virement Interac), facture (paiement de facture) ou virement (vers une carte de crédit de l'entreprise)"),
        montant: S.nombre("Montant en dollars"),
        destinataire: S.texte("interac : nom EXACT du destinataire déjà inscrit dans le portail bancaire (comptabilite.beneficiairesBancaires)"),
        fournisseur: S.texte("facture : fournisseur déjà inscrit (ex. Revenu Québec, SAAQ)"), reference: S.texte("facture : numéro de référence (facultatif)"),
        vers: S.texte("virement : identifiant d'une carte de l'entreprise (BANQUE_VIREMENT_CIBLES)"),
        message: S.texte("Message au destinataire (facultatif)"), note: S.texte("Note interne (portail bancaire) (facultatif)"),
        question: S.texte("interac sans dépôt automatique : question de sécurité"), reponse: S.texte("interac sans dépôt automatique : réponse"),
        billId: S.id("Facture fournisseur payée (facultatif) : paiement PAY- comptabilisé après confirmation"),
      },
      required: ["type", "montant"],
    },
    appeler: (a) => demanderOperationBancaire({ type: str(a.type) as "interac" | "facture" | "virement", montant: Number(a.montant), destinataire: strOu(a.destinataire), fournisseur: strOu(a.fournisseur), reference: strOu(a.reference), vers: strOu(a.vers), message: strOu(a.message), note: strOu(a.note), question: strOu(a.question), reponse: strOu(a.reponse), billId: strOu(a.billId) ?? null }),
  },
  {
    nom: "comptabilite.executerOperationBancaire",
    // Banque privée de Exemple (AccèsD / poste local) : n'existe pas pour une autre entreprise (audit 2e organisation, M8).
    operateurSeulement: true,
    module: "comptabilite",
    categorie: "argent",
    banquePrivee: true,
    outil: "banque_virement_paiement",
    description: `Virement Interac, paiement de facture ou virement vers la Visa Affaires de Exemple dans AccèsD, depuis ${NUMERO_COMPTE_PORTAIL_OPERATRICE}, vers un bénéficiaire DÉJÀ inscrit (comptabilite.beneficiairesBancaires). Approbation de l'admin obligatoire ; exécuté une seule fois ; la page de révision de la banque doit montrer le montant et le destinataire. Avec billId : paiement comptabilisé sur la facture fournisseur.`,
    schema: {
      type: "object",
      properties: {
        type: S.texte("interac (virement Interac), facture (paiement de facture) ou virement (vers une carte de crédit de l'entreprise)"),
        montant: S.nombre("Montant en dollars"),
        destinataire: S.texte("interac : nom EXACT du destinataire déjà inscrit dans le portail bancaire (comptabilite.beneficiairesBancaires)"),
        fournisseur: S.texte("facture : fournisseur déjà inscrit (ex. Revenu Québec, SAAQ)"), reference: S.texte("facture : numéro de référence (facultatif)"),
        vers: S.texte("virement : identifiant d'une carte de l'entreprise (BANQUE_VIREMENT_CIBLES)"),
        message: S.texte("Message au destinataire (facultatif)"), note: S.texte("Note interne (portail bancaire) (facultatif)"),
        question: S.texte("interac sans dépôt automatique : question de sécurité"), reponse: S.texte("interac sans dépôt automatique : réponse"),
        billId: S.id("Facture fournisseur payée (facultatif) : paiement PAY- comptabilisé après confirmation"),
      },
      required: ["type", "montant"],
    },
    appeler: (a) => executerOperationBancaire({ type: str(a.type) as "interac" | "facture" | "virement", montant: Number(a.montant), destinataire: strOu(a.destinataire), fournisseur: strOu(a.fournisseur), reference: strOu(a.reference), vers: strOu(a.vers), message: strOu(a.message), note: strOu(a.note), question: strOu(a.question), reponse: strOu(a.reponse), billId: strOu(a.billId) ?? null }),
  },

  // ═══ SERVICES FINANCIERS DU poste local (plan 20 : l'administrateur désigné seulement) ═══════
  {
    nom: "compta_chrome.etat",
    // Banque privée de Exemple (AccèsD / poste local) : n'existe pas pour une autre entreprise (audit 2e organisation, M8).
    operateurSeulement: true,
    module: "comptabilite",
    categorie: "lecture",
    banquePrivee: true,
    description: "État du service du poste local et des sessions du portail bancaire, du portail de paie et de Revenu Québec (dernier état connu). Réservé à l'administrateur désigné.",
    schema: { type: "object", properties: {} },
    appeler: () => etatConnexions(),
  },
  {
    nom: "comptabilite.importerTransactionsAuto",
    // Banque privée de Exemple (AccèsD / poste local) : n'existe pas pour une autre entreprise (audit 2e organisation, M8).
    operateurSeulement: true,
    module: "comptabilite",
    categorie: "interne",
    banquePrivee: true,
    outil: "importer_transactions_banque",
    description: "Télécharge les nouvelles transactions des comptes reliés au portail bancaire (depuis la dernière importée) et les ajoute pour le rapprochement (aucune écriture comptable). Session bancaire expirée = l'admin est alerté de rouvrir la session. Réservé à l'administrateur désigné.",
    schema: { type: "object", properties: {} },
    appeler: () => importerTransactionsAuto(),
  },
  {
    nom: "compta_chrome.verifier",
    // Banque privée de Exemple (AccèsD / poste local) : n'existe pas pour une autre entreprise (audit 2e organisation, M8).
    operateurSeulement: true,
    module: "comptabilite",
    categorie: "lecture",
    banquePrivee: true,
    description: "Ouvre le portail bancaire, le portail de paie et Revenu Québec dans le Chrome du poste local et vérifie que chaque session est encore ouverte (lecture seule, environ 1 min). Réservé à l'administrateur désigné.",
    schema: { type: "object", properties: {} },
    appeler: () => verifierConnexions(),
  },

  // ═══ RÉCURRENTS, AMORTISSEMENT, MAIN-D'ŒUVRE ════════════════════════════════
  {
    nom: "comptabilite.createRecurring",
    module: "comptabilite",
    categorie: "argent",
    description: "Crée une dépense récurrente (loyer, assurance, abonnement…) qui sera générée ET comptabilisée automatiquement à chaque échéance.",
    schema: {
      type: "object",
      properties: {
        nom: S.texte("Nom"), compteId: S.id("Compte de charge"), montant: S.nombre("Montant HT ($, > 0)"), compteBanqueId: S.id("Compte payeur"),
        frequence: S.choix(FREQUENCES, "Fréquence"), prochaineDate: S.date("Première échéance AAAA-MM-JJ"),
        taxCodeId: S.id("Code de taxe"), vendorId: S.id("Fournisseur"), projectId: S.id("Projet"),
      },
      required: ["nom", "compteId", "montant", "compteBanqueId", "frequence", "prochaineDate"],
    },
    appeler: (a) =>
      createRecurring({
        nom: str(a.nom), compteId: str(a.compteId), montant: nombre(a.montant) ?? 0, compteBanqueId: str(a.compteBanqueId),
        frequence: (str(a.frequence) || "MENSUEL") as FrequenceRecurrence, prochaineDate: str(a.prochaineDate),
        taxCodeId: strOu(a.taxCodeId) ?? null, vendorId: strOu(a.vendorId) ?? null, projectId: strOu(a.projectId) ?? null,
      }),
  },
  {
    nom: "comptabilite.toggleRecurring",
    module: "comptabilite",
    categorie: "argent",
    description: "Active ou suspend (inverse) une dépense récurrente : suspendue, elle n'est plus générée ni comptabilisée.",
    schema: { type: "object", properties: { id: S.id("Dépense récurrente") }, required: ["id"] },
    appeler: (a) => toggleRecurring(str(a.id)),
  },
  {
    nom: "comptabilite.generateRecurringNow",
    module: "comptabilite",
    categorie: "argent",
    description: "Génère et comptabilise maintenant toutes les dépenses récurrentes échues (idempotent ; fin de mois juste : 31 janv. → 28 févr. → 31 mars). Une récurrence à la fois : une erreur (période fermée, compte inactif…) n'arrête pas les autres ; le résultat donne le nombre générées et la liste des récurrences non générées avec leur raison (refus seulement si rien n'a pu être généré).",
    schema: { type: "object", properties: {} },
    appeler: () => generateRecurringNow(),
  },
  {
    nom: "comptabilite.createAsset",
    module: "comptabilite",
    categorie: "argent",
    description: "Crée une immobilisation (véhicule, équipement…) à amortir : coût, date, méthode (linéaire en années ou dégressif à taux annuel), valeur résiduelle et ses trois comptes. N'écrit rien au journal tant qu'aucune dotation n'est comptabilisée.",
    schema: {
      type: "object",
      properties: {
        nom: S.texte("Nom"), categorie: S.texte("Catégorie"), coutAcquisition: S.nombre("Coût d'acquisition ($)"), dateAcquisition: S.date("Date d'acquisition"),
        methodeAmortissement: S.choix(METHODES, "Méthode"), tauxOuDuree: S.nombre("Années (LINEAIRE) ou taux annuel (DEGRESSIF, ex. 0.30)"),
        valeurResiduelle: S.nombre("Valeur résiduelle (défaut 0)"), compteActifId: S.id("Compte d'actif"), compteAmortCumuleId: S.id("Compte d'amortissement cumulé"), compteDotationId: S.id("Compte de dotation (charge)"),
      },
      required: ["nom", "coutAcquisition", "dateAcquisition", "methodeAmortissement", "tauxOuDuree", "compteActifId", "compteAmortCumuleId", "compteDotationId"],
    },
    appeler: (a) =>
      createAsset({
        nom: str(a.nom), categorie: strOu(a.categorie) ?? null, coutAcquisition: nombre(a.coutAcquisition) ?? 0, dateAcquisition: str(a.dateAcquisition),
        methodeAmortissement: (str(a.methodeAmortissement) || "LINEAIRE") as MethodeAmortissement, tauxOuDuree: nombre(a.tauxOuDuree) ?? 0,
        valeurResiduelle: nombre(a.valeurResiduelle) ?? 0, compteActifId: str(a.compteActifId), compteAmortCumuleId: str(a.compteAmortCumuleId), compteDotationId: str(a.compteDotationId),
      }),
  },
  {
    nom: "comptabilite.toggleAsset",
    module: "comptabilite",
    categorie: "argent",
    description: "Active ou désactive (inverse) une immobilisation : inactive, elle n'est plus amortie par la dotation mensuelle.",
    schema: { type: "object", properties: { id: S.id("Immobilisation") }, required: ["id"] },
    appeler: (a) => toggleAsset(str(a.id)),
  },
  {
    nom: "comptabilite.postAmortissementMois",
    module: "comptabilite",
    categorie: "argent",
    description: "Comptabilise la dotation d'amortissement d'un mois (datée au dernier jour) pour toutes les immobilisations actives ou une seule. Idempotent par immobilisation et mois.",
    schema: { type: "object", properties: { mois: S.texte("Mois AAAA-MM"), assetId: S.id("Une seule immobilisation (optionnel)") }, required: ["mois"] },
    appeler: (a) => postAmortissementMois(str(a.mois), strOu(a.assetId)),
  },
  {
    nom: "comptabilite.postLaborPeriode",
    module: "comptabilite",
    categorie: "argent",
    description: "Comptabilise le coût de main-d'œuvre (Dr 5050 par projet / Cr 2150) des pointages APPROUVÉS et terminés de la période. Idempotent par pointage.",
    schema: { type: "object", properties: { du: S.date("Début AAAA-MM-JJ"), au: S.date("Fin AAAA-MM-JJ incluse") }, required: ["du", "au"] },
    appeler: (a) => postLaborPeriode(str(a.du), str(a.au)),
  },

  // ═══ CONSOLIDATION ═════════════════════════════════════════════════════════
  {
    nom: "comptabilite.intercompagnie",
    module: "comptabilite",
    categorie: "argent",
    description: "Marque (ou démarque) un compte de l'entreprise courante comme intercompagnie (droit d'écriture comptable requis) : ses soldes seront éliminés dans les états consolidés (journalisé).",
    schema: { type: "object", properties: { accountId: S.id("Compte (comptabilite.comptesIntercompagnies)"), valeur: S.bool("true = intercompagnie, false = retirer") }, required: ["accountId", "valeur"] },
    appeler: async (a) => marquerIntercompagnie(await getOrgId(), str(a.accountId), booleen(a.valeur)),
  },
];
