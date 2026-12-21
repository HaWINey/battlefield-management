import { Prisma } from "@prisma/client";
import { clientComptable } from "./posting";
import { exigerAccesBanque } from "@/lib/finances-privees/verrou";
import { debutJourQuebec, finJourQuebec, partiesQuebec } from "@/lib/fuseau-quebec";

/**
 * Assistant « Fermer le mois » (lot 6, L6-10, partie contrôle seulement) : liste EN LECTURE de ce qui empêche de fermer
 * un mois. Ne comptabilise rien, ne ferme rien : la fermeture reste le bouton existant (`comptabilite.closePeriod`).
 *
 * Bornes : les pièces comptables sont datées à midi ou minuit UTC de leur jour de Québec → mois en jours UTC (comme
 * les trimestres TPS/TVQ). Les heures pointées sont de vrais instants → bornes en heure de Québec.
 * Banque privée (plan 20) : les contrôles bancaires ne sont lus qu'avec `banque: true` (l'appelant passe
 * `accesBanqueCourant()`), sinon la ligne dit « réservé ».
 */

type Db = Prisma.TransactionClient;
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

export type StatutControle = "ok" | "bloquant" | "attention" | "reserve";

export interface ControleCloture {
  cle: string;
  label: string;
  /** null = non lu (réservé). */
  nombre: number | null;
  statut: StatutControle;
  /** Écran qui règle le point. */
  href: string;
  action: string;
  aide?: string;
}

export interface BornesMois {
  mois: string;
  label: string;
  de: Date;
  fin: Date;
  premierJour: string;
  dernierJour: string;
}

/** « 2026-11 » → bornes du mois (lève une erreur si le format est invalide). */
export function bornesMois(mois: string): BornesMois {
  const m = /^(\d{4})-(\d{2})$/.exec(String(mois ?? "").trim());
  const num = m ? Number(m[2]) : 0;
  if (!m || num < 1 || num > 12) throw new Error("Mois invalide (format AAAA-MM, ex. 2026-11).");
  const annee = Number(m[1]);
  const de = new Date(Date.UTC(annee, num - 1, 1));
  const fin = new Date(Date.UTC(annee, num, 1) - 1);
  return { mois: `${annee}-${m[2]}`, label: `${MOIS[num - 1]} ${annee}`, de, fin, premierJour: de.toISOString().slice(0, 10), dernierJour: fin.toISOString().slice(0, 10) };
}

/** Mois proposé : le mois précédent, en heure de Québec (le 1er décembre à 20 h → novembre). */
export function moisAFermer(maintenant: Date = new Date()): string {
  const q = partiesQuebec(maintenant);
  const d = new Date(Date.UTC(q.annee, q.mois - 2, 1));
  return d.toISOString().slice(0, 7);
}

/** Écritures dont Σ débit ≠ Σ crédit (au cent). Pure. */
export function ecrituresDesequilibrees(rows: { journalEntryId: string; _sum: { debit: Prisma.Decimal.Value | null; credit: Prisma.Decimal.Value | null } }[]): string[] {
  return rows
    .filter((r) => !new Prisma.Decimal(r._sum.debit ?? 0).toDecimalPlaces(2).equals(new Prisma.Decimal(r._sum.credit ?? 0).toDecimalPlaces(2)))
    .map((r) => r.journalEntryId);
}

export interface ComptesCloture {
  facturesBrouillon: number;
  facturesFournisseurBrouillon: number;
  ecrituresBrouillon: number;
  /** null = banque non lue (réservé). */
  banqueAClasser: number | null;
  banqueNonRapprochees: number | null;
  recusAValider: number;
  heuresNonApprouvees: number;
  ecrituresDesequilibrees: number;
  ecrituresPeriodeFermee: number;
}

