/**
 * Widgets ARGENT et COMPTABILITÉ (vague 18). Rôles : ceux qui voient déjà la comptabilité (lib/securite/permissions.ts :
 * comptabilite.lecture = ADMIN, OFFICE, COMPTABLE ; écriture / banque = ADMIN, COMPTABLE ; + SUPERADMIN). Jamais FIELD,
 * CHARGE_PROJET, SOUS_TRAITANT ni VENDEUR_PAP.
 *
 * Banque privée (plan 20) : `ctx.peutBanque` est la valeur de `accesBanqueCourant()` (lib/finances-privees/verrou.ts),
 * posée par le registre. Tout widget qui lit un solde ou une transaction bancaire rend « Réservé » si elle est fausse,
 * AVANT toute lecture (fonction `banque` ci-dessous).
 *
 * Dates des pièces comptables : midi ou minuit UTC de leur jour de Québec → un mois = jours UTC (comme les trimestres
 * TPS/TVQ de lib/accounting/tableau-bord.ts). Pointage et reçus scannés : vrais instants → bornes en heure de Québec.
 */
import type { Prisma, Role } from "@prisma/client";
import type { CtxWidget, DefinitionWidget, DonneesWidget, LigneWidget, OptionWidget, Ton } from "../types";
import { rolesPour } from "@/lib/securite/permissions";
import { aujourdhuiQuebec, debutJourQuebec, decalerJour, lundiDe, partiesQuebec } from "@/lib/fuseau-quebec";
import { etatResultats, sommaireTaxes } from "@/lib/accounting/reports";
import { bornesTrimestre, prochaineRemise, trimestreDe } from "@/lib/accounting/tableau-bord";
import { controlesClotureMois, moisAFermer } from "@/lib/accounting/cloture-mois";
import { estFactureDeSoumission, resteAFacturer } from "@/lib/projects/versements";
import { STATUTS_ENGAGES, engageRestant } from "@/lib/achats/bons-regles";
import { ROLES_FINANCE_RECUS } from "@/lib/scan/avis-regles";

// ── Rôles ────────────────────────────────────────────────────────────────────
const uniques = (rs: Role[]): Role[] => [...new Set<Role>(["SUPERADMIN", ...rs])];
/** Lecture de la comptabilité (rapports, factures, fournisseurs). */
export const ROLES_COMPTA: Role[] = uniques(rolesPour("comptabilite.lecture", "lire"));
/** Écriture comptable : clôture, journal, banque. */
export const ROLES_COMPTA_ECRITURE: Role[] = uniques(rolesPour("comptabilite.ecriture", "ecrire"));
const ROLES_DIRECTION: Role[] = ["SUPERADMIN", "ADMIN"];

// ── Aides ────────────────────────────────────────────────────────────────────
type Opts = Record<string, string | number | boolean>;
const n = (v: Prisma.Decimal | number | string | null | undefined) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;
const JOUR = 86_400_000;
const MOIS_COURT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const FMT = new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD", minimumFractionDigits: 0, maximumFractionDigits: 0 });
export const dollars = (v: number) => FMT.format(Math.round(v));
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const pluriel = (k: number, mot: string) => `${k} ${mot}${k > 1 ? "s" : ""}`;

function nombre(o: Opts, cle: string, defaut: number, min: number, max: number): number {
  const v = Number(o[cle]);
  return Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : defaut;
}
const choix = (o: Opts, cle: string, defaut: string) => (typeof o[cle] === "string" && o[cle] ? String(o[cle]) : defaut);
const lignesMax = (o: Opts, taille: string) => nombre(o, "lignes", taille === "grand" ? 10 : 5, 1, 12);

const OPT_LIGNES: OptionWidget = { cle: "lignes", libelle: "Nombre de lignes", type: "nombre", defaut: 5, min: 1, max: 12 };
const OPT_MOIS: OptionWidget = {
  cle: "mois", libelle: "Mois", type: "choix", defaut: "courant",
  choix: [{ valeur: "courant", libelle: "Ce mois-ci" }, { valeur: "precedent", libelle: "Le mois passé" }],
};

/** Mois civil de Québec en jours UTC (pièces comptables). decalage −1 = mois précédent. */
export function moisComptable(maintenant: Date, decalage = 0) {
  const q = partiesQuebec(maintenant);
  const de = new Date(Date.UTC(q.annee, q.mois - 1 + decalage, 1));
  const fin = new Date(Date.UTC(q.annee, q.mois + decalage, 1) - 1);
  return { de, fin, label: `${MOIS_COURT[de.getUTCMonth()]} ${de.getUTCFullYear()}` };
}
/** Mois choisi dans les options et le mois qui le précède (pour la tendance). */
function moisOpt(ctx: CtxWidget, o: Opts) {
  const d = choix(o, "mois", "courant") === "precedent" ? -1 : 0;
  return { ...moisComptable(ctx.maintenant, d), avant: moisComptable(ctx.maintenant, d - 1) };
}

/** Début du mois courant de Québec, en INSTANT (reçus scannés, pointage). */
function debutMoisInstant(maintenant: Date): Date {
  const q = partiesQuebec(maintenant);
  return debutJourQuebec(`${q.annee}-${String(q.mois).padStart(2, "0")}-01`);
}

const vide = (message: string, lien?: string): DonneesWidget => ({ genre: "vide", message, lien });
/** Plan 20 : rien de bancaire sans ctx.peutBanque (= accesBanqueCourant()). */
const RESERVE: DonneesWidget = { genre: "vide", message: "Réservé" };

function tendance(actuel: number, avant: number, texte: string) {
  const sens = Math.abs(actuel - avant) < 0.5 ? "stable" : actuel > avant ? "hausse" : "baisse";
  return { sens: sens as "hausse" | "baisse" | "stable", texte: `${texte} : ${dollars(avant)}` };
}

// ── Comptes clients (même lecture que l'outil MCP list_receivables) ─────────
interface Recevable { numero: string; client: string; solde: number; retard: number; lien: string }

/** Factures ENVOYEE / EN_RETARD avec un solde ; retard = jours depuis l'échéance (sans échéance : la date). */
export async function lireRecevables(ctx: CtxWidget): Promise<Recevable[]> {
  const rows = await ctx.db.invoice.findMany({
    where: { statut: { in: ["ENVOYEE", "EN_RETARD"] } },
    select: {
      id: true, numero: true, date: true, dateEcheance: true, total: true,
      client: { select: { name: true } }, payments: { where: { sens: "RECU" }, select: { montant: true } },
    },
    orderBy: { date: "asc" },
    take: 500,
  });
  const today = Date.parse(`${aujourdhuiQuebec(ctx.maintenant)}T00:00:00Z`);
  return rows
    .map((r) => {
      const solde = r2(n(r.total) - r.payments.reduce((s, p) => s + n(p.montant), 0));
      const due = Date.parse(`${ymd(r.dateEcheance ?? r.date)}T00:00:00Z`);
      return { numero: r.numero, client: r.client.name, solde, retard: Math.round((today - due) / JOUR), lien: `/comptabilite/factures/${r.id}` };
    })
    .filter((x) => x.solde > 0.004)
    .sort((a, b) => b.retard - a.retard);
}