/** Lignes de contrôle, dans l'ordre où on les règle. Pure. */
export function construireControles(c: ComptesCloture, b: BornesMois): ControleCloture[] {
  const perso = `periode=perso&du=${b.premierJour}&au=${b.dernierJour}`;
  const jusquA = `periode=perso&au=${b.dernierJour}`;
  const ligne = (cle: string, label: string, nombre: number | null, grave: "bloquant" | "attention", href: string, action: string, aide?: string): ControleCloture => ({
    cle, label, nombre, href, action, aide,
    statut: nombre === null ? "reserve" : nombre > 0 ? grave : "ok",
  });
  return [
    ligne("factures_brouillon", "Factures clients à envoyer (brouillons)", c.facturesBrouillon, "bloquant", `/comptabilite/factures?statut=BROUILLON&${jusquA}`, "Envoyer ou comptabiliser", "Datées au plus tard le dernier jour du mois : pas encore au grand livre."),
    ligne("factures_fournisseur_brouillon", "Factures fournisseurs en brouillon", c.facturesFournisseurBrouillon, "bloquant", `/comptabilite/fournisseurs?statut=BROUILLON&${jusquA}`, "Comptabiliser"),
    ligne("ecritures_brouillon", "Écritures de journal en brouillon", c.ecrituresBrouillon, "bloquant", `/comptabilite/journal?statut=BROUILLON&${jusquA}`, "Comptabiliser ou supprimer"),
    ligne("recus_a_valider", "Reçus scannés à valider", c.recusAValider, "attention", "/scanner", "Valider les reçus", "Reçus lus par le scanner, pas encore enregistrés en dépense ou facture fournisseur."),
    ligne("heures_non_approuvees", "Heures pointées non approuvées du mois", c.heuresNonApprouvees, "attention", "/pointage/gestion", "Approuver les heures"),
    ligne("banque_a_classer", "Transactions bancaires non classées", c.banqueAClasser, "bloquant", "/comptabilite/banque/classer", "Classer", c.banqueAClasser === null ? "Réservé au responsable de la banque." : undefined),
    ligne("banque_non_rapprochees", "Transactions bancaires du mois non rapprochées", c.banqueNonRapprochees, "attention", "/comptabilite/banque", "Rapprocher", c.banqueNonRapprochees === null ? "Réservé au responsable de la banque." : undefined),
    ligne("ecritures_desequilibrees", "Écritures déséquilibrées (débit ≠ crédit)", c.ecrituresDesequilibrees, "bloquant", `/comptabilite/journal?${perso}`, "Contrepasser et refaire"),
    ligne("ecritures_periode_fermee", "Écritures ajoutées après la dernière clôture et datées dans la période fermée", c.ecrituresPeriodeFermee, "bloquant", `/comptabilite/journal?${jusquA}`, "Vérifier"),
  ];
}

export interface ControlesCloture {
  mois: string;
  label: string;
  du: string;
  au: string;
  /** Dernière clôture (AAAA-MM-JJ) et si elle couvre déjà ce mois. */
  derniereCloture: string | null;
  dejaFerme: boolean;
  controles: ControleCloture[];
  /** Aucun point bloquant (les lignes « réservé » ne comptent pas). */
  pret: boolean;
}

/** Contrôles de fermeture d'un mois « AAAA-MM » (lecture seule). */
export async function controlesClotureMois(dbRecu: Db, mois: string, opts: { banque: boolean }, organizationId?: string): Promise<ControlesCloture> {
  const b = bornesMois(mois);
  const { db } = await clientComptable(dbRecu, organizationId);
  const jusquA = { lte: b.fin };
  const duMois = { gte: b.de, lte: b.fin };

  const [facturesBrouillon, facturesFournisseurBrouillon, ecrituresBrouillon, recusAValider, heuresNonApprouvees, sommes, cloture] = await Promise.all([
    db.invoice.count({ where: { statut: "BROUILLON", date: jusquA } }),
    db.bill.count({ where: { statut: "BROUILLON", date: jusquA } }),
    db.journalEntry.count({ where: { statut: "BROUILLON", date: jusquA } }),
    db.recuScan.count({ where: { statut: "LU" } }),
    db.timeClockEntry.count({
      where: { approved: false, clockOut: { not: null }, clockIn: { gte: debutJourQuebec(b.premierJour), lt: finJourQuebec(b.dernierJour) } },
    }),
    db.journalLine.groupBy({ by: ["journalEntryId"], where: { journalEntry: { statut: "COMPTABILISE", date: duMois } }, _sum: { debit: true, credit: true } }),
    db.periodClosing.findFirst({ orderBy: { dateCloture: "desc" }, select: { dateCloture: true, createdAt: true } }),
  ]);

  let banqueAClasser: number | null = null;
  let banqueNonRapprochees: number | null = null;
  if (opts.banque) {
    await exigerAccesBanque(); // plan 20 : même si l'appelant a déjà vérifié
    [banqueAClasser, banqueNonRapprochees] = await Promise.all([
      db.bankTransaction.count({ where: { statut: { in: ["A_CLASSER", "PROPOSE"] }, date: jusquA } }),
      db.bankTransaction.count({ where: { rapproche: false, statut: { not: "IGNORE" }, date: duMois } }),
    ]);
  }

  const ecrituresPeriodeFermee = cloture
    ? await db.journalEntry.count({ where: { date: { lte: cloture.dateCloture }, createdAt: { gt: cloture.createdAt } } })
    : 0;

  const controles = construireControles({
    facturesBrouillon, facturesFournisseurBrouillon, ecrituresBrouillon, banqueAClasser, banqueNonRapprochees, recusAValider, heuresNonApprouvees,
    ecrituresDesequilibrees: ecrituresDesequilibrees(sommes).length,
    ecrituresPeriodeFermee,
  }, b);

  return {
    mois: b.mois,
    label: b.label,
    du: b.premierJour,
    au: b.dernierJour,
    derniereCloture: cloture ? cloture.dateCloture.toISOString().slice(0, 10) : null,
    dejaFerme: !!cloture && cloture.dateCloture >= b.fin,
    controles,
    pret: !controles.some((c) => c.statut === "bloquant"),
  };
}