const tonRetard = (j: number): Ton => (j > 30 ? "alerte" : j > 0 ? "attention" : "neutre");

// ── Factures fournisseurs ouvertes ───────────────────────────────────────────
async function lireAPayer(ctx: CtxWidget) {
  const rows = await ctx.db.bill.findMany({
    where: { statut: { in: ["A_PAYER", "EN_RETARD"] } },
    select: { id: true, numero: true, date: true, dateEcheance: true, total: true, vendor: { select: { nom: true } }, payments: { select: { montant: true } } },
    orderBy: { dateEcheance: "asc" },
    take: 500,
  });
  return rows
    .map((b) => ({ id: b.id, numero: b.numero, fournisseur: b.vendor.nom, echeance: b.dateEcheance ?? b.date, solde: r2(n(b.total) - b.payments.reduce((s, p) => s + n(p.montant), 0)) }))
    .filter((b) => b.solde > 0.004);
}

// ── Définitions ──────────────────────────────────────────────────────────────
const base = { categorie: "argent" as const, roles: ROLES_COMPTA, fonction: "comptabilite", fraicheurS: 300 };

export const WIDGETS_ARGENT: DefinitionWidget[] = [
  {
    ...base,
    id: "argent.a-recevoir",
    titre: "Comptes clients",
    description: "Ce que les clients nous doivent : total des factures impayées et celles en retard.",
    icone: "HandCoins",
    tailles: ["petit", "moyen", "grand"],
    options: [{ cle: "retardMin", libelle: "En retard à partir de (jours)", type: "nombre", defaut: 1, min: 1, max: 120 }, OPT_LIGNES],
    charger: async (ctx, o, taille) => {
      const rec = await lireRecevables(ctx);
      if (!rec.length) return vide("Aucune facture client impayée.", "/comptabilite/factures");
      const min = nombre(o, "retardMin", 1, 1, 120);
      const retard = rec.filter((r) => r.retard >= min);
      const total = rec.reduce((s, r) => s + r.solde, 0);
      const totalRetard = retard.reduce((s, r) => s + r.solde, 0);
      if (taille === "petit") {
        return {
          genre: "chiffre", valeur: dollars(total), libelle: "À recevoir",
          sous: retard.length ? `${pluriel(retard.length, "facture")} en retard (${dollars(totalRetard)})` : "Rien en retard",
          ton: retard.length ? "attention" : "bon", lien: "/comptabilite/factures?statut=ouvertes",
        };
      }
      const max = lignesMax(o, taille);
      const lignes: LigneWidget[] = [
        { titre: "Total à recevoir", sous: pluriel(rec.length, "facture"), valeur: dollars(total), lien: "/comptabilite/factures?statut=ouvertes" },
        { titre: "En retard", sous: pluriel(retard.length, "facture"), valeur: dollars(totalRetard), ton: retard.length ? "alerte" : "bon", lien: "/comptabilite/factures?statut=en_retard" },
        ...retard.slice(0, max).map((r) => ({ titre: `${r.numero} · ${r.client}`, sous: `${r.retard} j de retard`, valeur: dollars(r.solde), ton: tonRetard(r.retard), lien: r.lien })),
      ];
      return { genre: "liste", lignes, lien: "/comptabilite/factures?statut=en_retard", plus: Math.max(0, retard.length - max) || undefined };
    },
  },
  {
    ...base,
    id: "argent.factures-en-retard",
    titre: "Factures clients en retard",
    description: "Les factures dont l'échéance est passée, les plus vieilles en premier.",
    icone: "AlarmClock",
    tailles: ["moyen", "grand"],
    options: [OPT_LIGNES],
    charger: async (ctx, o, taille) => {
      const retard = (await lireRecevables(ctx)).filter((r) => r.retard >= 1);
      if (!retard.length) return vide("Aucune facture en retard.", "/comptabilite/factures");
      const max = lignesMax(o, taille);
      return {
        genre: "liste",
        lignes: retard.slice(0, max).map((r) => ({ titre: r.client, sous: `${r.numero} · ${r.retard} j`, valeur: dollars(r.solde), ton: tonRetard(r.retard), lien: r.lien })),
        lien: "/comptabilite/factures?statut=en_retard",
        plus: Math.max(0, retard.length - max) || undefined,
      };
    },
  },
  {
    ...base,
    id: "argent.age-comptes-clients",
    titre: "Âge des comptes clients",
    description: "Les sommes dues par tranche de retard : à jour, 1-30, 31-60, 61-90 et plus de 90 jours.",
    icone: "Hourglass",
    tailles: ["moyen", "grand"],
    charger: async (ctx) => {
      const rec = await lireRecevables(ctx);
      if (!rec.length) return vide("Aucune facture client impayée.");
      const tranches: [string, (j: number) => boolean, Ton][] = [
        ["À jour", (j) => j <= 0, "bon"], ["1-30 j", (j) => j >= 1 && j <= 30, "neutre"], ["31-60 j", (j) => j > 30 && j <= 60, "attention"],
        ["61-90 j", (j) => j > 60 && j <= 90, "alerte"], ["90 j +", (j) => j > 90, "alerte"],
      ];
      return {
        genre: "repartition", libelle: "Dû par ancienneté ($)", lien: "/comptabilite/rapports/ages",
        parts: tranches.map(([etiquette, f, ton]) => ({ etiquette, ton, valeur: r2(rec.filter((r) => f(r.retard)).reduce((s, r) => s + r.solde, 0)) })),
      };
    },
  },
  {
    ...base,
    id: "argent.encaisse-mois",
    titre: "Encaissé ce mois",
    description: "Les paiements reçus des clients pendant le mois, comparés au mois d'avant.",
    icone: "Wallet",
    tailles: ["petit", "moyen"],
    options: [OPT_MOIS],
    charger: async (ctx, o) => {
      const m = moisOpt(ctx, o);
      const avant = m.avant;
      const [ici, prec] = await Promise.all([
        ctx.db.payment.aggregate({ where: { sens: "RECU", date: { gte: m.de, lte: m.fin } }, _sum: { montant: true }, _count: { _all: true } }),
        ctx.db.payment.aggregate({ where: { sens: "RECU", date: { gte: avant.de, lte: avant.fin } }, _sum: { montant: true } }),
      ]);
      const v = n(ici._sum.montant);
      return {
        genre: "chiffre", valeur: dollars(v), libelle: `Encaissé · ${m.label}`, sous: pluriel(ici._count._all, "paiement"),
        ton: v > 0 ? "bon" : "neutre", lien: "/comptabilite/ventes/paiements", tendance: tendance(v, n(prec._sum.montant), avant.label),
      };
    },
  },
  {
    ...base,
    id: "argent.facture-mois",
    titre: "Facturé ce mois",
    description: "Le total des factures clients envoyées dans le mois (taxes incluses).",
    icone: "FileText",
    tailles: ["petit", "moyen"],
    options: [OPT_MOIS],
    charger: async (ctx, o) => {
      const m = moisOpt(ctx, o);
      const avant = m.avant;
      const statut = { in: ["ENVOYEE", "PAYEE", "EN_RETARD"] as ("ENVOYEE" | "PAYEE" | "EN_RETARD")[] };
      const [ici, prec] = await Promise.all([
        ctx.db.invoice.aggregate({ where: { statut, date: { gte: m.de, lte: m.fin } }, _sum: { total: true }, _count: { _all: true } }),
        ctx.db.invoice.aggregate({ where: { statut, date: { gte: avant.de, lte: avant.fin } }, _sum: { total: true } }),
      ]);
      const v = n(ici._sum.total);
      return {
        genre: "chiffre", valeur: dollars(v), libelle: `Facturé · ${m.label}`, sous: pluriel(ici._count._all, "facture"),
        lien: "/comptabilite/factures", tendance: tendance(v, n(prec._sum.total), avant.label),
      };
    },
  },
  {
    ...base,
    id: "argent.paiements-recus",
    titre: "Derniers paiements reçus",
    description: "Les derniers paiements de clients enregistrés.",
    icone: "BadgeDollarSign",
    tailles: ["moyen", "grand"],
    options: [OPT_LIGNES],
    charger: async (ctx, o, taille) => {
      const max = lignesMax(o, taille);
      const rows = await ctx.db.payment.findMany({
        where: { sens: "RECU" }, orderBy: { date: "desc" }, take: max,
        select: { numero: true, date: true, montant: true, invoice: { select: { numero: true, client: { select: { name: true } } } } },
      });
      if (!rows.length) return vide("Aucun paiement reçu.");
      return {
        genre: "liste", lien: "/comptabilite/ventes/paiements",
        lignes: rows.map((p) => ({ titre: p.invoice?.client.name ?? p.numero, sous: `${ymd(p.date)}${p.invoice ? ` · ${p.invoice.numero}` : ""}`, valeur: dollars(n(p.montant)), ton: "bon" as Ton })),
      };
    },
  },
  {
    ...base,
    id: "argent.factures-brouillon",
    titre: "Factures à envoyer",
    description: "Les factures clients encore en brouillon.",
    icone: "FilePen",
    tailles: ["petit", "moyen", "grand"],
    options: [OPT_LIGNES],
    charger: async (ctx, o, taille) => {
      const max = lignesMax(o, taille);
      const [nb, rows] = await Promise.all([
        ctx.db.invoice.count({ where: { statut: "BROUILLON" } }),
        taille === "petit" ? Promise.resolve([]) : ctx.db.invoice.findMany({
          where: { statut: "BROUILLON" }, orderBy: { date: "asc" }, take: max,
          select: { id: true, numero: true, date: true, total: true, client: { select: { name: true } } },
        }),
      ]);
      if (!nb) return vide("Aucune facture en brouillon.", "/comptabilite/factures");
      if (taille === "petit") return { genre: "chiffre", valeur: String(nb), libelle: "Factures en brouillon", ton: "attention", lien: "/comptabilite/factures?statut=BROUILLON" };
      return {
        genre: "liste", lien: "/comptabilite/factures?statut=BROUILLON", plus: Math.max(0, nb - rows.length) || undefined,
        lignes: rows.map((f) => ({ titre: `${f.numero} · ${f.client.name}`, sous: ymd(f.date), valeur: dollars(n(f.total)), lien: `/comptabilite/factures/${f.id}` })),
      };
    },
  },
  {
    ...base,
    id: "argent.a-payer",
    titre: "À payer aux fournisseurs",
    description: "Les factures fournisseurs ouvertes : total, en retard et à payer d'ici 7 jours.",
    icone: "Receipt",
    tailles: ["petit", "moyen"],
    charger: async (ctx, _o, taille) => {
      const bo = await lireAPayer(ctx);
      if (!bo.length) return vide("Rien à payer aux fournisseurs.", "/comptabilite/fournisseurs");
      const semaine = new Date(ctx.maintenant.getTime() + 7 * JOUR);
      const total = bo.reduce((s, b) => s + b.solde, 0);
      const retard = bo.filter((b) => b.echeance < ctx.maintenant);
      const bientot = bo.filter((b) => b.echeance >= ctx.maintenant && b.echeance <= semaine);
      const somme = (xs: typeof bo) => dollars(xs.reduce((s, b) => s + b.solde, 0));
      if (taille === "petit") {
        return { genre: "chiffre", valeur: dollars(total), libelle: "À payer", sous: `${somme(bientot)} d'ici 7 jours`, ton: retard.length ? "alerte" : "neutre", lien: "/comptabilite/fournisseurs?statut=ouvertes" };
      }
      return {
        genre: "liste", lien: "/comptabilite/fournisseurs?statut=ouvertes",
        lignes: [
          { titre: "Total à payer", sous: pluriel(bo.length, "facture"), valeur: dollars(total) },
          { titre: "En retard", sous: pluriel(retard.length, "facture"), valeur: somme(retard), ton: retard.length ? "alerte" : "bon", lien: "/comptabilite/fournisseurs?statut=en_retard" },
          { titre: "D'ici 7 jours", sous: pluriel(bientot.length, "facture"), valeur: somme(bientot), ton: bientot.length ? "attention" : "neutre" },
        ],
      };
    },
  },
  {
    ...base,
    id: "argent.echeances-fournisseurs",
    titre: "Échéances fournisseurs",
    description: "Les factures fournisseurs à payer bientôt (et celles déjà en retard).",
    icone: "CalendarClock",
    tailles: ["moyen", "grand"],
    options: [{ cle: "jours", libelle: "Exemple (jours)", type: "nombre", defaut: 7, min: 1, max: 60 }, OPT_LIGNES],
    charger: async (ctx, o, taille) => {
      const fin = new Date(ctx.maintenant.getTime() + nombre(o, "jours", 7, 1, 60) * JOUR);
      const bo = (await lireAPayer(ctx)).filter((b) => b.echeance <= fin).sort((a, b) => a.echeance.getTime() - b.echeance.getTime());
      if (!bo.length) return vide("Aucune échéance proche.", "/comptabilite/fournisseurs");
      const max = lignesMax(o, taille);
      return {
        genre: "liste", lien: "/comptabilite/fournisseurs?statut=ouvertes", plus: Math.max(0, bo.length - max) || undefined,
        lignes: bo.slice(0, max).map((b) => ({
          titre: b.fournisseur, sous: `${b.numero} · ${ymd(b.echeance)}`, valeur: dollars(b.solde),
          ton: (b.echeance < ctx.maintenant ? "alerte" : "attention") as Ton, lien: `/comptabilite/fournisseurs/${b.id}`,
        })),
      };
    },
  },
  {
    ...base,
    id: "argent.revenus-depenses",
    titre: "Revenus et dépenses",
    description: "Revenus, dépenses ou bénéfice mois par mois, selon le grand livre.",
    icone: "ChartColumn",
    tailles: ["moyen", "grand"],
    fraicheurS: 900,
    options: [
      { cle: "mesure", libelle: "Afficher", type: "choix", defaut: "net", choix: [{ valeur: "net", libelle: "Bénéfice" }, { valeur: "produits", libelle: "Revenus" }, { valeur: "charges", libelle: "Dépenses" }] },
      { cle: "mois", libelle: "Nombre de mois", type: "nombre", defaut: 6, min: 3, max: 12 },
    ],
    charger: async (ctx, o) => {
      const nb = nombre(o, "mois", 6, 3, 12);
      const mesure = choix(o, "mesure", "net");
      const mois = Array.from({ length: nb }, (_, i) => moisComptable(ctx.maintenant, i - nb + 1));
      const res = await Promise.all(mois.map((m) => etatResultats(ctx.db, { dateFrom: m.de, dateTo: m.fin }, ctx.organizationId)));
      const val = (r: (typeof res)[number]) => r2(n(mesure === "produits" ? r.totalProduits : mesure === "charges" ? r.totalCharges : r.resultatNet));
      const points = mois.map((m, i) => ({ etiquette: MOIS_COURT[m.de.getUTCMonth()], valeur: val(res[i]) }));
      const libelle = mesure === "produits" ? "Revenus" : mesure === "charges" ? "Dépenses" : "Bénéfice";
      return { genre: "serie", points, libelle: `${libelle} (${nb} mois)`, total: dollars(points.reduce((s, p) => s + p.valeur, 0)), lien: "/comptabilite/rapports/resultats" };
    },
  },
  {
    ...base,
    id: "argent.benefice-mois",
    titre: "Bénéfice du mois",
    description: "Revenus moins dépenses du mois au grand livre, comparé au mois d'avant.",
    icone: "TrendingUp",
    tailles: ["petit", "moyen"],
    fraicheurS: 900,
    options: [OPT_MOIS],
    charger: async (ctx, o) => {
      const m = moisOpt(ctx, o);
      const avant = m.avant;
      const [ici, prec] = await Promise.all([
        etatResultats(ctx.db, { dateFrom: m.de, dateTo: m.fin }, ctx.organizationId),
        etatResultats(ctx.db, { dateFrom: avant.de, dateTo: avant.fin }, ctx.organizationId),
      ]);
      const net = n(ici.resultatNet);
      return {
        genre: "chiffre", valeur: dollars(net), libelle: `Bénéfice · ${m.label}`,
        sous: `Revenus ${dollars(n(ici.totalProduits))} · dépenses ${dollars(n(ici.totalCharges))}`,
        ton: net < 0 ? "alerte" : "bon", lien: "/comptabilite/rapports/resultats", tendance: tendance(net, n(prec.resultatNet), avant.label),
      };
    },
  },
  {
    ...base,
    id: "argent.depenses-categories",
    titre: "Dépenses par catégorie",
    description: "Où va l'argent ce mois-ci : les comptes de dépenses les plus gros.",
    icone: "ChartPie",
    tailles: ["moyen", "grand"],
    fraicheurS: 900,
    options: [OPT_MOIS, { cle: "parts", libelle: "Nombre de catégories", type: "nombre", defaut: 5, min: 3, max: 10 }],
    charger: async (ctx, o) => {
      const m = moisOpt(ctx, o);
      const r = await etatResultats(ctx.db, { dateFrom: m.de, dateTo: m.fin }, ctx.organizationId);
      const tries = r.charges.map((c) => ({ etiquette: c.nom, valeur: r2(n(c.montant)) })).filter((c) => c.valeur > 0).sort((a, b) => b.valeur - a.valeur);
      if (!tries.length) return vide(`Aucune dépense en ${m.label}.`);
      const k = nombre(o, "parts", 5, 3, 10);
      const parts = tries.slice(0, k);
      const reste = tries.slice(k).reduce((s, c) => s + c.valeur, 0);
      if (reste > 0) parts.push({ etiquette: "Autres", valeur: r2(reste) });
      return { genre: "repartition", parts, libelle: `Dépenses · ${m.label} ($)`, lien: "/comptabilite/rapports/depenses-categorie" };
    },
  },
  {
    ...base,
    id: "argent.top-fournisseurs",
    titre: "Principaux fournisseurs du mois",
    description: "Les fournisseurs à qui on a le plus dépensé ce mois-ci (dépenses et factures fournisseurs).",
    icone: "Store",
    tailles: ["moyen", "grand"],
    options: [OPT_MOIS, OPT_LIGNES],
    charger: async (ctx, o, taille) => {
      const m = moisOpt(ctx, o);
      const date = { gte: m.de, lte: m.fin };
      const [dep, fac] = await Promise.all([
        ctx.db.expense.groupBy({ by: ["vendorId"], where: { date, vendorId: { not: null } }, _sum: { total: true } }),
        ctx.db.bill.groupBy({ by: ["vendorId"], where: { date, statut: { notIn: ["BROUILLON", "ANNULEE"] } }, _sum: { total: true } }),
      ]);
      const parFournisseur = new Map<string, number>();
      for (const x of [...dep, ...fac]) if (x.vendorId) parFournisseur.set(x.vendorId, (parFournisseur.get(x.vendorId) ?? 0) + n(x._sum.total));
      const top = [...parFournisseur.entries()].sort((a, b) => b[1] - a[1]).slice(0, lignesMax(o, taille));
      if (!top.length) return vide(`Aucun achat en ${m.label}.`);
      const noms = await ctx.db.vendor.findMany({ where: { id: { in: top.map(([id]) => id) } }, select: { id: true, nom: true } });
      const nom = new Map(noms.map((v) => [v.id, v.nom]));
      return {
        genre: "liste", lien: "/comptabilite/rapports/depenses-fournisseur",
        lignes: top.map(([id, v]) => ({ titre: nom.get(id) ?? "Fournisseur", valeur: dollars(v), lien: `/comptabilite/achats/fournisseurs` })),
      };
    },
  },
  {
    ...base,
    id: "argent.taxes-trimestre",
    titre: "TPS/TVQ du trimestre",
    description: "La TPS et la TVQ nettes à remettre pour le trimestre en cours (perçues moins CTI/RTI).",
    icone: "Landmark",
    tailles: ["petit", "moyen"],
    fraicheurS: 900,
    charger: async (ctx, _o, taille) => {
      const t = trimestreDe(ctx.maintenant);
      const { de, a, echeance } = bornesTrimestre(t.annee, t.numero);
      const s = await sommaireTaxes(ctx.db, { dateFrom: de, dateTo: a }, ctx.organizationId);
      const net = n(s.aRemettre);
      const libelle = `T${t.numero} ${t.annee} · à remettre le ${ymd(echeance)}`;
      if (taille === "petit") return { genre: "chiffre", valeur: dollars(net), libelle: net < 0 ? "Remboursement prévu" : "Taxes à remettre", sous: libelle, lien: "/comptabilite/taxes" };
      return {
        genre: "liste", lien: "/comptabilite/taxes",
        lignes: [
          { titre: "TPS nette", sous: `perçue ${dollars(n(s.tpsPercue))} − CTI ${dollars(n(s.cti))}`, valeur: dollars(n(s.tpsNette)) },
          { titre: "TVQ nette", sous: `perçue ${dollars(n(s.tvqPercue))} − RTI ${dollars(n(s.rti))}`, valeur: dollars(n(s.tvqNette)) },
          { titre: net < 0 ? "Remboursement" : "Total à remettre", sous: libelle, valeur: dollars(net), ton: "attention" },
        ],
      };
    },
  },
  {
    ...base,
    id: "argent.prochaine-remise-taxes",
    titre: "Prochaine déclaration de taxes",
    description: "La prochaine déclaration TPS/TVQ à produire, son montant et son échéance.",
    icone: "CalendarCheck",
    tailles: ["petit", "moyen"],
    fraicheurS: 900,
    charger: async (ctx) => {
      const t = await prochaineRemise(ctx.db, ctx.maintenant);
      const jours = Math.ceil((new Date(`${t.echeance}T23:59:59Z`).getTime() - ctx.maintenant.getTime()) / JOUR);
      const ton: Ton = t.etat === "a_produire" ? (jours < 14 ? "alerte" : "attention") : "neutre";
      return {
        genre: "chiffre", valeur: dollars(t.aRemettre), libelle: `Déclaration ${t.label}`,
        sous: t.etat === "a_produire" ? `À produire d'ici le ${t.echeance} (${pluriel(Math.max(0, jours), "jour")})` : `Trimestre en cours, échéance le ${t.echeance}`,
        ton, lien: "/comptabilite/taxes",
      };
    },
  },
  {
    ...base,
    id: "argent.recus-a-valider",
    titre: "Reçus à valider",
    description: "Les reçus lus par le scanner qui attendent d'être validés (ou relus s'ils sont en erreur).",
    icone: "ScanLine",
    roles: ROLES_FINANCE_RECUS,
    fonction: "ia_ocr_documents",
    tailles: ["petit", "moyen"],
    fraicheurS: 120,
    charger: async (ctx, _o, taille) => {
      const [lus, erreurs, terrain] = await Promise.all([
        ctx.db.recuScan.count({ where: { statut: "LU" } }),
        ctx.db.recuScan.count({ where: { statut: "ERREUR" } }),
        ctx.db.recuScan.count({ where: { statut: { in: ["LU", "ERREUR"] }, origine: "TERRAIN" } }),
      ]);
      if (!lus && !erreurs) return vide("Aucun reçu à valider.", "/scanner");
      if (taille === "petit") return { genre: "chiffre", valeur: String(lus + erreurs), libelle: "Reçus à valider", sous: terrain ? `dont ${terrain} du terrain` : undefined, ton: "attention", lien: "/scanner" };
      return {
        genre: "liste", lien: "/scanner",
        lignes: [
          { titre: "Lus, à valider", valeur: String(lus), ton: lus ? "attention" : "bon", lien: "/scanner" },
          { titre: "En erreur", valeur: String(erreurs), ton: erreurs ? "alerte" : "bon", lien: "/scanner" },
          { titre: "Venus du terrain", valeur: String(terrain) },
        ],
      };
    },
  },
  {
    ...base,
    id: "argent.recus-scannes-mois",
    titre: "Reçus scannés ce mois",
    description: "Combien de reçus ont été déposés au scanner ce mois-ci, et combien sont déjà traités.",
    icone: "Scan",
    roles: ROLES_FINANCE_RECUS,
    fonction: "ia_ocr_documents",
    tailles: ["petit"],
    charger: async (ctx) => {
      const de = debutMoisInstant(ctx.maintenant);
      const [deposes, traites] = await Promise.all([
        ctx.db.recuScan.count({ where: { creeLe: { gte: de } } }),
        ctx.db.recuScan.count({ where: { creeLe: { gte: de }, traiteLe: { not: null } } }),
      ]);
      return { genre: "progression", valeur: traites, cible: Math.max(deposes, 1), libelle: "Reçus traités ce mois", texte: `${traites} sur ${deposes}`, ton: traites >= deposes ? "bon" : "attention", lien: "/scanner" };
    },
  },
  {
    ...base,
    id: "argent.depenses-sans-recu",
    titre: "Dépenses sans reçu",
    description: "Les dépenses des deux derniers mois qui n'ont pas de reçu joint.",
    icone: "FileX",
    tailles: ["petit", "moyen", "grand"],
    options: [OPT_LIGNES],
    charger: async (ctx, o, taille) => {
      const where = { receiptDocumentId: null, date: { gte: moisComptable(ctx.maintenant, -2).de } };
      const max = lignesMax(o, taille);
      const [nb, rows] = await Promise.all([
        ctx.db.expense.count({ where }),
        taille === "petit" ? Promise.resolve([]) : ctx.db.expense.findMany({ where, orderBy: { date: "desc" }, take: max, select: { id: true, numero: true, date: true, total: true, vendor: { select: { nom: true } } } }),
      ]);
      if (!nb) return vide("Toutes les dépenses récentes ont un reçu.");
      if (taille === "petit") return { genre: "chiffre", valeur: String(nb), libelle: "Dépenses sans reçu", sous: "depuis 2 mois", ton: "attention", lien: "/comptabilite/depenses?statut=sans_recu" };
      return {
        genre: "liste", lien: "/comptabilite/depenses?statut=sans_recu", plus: Math.max(0, nb - rows.length) || undefined,
        lignes: rows.map((d) => ({ titre: d.vendor?.nom ?? d.numero, sous: `${d.numero} · ${ymd(d.date)}`, valeur: dollars(n(d.total)), lien: `/comptabilite/depenses/${d.id}` })),
      };
    },
  },
  {
    ...base,
    id: "argent.transactions-a-classer",
    titre: "Transactions bancaires à classer",
    description: "Les transactions de la banque qui attendent d'être classées (réservé au responsable de la banque).",
    icone: "ArrowLeftRight",
    roles: ROLES_COMPTA_ECRITURE,
    fonction: "banque",
    tailles: ["petit", "moyen", "grand"],
    options: [OPT_LIGNES],
    charger: async (ctx, o, taille) => {
      if (!ctx.peutBanque) return RESERVE;
      const where = { statut: { in: ["A_CLASSER", "PROPOSE"] } };
      const max = lignesMax(o, taille);
      const [nb, rows] = await Promise.all([
        ctx.db.bankTransaction.count({ where }),
        taille === "petit" ? Promise.resolve([]) : ctx.db.bankTransaction.findMany({ where, orderBy: { date: "desc" }, take: max, select: { date: true, description: true, contrepartie: true, montant: true } }),
      ]);
      if (!nb) return vide("Tout est classé.", "/comptabilite/banque");
      if (taille === "petit") return { genre: "chiffre", valeur: String(nb), libelle: "Transactions à classer", ton: "attention", lien: "/comptabilite/banque/classer" };
      return {
        genre: "liste", lien: "/comptabilite/banque/classer", plus: Math.max(0, nb - rows.length) || undefined,
        lignes: rows.map((t) => ({ titre: t.contrepartie || t.description, sous: ymd(t.date), valeur: dollars(n(t.montant)), ton: (n(t.montant) < 0 ? "neutre" : "bon") as Ton })),
      };
    },
  },
  {
    ...base,
    id: "argent.tresorerie",
    titre: "Solde de trésorerie",
    description: "Le solde des comptes bancaires selon la banque (réservé au responsable de la banque).",
    icone: "PiggyBank",
    roles: ROLES_COMPTA_ECRITURE,
    fonction: "banque",
    tailles: ["petit", "moyen"],
    charger: async (ctx, _o, taille) => {
      if (!ctx.peutBanque) return RESERVE;
      const comptes = await ctx.db.bankAccount.findMany({ orderBy: { nom: "asc" }, take: 12, select: { nom: true, soldeBanque: true, soldeLe: true, account: { select: { type: true } } } });
      const connus = comptes.filter((c) => c.soldeBanque !== null);
      if (!connus.length) return vide("Aucun solde bancaire connu.", "/comptabilite/banque");
      const actifs = connus.filter((c) => c.account.type !== "PASSIF");
      const total = actifs.reduce((s, c) => s + n(c.soldeBanque), 0);
      const le = connus.map((c) => c.soldeLe).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0];
      if (taille === "petit") return { genre: "chiffre", valeur: dollars(total), libelle: "En banque", sous: le ? `au ${aujourdhuiQuebec(le)}` : undefined, ton: total < 0 ? "alerte" : "neutre", lien: "/comptabilite/banque/tresorerie" };
      return {
        genre: "liste", lien: "/comptabilite/banque/tresorerie",
        lignes: connus.map((c) => ({ titre: c.nom, sous: `${c.account.type === "PASSIF" ? "carte · " : ""}${c.soldeLe ? `au ${aujourdhuiQuebec(c.soldeLe)}` : ""}`, valeur: dollars(n(c.soldeBanque)) })),
      };
    },
  },
  {
    ...base,
    id: "argent.cloture-mois",
    titre: "Fermeture du mois",
    description: "Les contrôles à régler avant de fermer le mois passé (brouillons, reçus, heures, banque).",
    icone: "LockKeyhole",
    roles: ROLES_COMPTA_ECRITURE,
    tailles: ["petit", "moyen", "grand"],
    fraicheurS: 900,
    charger: async (ctx, _o, taille) => {
      // Banque : lue seulement si ctx.peutBanque (sinon les lignes bancaires sont « réservé » et ne comptent pas).
      const c = await controlesClotureMois(ctx.db, moisAFermer(ctx.maintenant), { banque: ctx.peutBanque }, ctx.organizationId);
      if (c.dejaFerme) return { genre: "texte", texte: `${c.label} est fermé.`, sous: c.derniereCloture ? `Dernière clôture : ${c.derniereCloture}` : undefined, lien: "/comptabilite/cloture" };
      const lus = c.controles.filter((x) => x.statut !== "reserve");
      const ok = lus.filter((x) => x.statut === "ok").length;
      if (taille === "petit") return { genre: "progression", valeur: ok, cible: lus.length, libelle: `Fermer ${c.label}`, texte: c.pret ? "Prêt à fermer" : `${lus.length - ok} point(s) à régler`, ton: c.pret ? "bon" : "attention", lien: "/comptabilite/cloture" };
      const restes = c.controles.filter((x) => x.statut === "bloquant" || x.statut === "attention");
      if (!restes.length) return { genre: "texte", texte: `${c.label} : prêt à fermer.`, lien: "/comptabilite/cloture" };
      return {
        genre: "liste", lien: "/comptabilite/cloture",
        lignes: restes.map((x) => ({ titre: x.label, sous: x.action, valeur: String(x.nombre ?? ""), ton: (x.statut === "bloquant" ? "alerte" : "attention") as Ton, lien: x.href })),
      };
    },
  },
  {
    ...base,
    id: "argent.ecritures-brouillon",
    titre: "Écritures en brouillon",
    description: "Les écritures de journal pas encore comptabilisées.",
    icone: "BookOpen",
    roles: ROLES_COMPTA_ECRITURE,
    tailles: ["petit", "moyen"],
    options: [OPT_LIGNES],
    charger: async (ctx, o, taille) => {
      const max = lignesMax(o, taille);
      const [nb, rows] = await Promise.all([
        ctx.db.journalEntry.count({ where: { statut: "BROUILLON" } }),
        taille === "petit" ? Promise.resolve([]) : ctx.db.journalEntry.findMany({ where: { statut: "BROUILLON" }, orderBy: { date: "asc" }, take: max, select: { id: true, numero: true, date: true, description: true } }),
      ]);
      if (!nb) return vide("Aucune écriture en brouillon.", "/comptabilite/journal");
      if (taille === "petit") return { genre: "chiffre", valeur: String(nb), libelle: "Écritures en brouillon", ton: "attention", lien: "/comptabilite/journal?statut=BROUILLON" };
      return {
        genre: "liste", lien: "/comptabilite/journal?statut=BROUILLON", plus: Math.max(0, nb - rows.length) || undefined,
        lignes: rows.map((e) => ({ titre: e.description, sous: `${e.numero} · ${ymd(e.date)}`, lien: `/comptabilite/journal/${e.id}` })),
      };
    },
  },
  {
    ...base,
    id: "argent.heures-a-approuver",
    titre: "Heures à approuver",
    description: "Les heures pointées (terminées) qui n'ont pas encore été approuvées, pour la paie.",
    icone: "UserCheck",
    roles: uniques(["ADMIN", "OFFICE", "COMPTABLE"]),
    fonction: "pointage",
    tailles: ["petit", "moyen"],
    options: [{ cle: "jours", libelle: "Depuis (jours)", type: "nombre", defaut: 31, min: 7, max: 120 }],
    charger: async (ctx, o, taille) => {
      const depuis = debutJourQuebec(decalerJour(aujourdhuiQuebec(ctx.maintenant), -nombre(o, "jours", 31, 7, 120)));
      const r = await ctx.db.timeClockEntry.aggregate({
        where: { approved: false, clockOut: { not: null }, clockIn: { gte: depuis } }, _count: { _all: true }, _sum: { heuresTravaillees: true },
      });
      const nb = r._count._all;
      if (!nb) return vide("Toutes les heures sont approuvées.", "/pointage/gestion");
      const h = r2(n(r._sum.heuresTravaillees));
      if (taille === "petit") return { genre: "chiffre", valeur: String(nb), libelle: "Pointages à approuver", sous: `${h} h`, ton: "attention", lien: "/pointage/gestion" };
      return { genre: "liste", lien: "/pointage/gestion", lignes: [{ titre: "Pointages à approuver", valeur: String(nb), ton: "attention" }, { titre: "Heures en attente", valeur: `${h} h` }] };
    },
  },
  {
    ...base,
    id: "argent.main-oeuvre-semaine",
    titre: "Coût de main-d'œuvre",
    description: "Les heures pointées de la semaine multipliées par le coût horaire de chaque personne.",
    icone: "HardHat",
    roles: uniques(["ADMIN", "COMPTABLE"]),
    fonction: "pointage",
    tailles: ["petit", "moyen"],
    options: [{ cle: "semaine", libelle: "Semaine", type: "choix", defaut: "courante", choix: [{ valeur: "courante", libelle: "Cette semaine" }, { valeur: "precedente", libelle: "La semaine passée" }] }],
    charger: async (ctx, o) => {
      const lundi = decalerJour(lundiDe(aujourdhuiQuebec(ctx.maintenant)), choix(o, "semaine", "courante") === "precedente" ? -7 : 0);
      const rows = await ctx.db.timeClockEntry.findMany({
        where: { clockOut: { not: null }, clockIn: { gte: debutJourQuebec(lundi), lt: debutJourQuebec(decalerJour(lundi, 7)) } },
        select: { heuresTravaillees: true, resource: { select: { coutHoraire: true } } },
        take: 2000,
      });
      if (!rows.length) return vide("Aucune heure pointée cette semaine.", "/pointage/gestion");
      const heures = rows.reduce((s, e) => s + n(e.heuresTravaillees), 0);
      const cout = rows.reduce((s, e) => s + n(e.heuresTravaillees) * n(e.resource.coutHoraire), 0);
      const sansTaux = rows.filter((e) => e.resource.coutHoraire === null).length;
      return {
        genre: "chiffre", valeur: dollars(cout), libelle: `Main-d'œuvre · semaine du ${lundi}`,
        sous: `${r2(heures)} h${sansTaux ? ` · ${pluriel(sansTaux, "pointage")} sans coût horaire` : ""}`, ton: sansTaux ? "attention" : "neutre", lien: "/pointage/gestion",
      };
    },
  },
  {
    ...base,
    id: "argent.carnet-commandes",
    titre: "Carnet de commandes",
    description: "Ce qui reste à facturer sur les soumissions signées.",
    icone: "ClipboardList",
    tailles: ["petit", "moyen"],
    fraicheurS: 600,
    charger: async (ctx) => {
      const signees = await ctx.db.quote.findMany({ where: { status: "ACCEPTE", invoice: { is: null } }, select: { total: true, numero: true, projectId: true }, take: 300 });
      if (!signees.length) return vide("Aucune soumission signée à facturer.", "/devis");
      // Même calcul que la barre « Non facturé » de la comptabilité (L2B-18) : total − factures de versement non annulées.
      const projets = [...new Set(signees.map((q) => q.projectId).filter((x): x is string => !!x))];
      const factures = projets.length
        ? await ctx.db.invoice.findMany({ where: { projectId: { in: projets }, quoteId: null, statut: { not: "ANNULEE" } }, select: { projectId: true, total: true, notes: true, lignes: { select: { description: true } } } })
        : [];
      const restes = signees
        .map((q) => resteAFacturer(n(q.total), factures
          .filter((f) => f.projectId === q.projectId && estFactureDeSoumission([f.notes, ...f.lignes.map((l) => l.description)], q.numero))
          .map((f) => ({ total: n(f.total) }))))
        .filter((x) => x > 0.004);
      if (!restes.length) return vide("Tout est facturé.", "/devis");
      return { genre: "chiffre", valeur: dollars(restes.reduce((s, x) => s + x, 0)), libelle: "Reste à facturer", sous: `${pluriel(restes.length, "soumission")} signée${restes.length > 1 ? "s" : ""}`, lien: "/devis" };
    },
  },
  {
    ...base,
    id: "argent.marge-projets",
    titre: "Marge des projets terminés",
    description: "La marge moyenne (revenus moins coûts au grand livre) des projets terminés récemment.",
    icone: "Percent",
    tailles: ["petit", "moyen", "grand"],
    fraicheurS: 1800,
    options: [{ cle: "jours", libelle: "Terminés depuis (jours)", type: "nombre", defaut: 90, min: 30, max: 365 }, OPT_LIGNES],
    charger: async (ctx, o, taille) => {
      const depuis = new Date(ctx.maintenant.getTime() - nombre(o, "jours", 90, 30, 365) * JOUR);
      const projets = await ctx.db.project.findMany({ where: { status: "TERMINE", dateFin: { gte: depuis } }, select: { id: true, name: true }, orderBy: { dateFin: "desc" }, take: 40 });
      if (!projets.length) return vide("Aucun projet terminé dans la période.", "/comptabilite/rapports/rentabilite");
      const lignesGl = await ctx.db.journalLine.findMany({
        where: { projectId: { in: projets.map((p) => p.id) }, journalEntry: { statut: "COMPTABILISE" } },
        select: { projectId: true, debit: true, credit: true, account: { select: { type: true } } },
        take: 20000,
      });
      const par = new Map<string, { produits: number; charges: number }>();
      for (const l of lignesGl) {
        if (!l.projectId) continue;
        const c = par.get(l.projectId) ?? { produits: 0, charges: 0 };
        if (l.account.type === "PRODUITS") c.produits += n(l.credit) - n(l.debit);
        else if (l.account.type === "CHARGES") c.charges += n(l.debit) - n(l.credit);
        par.set(l.projectId, c);
      }
      const marges = projets
        .map((p) => ({ p, v: par.get(p.id) }))
        .filter((x): x is { p: (typeof projets)[number]; v: { produits: number; charges: number } } => !!x.v && x.v.produits > 0)
        .map(({ p, v }) => ({ nom: p.name, id: p.id, pct: Math.round(((v.produits - v.charges) / v.produits) * 100) }));
      if (!marges.length) return vide("Pas encore de revenus au grand livre pour ces projets.", "/comptabilite/rapports/rentabilite");
      const moyenne = Math.round(marges.reduce((s, m) => s + m.pct, 0) / marges.length);
      const ton = (pct: number): Ton => (pct < 10 ? "alerte" : pct < 20 ? "attention" : "bon");
      if (taille === "petit") return { genre: "chiffre", valeur: `${moyenne} %`, libelle: "Marge moyenne", sous: pluriel(marges.length, "projet"), ton: ton(moyenne), lien: "/comptabilite/rapports/rentabilite" };
      const max = lignesMax(o, taille);
      return {
        genre: "liste", lien: "/comptabilite/rapports/rentabilite", plus: Math.max(0, marges.length - max) || undefined,
        lignes: [{ titre: "Moyenne", valeur: `${moyenne} %`, ton: ton(moyenne) }, ...marges.slice(0, max).map((m) => ({ titre: m.nom, valeur: `${m.pct} %`, ton: ton(m.pct), lien: `/projets/${m.id}` }))],
      };
    },
  },
  {
    ...base,
    id: "argent.bons-commande-engages",
    titre: "Bons de commande engagés",
    description: "Le montant des bons de commande approuvés qui n'est pas encore facturé par les fournisseurs.",
    icone: "ShoppingCart",
    tailles: ["petit", "moyen", "grand"],
    options: [OPT_LIGNES],
    charger: async (ctx, o, taille) => {
      const bons = await ctx.db.purchaseOrder.findMany({
        where: { status: { in: [...STATUTS_ENGAGES] } },
        select: { numero: true, fournisseur: true, status: true, montant: true, projectId: true, project: { select: { name: true } }, bills: { select: { statut: true, sousTotal: true } } },
        orderBy: { createdAt: "desc" },
        take: 300,
      });
      const engages = bons
        .map((b) => ({ ...b, engage: engageRestant({ status: b.status, montant: n(b.montant), factures: b.bills.map((f) => ({ statut: f.statut, sousTotal: n(f.sousTotal) })) }) }))
        .filter((b) => b.engage > 0);
      if (!engages.length) return vide("Aucun bon de commande engagé.");
      const total = engages.reduce((s, b) => s + b.engage, 0);
      if (taille === "petit") return { genre: "chiffre", valeur: dollars(total), libelle: "Engagé (avant taxes)", sous: pluriel(engages.length, "bon"), lien: "/projets" };
      const max = lignesMax(o, taille);
      return {
        genre: "liste", lien: "/projets", plus: Math.max(0, engages.length - max) || undefined,
        lignes: engages.sort((a, b) => b.engage - a.engage).slice(0, max).map((b) => ({ titre: `${b.numero} · ${b.fournisseur}`, sous: b.project.name, valeur: dollars(b.engage), lien: `/projets/${b.projectId}` })),
      };
    },
  },
  {
    ...base,
    id: "argent.depenses-marketing",
    titre: "Dépenses marketing du mois",
    description: "Les dépenses de marketing saisies dans Rendement pour le mois, par source.",
    icone: "Megaphone",
    roles: uniques(["ADMIN", "OFFICE"]),
    fonction: "site_web",
    tailles: ["petit", "moyen"],
    options: [OPT_MOIS],
    charger: async (ctx, o, taille) => {
      const m = moisOpt(ctx, o);
      const rows = await ctx.db.depenseMarketing.findMany({ where: { supprimeLe: null, date: { gte: m.de, lte: m.fin } }, select: { source: true, montant: true }, take: 500 });
      if (!rows.length) return vide(`Aucune dépense marketing en ${m.label}.`, "/rendement");
      const total = rows.reduce((s, d) => s + n(d.montant), 0);
      if (taille === "petit") return { genre: "chiffre", valeur: dollars(total), libelle: `Marketing · ${m.label}`, lien: "/rendement" };
      const par = new Map<string, number>();
      for (const d of rows) par.set(d.source, (par.get(d.source) ?? 0) + n(d.montant));
      return { genre: "repartition", libelle: `Marketing · ${m.label} ($)`, lien: "/rendement", parts: [...par.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([etiquette, v]) => ({ etiquette, valeur: r2(v) })) };
    },
  },
  {
    ...base,
    id: "argent.cout-ia",
    titre: "Coût de l'IA ce mois",
    description: "Ce que l'IA du CRM a coûté depuis le début du mois (en dollars américains).",
    icone: "Bot",
    roles: ROLES_DIRECTION,
    fonction: undefined,
    tailles: ["petit"],
    charger: async (ctx) => {
      const mois = ctx.maintenant.toISOString().slice(0, 7); // mois UTC, comme le cumul de lib/llm.ts
      const s = await ctx.db.appSetting.findFirst({ where: { key: `ia:cout:${mois}` }, select: { value: true } });
      const usd = Number(s?.value ?? 0);
      return { genre: "chiffre", valeur: `${(Number.isFinite(usd) ? usd : 0).toFixed(2).replace(".", ",")} $ US`, libelle: "Coût de l'IA ce mois", lien: "/reglages" };
    },
  },
  {
    ...base,
    id: "argent.objectif-revenu",
    titre: "Objectif de revenu du mois",
    description: "La progression vers votre objectif du mois, en facturé ou en encaissé.",
    icone: "Target",
    tailles: ["petit", "moyen"],
    options: [
      { cle: "cible", libelle: "Objectif ($)", type: "nombre", defaut: 50000, min: 1000, max: 10000000 },
      { cle: "mesure", libelle: "Compter", type: "choix", defaut: "facture", choix: [{ valeur: "facture", libelle: "Le facturé" }, { valeur: "encaisse", libelle: "L'encaissé" }] },
    ],
    charger: async (ctx, o) => {
      const m = moisComptable(ctx.maintenant);
      const cible = nombre(o, "cible", 50000, 1000, 10000000);
      const encaisse = choix(o, "mesure", "facture") === "encaisse";
      const v = encaisse
        ? n((await ctx.db.payment.aggregate({ where: { sens: "RECU", date: { gte: m.de, lte: m.fin } }, _sum: { montant: true } }))._sum.montant)
        : n((await ctx.db.invoice.aggregate({ where: { statut: { in: ["ENVOYEE", "PAYEE", "EN_RETARD"] }, date: { gte: m.de, lte: m.fin } }, _sum: { total: true } }))._sum.total);
      const pct = Math.round((v / cible) * 100);
      return {
        genre: "progression", valeur: r2(v), cible, libelle: `${encaisse ? "Encaissé" : "Facturé"} · ${m.label}`,
        texte: `${dollars(v)} sur ${dollars(cible)} (${pct} %)`, ton: pct >= 100 ? "bon" : "neutre", lien: encaisse ? "/comptabilite/ventes/paiements" : "/comptabilite/factures",
      };
    },
  },
  {
    ...base,
    id: "argent.raccourcis",
    titre: "Raccourcis comptables",
    description: "Boutons pour saisir une dépense, scanner un reçu ou faire une facture.",
    icone: "Zap",
    tailles: ["petit", "moyen"],
    fraicheurS: 86400,
    charger: async () => ({
      genre: "actions",
      boutons: [
        { libelle: "Nouvelle dépense", lien: "/comptabilite/depenses/nouvelle", icone: "Plus" },
        { libelle: "Scanner un reçu", lien: "/scanner", icone: "ScanLine" },
        { libelle: "Nouvelle facture", lien: "/comptabilite/factures/nouvelle", icone: "FilePlus" },
        { libelle: "Facture fournisseur", lien: "/comptabilite/fournisseurs/nouvelle", icone: "Receipt" },
      ],
    }),
  },
];
