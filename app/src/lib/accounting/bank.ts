import { Prisma } from "@prisma/client";
import { clientComptable } from "./posting";

type Db = Prisma.TransactionClient;
const D = (v: Prisma.Decimal | number | string = 0) => new Prisma.Decimal(v);

/** Parse une date FR/ISO : YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY. Rendue à minuit UTC (date sans heure, comme l'import automatique). */
function parseDate(s: string): Date | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (m) {
    const an = Number(m[3].length === 2 ? "20" + m[3] : m[3]);
    return new Date(Date.UTC(an, Number(m[2]) - 1, Number(m[1]))); // jour/mois/année (QC)
  }
  return null;
}

/**
 * Parse un montant : "1 234,56", "-50.00", "$ 1,234.56", "1.234,56", "(85.40)" (négatif). Renvoie un nombre ou null.
 * Point ET virgule présents : le DERNIER des deux est le séparateur décimal.
 */
export function parseMontant(s: string): number | null {
  let t = s.replace(/[$\s ]/g, "").trim();
  if (!t) return null;
  let signe = 1;
  const par = /^\((.*)\)$/.exec(t);
  if (par) { signe = -1; t = par[1]; }
  const p = t.lastIndexOf("."), v = t.lastIndexOf(",");
  if (p >= 0 && v >= 0) t = v > p ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (v >= 0) t = /,\d{1,2}$/.test(t) ? t.replace(",", ".") : t.replace(/,/g, ""); // « 12,5 » décimal, « 1,234 » milliers
  if (!/^[+-]?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t) * signe;
  return Number.isFinite(n) ? n : null;
}

export interface ParsedTx {
  date: Date;
  description: string;
  montant: number;
}

/** Découpe une ligne CSV en respectant les guillemets (« "1,234.56" » reste une seule cellule, « "" » = guillemet). */
export function decouperLigneCsv(ligne: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let entre = false;
  for (let i = 0; i < ligne.length; i++) {
    const c = ligne[i];
    if (entre) {
      if (c === '"') {
        if (ligne[i + 1] === '"') { cur += '"'; i++; } else entre = false;
      } else cur += c;
    } else if (c === '"') entre = true;
    else if (c === delim) { out.push(cur.trim()); cur = ""; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

/** Délimiteur d'une ligne, hors guillemets : « ; » (la virgule est alors décimale), sinon tabulation, sinon virgule. */
function delimiteur(ligne: string): string {
  const hors = ligne.replace(/"(?:[^"]|"")*"/g, "");
  return hors.includes(";") ? ";" : hors.includes("\t") ? "\t" : ",";
}

/** Colonnes d'un relevé (index à partir de 0). Montant signé OU retrait + dépôt ; le solde n'est jamais lu. */
export interface MappageCsv {
  date: number;
  description: number[];
  montant?: number;
  retrait?: number;
  depot?: number;
}

const sansAccent = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Mappage déduit d'une ligne d'en-tête, ou null si ce n'est pas un en-tête reconnu (il faut une date et un montant). */
export function mappageDepuisEntete(cells: string[]): MappageCsv | null {
  const n = cells.map(sansAccent);
  const trouve = (re: RegExp) => n.findIndex((c) => re.test(c));
  const date = trouve(/\bdate\b/);
  if (date < 0) return null;
  const solde = trouve(/^(solde|balance)\b/);
  const retrait = trouve(/^(retraits?|debits?|withdrawals?|sorties?)\b/);
  const depot = trouve(/^(depots?|credits?|deposits?|entrees?)\b/);
  const montant = trouve(/^(montant|amount|somme)\b/);
  if (montant < 0 && (retrait < 0 || depot < 0)) return null;
  const prises = new Set([date, solde, retrait, depot, montant].filter((i) => i >= 0));
  let description = n.map((c, i) => (/(description|libelle|detail|transaction|beneficiaire|payee|memo|marchand|commercant)/.test(c) && !prises.has(i) ? i : -1)).filter((i) => i >= 0);
  if (description.length === 0) description = n.map((_, i) => i).filter((i) => !prises.has(i));
  return montant >= 0 ? { date, description, montant } : { date, description, retrait, depot };
}

/** Une ligne de données selon un mappage → transaction, ou null (ligne illisible). */
function lireLigne(cells: string[], m: MappageCsv): ParsedTx | null {
  const date = parseDate(cells[m.date] ?? "");
  if (!date) return null;
  let montant: number | null;
  if (m.montant !== undefined) montant = parseMontant(cells[m.montant] ?? "");
  else {
    const r = parseMontant(cells[m.retrait ?? -1] ?? "") ?? 0;
    const d = parseMontant(cells[m.depot ?? -1] ?? "") ?? 0;
    montant = r === 0 && d === 0 ? null : Math.round((d - Math.abs(r)) * 100) / 100; // retrait = sortie, quel que soit son signe dans le fichier
  }
  if (montant === null || montant === 0) return null;
  const description = m.description.map((i) => cells[i] ?? "").filter(Boolean).join(" ") || "—";
  return { date, description, montant };
}

export interface ReleveCsv {
  transactions: ParsedTx[];
  /** Mappage utilisé (donné, lu dans l'en-tête, ou date | description | montant pour un fichier à 3 colonnes sans en-tête). */
  mappage: MappageCsv | null;
  /** Noms des colonnes si le fichier a un en-tête. */
  entetes: string[] | null;
  /** Lignes non vides qui n'ont pas pu être lues (hors en-tête). */
  lignesIgnorees: number;
  erreur?: string;
}

/**
 * Lit un relevé bancaire CSV (L2B-24) : vrai découpage CSV (guillemets), en-tête reconnu (date, description, montant
 * OU retrait / dépôt ; le solde est ignoré), ou mappage donné. Sans en-tête : seulement le format à 3 colonnes
 * date, description, montant (au-delà, la colonne du montant est ambiguë — solde possible — et le fichier est refusé).
 */
export function lireReleveCsv(text: string, mappageDonne?: MappageCsv): ReleveCsv {
  const lignes = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let mappage: MappageCsv | null = mappageDonne ?? null;
  let entetes: string[] | null = null;
  const transactions: ParsedTx[] = [];
  let lignesIgnorees = 0;
  for (const [i, ligne] of lignes.entries()) {
    const cells = decouperLigneCsv(ligne, delimiteur(ligne));
    if (i === 0) {
      const m = mappageDepuisEntete(cells);
      if (m && !parseDate(cells[m.date] ?? "")) {
        entetes = cells;
        mappage ??= m;
        continue;
      }
    }
    if (!mappage) {
      if (cells.length === 3) mappage = { date: 0, description: [1], montant: 2 };
      else if (cells.length > 3 && parseDate(cells[0])) {
        return {
          transactions: [], mappage: null, entetes, lignesIgnorees: 0,
          erreur: `Relevé sans en-tête à ${cells.length} colonnes : impossible de savoir laquelle est le montant (le solde ne doit pas être lu). Ajoutez la ligne d'en-tête (date, description, montant — ou retrait et dépôt) ou précisez les colonnes.`,
        };
      } else { lignesIgnorees++; continue; }
    }
    const t = lireLigne(cells, mappage);
    if (t) transactions.push(t);
    else lignesIgnorees++;
  }
  return { transactions, mappage, entetes, lignesIgnorees };
}

/** Parse un relevé bancaire CSV (voir lireReleveCsv) : les transactions seulement. */
export function parseBankCsv(text: string): ParsedTx[] {
  return lireReleveCsv(text).transactions;
}

/**
 * Import manuel sans doublon (L2B-24) : par (jour, montant), on n'ajoute que ce qui dépasse ce que le compte contient déjà
 * (même règle que l'import automatique, cleJourMontant). Réimporter le même relevé = 0 ajout ; deux achats identiques le
 * même jour restent deux.
 */
export function aAjouterSelonJourMontant<T extends { date: Date; montant: number }>(
  fichier: T[],
  enBase: { date: Date; montant: number }[],
): { nouvelles: T[]; ignorees: number } {
  const places = new Map<string, number>();
  for (const t of enBase) {
    const k = cleJourMontant(t.date, t.montant);
    places.set(k, (places.get(k) ?? 0) + 1);
  }
  const nouvelles = fichier.filter((t) => {
    const k = cleJourMontant(t.date, t.montant);
    const deja = places.get(k) ?? 0;
    if (deja > 0) { places.set(k, deja - 1); return false; }
    return true;
  });
  return { nouvelles, ignorees: fichier.length - nouvelles.length };
}

/** Synthèse de rapprochement : solde GL vs relevé, écart, non rapprochées. */
export async function reconciliationSummary(dbRecu: Db, bankAccountId: string, organizationId?: string) {
  const { db } = await clientComptable(dbRecu, organizationId);
  const ba = await db.bankAccount.findUniqueOrThrow({ where: { id: bankAccountId }, include: { account: true } });
  const agg = await db.journalLine.aggregate({
    _sum: { debit: true, credit: true },
    where: { accountId: ba.accountId, journalEntry: { statut: "COMPTABILISE" } },
  });
  const soldeGL = D(agg._sum.debit ?? 0).minus(D(agg._sum.credit ?? 0));

  const txs = await db.bankTransaction.findMany({ where: { bankAccountId }, orderBy: { date: "desc" } });
  let totalReleve = D(0), totalRapproche = D(0);
  for (const t of txs) {
    totalReleve = totalReleve.plus(D(t.montant));
    if (t.rapproche) totalRapproche = totalRapproche.plus(D(t.montant));
  }
  return {
    compteNom: ba.account.nom,
    soldeGL,
    totalReleve,
    totalRapproche,
    ecart: soldeGL.minus(totalRapproche),
    transactions: txs,
    nbNonRapproche: txs.filter((t) => !t.rapproche).length,
  };
}

export interface TxImport {
  refBanque: string;
  date: Date;
  description: string;
  montant: number;
}

const cleJourMontant = (d: Date, m: number) => `${d.toISOString().slice(0, 10)}|${Math.round(m * 100)}`;

/**
 * Parmi les transactions du portail dont la référence est inconnue, garde celles qui manquent vraiment :
 * pour chaque (jour, montant), on ajoute (nombre dans le portail − nombre en base), jamais moins de 0.
 */
export function nouvellesSelonJourMontant(
  portail: { date: Date; montant: number }[],
  inconnues: TxImport[],
  enBase: { date: Date; montant: number }[],
): TxImport[] {
  const compte = (l: { date: Date; montant: number }[]) => {
    const m = new Map<string, number>();
    for (const t of l) m.set(cleJourMontant(t.date, t.montant), (m.get(cleJourMontant(t.date, t.montant)) ?? 0) + 1);
    return m;
  };
  const p = compte(portail), b = compte(enBase);
  const places = new Map<string, number>();
  for (const [k, n] of p) places.set(k, Math.max(0, n - (b.get(k) ?? 0)));
  return inconnues.filter((t) => {
    const k = cleJourMontant(t.date, t.montant);
    const reste = places.get(k) ?? 0;
    if (reste <= 0) return false;
    places.set(k, reste - 1);
    return true;
  });
}

/**
 * Plan 20 : importe des transactions venues du portail de la banque (poste local), avec dédoublonnage par
 * (bankAccountId, refBanque). N'ajoute JAMAIS une écriture comptable (le rapprochement reste à faire).
 * Renvoie le nombre d'ajouts et le nombre d'ignorées (déjà présentes).
 */
export async function importerTransactionsBanque(
  db: Db,
  organizationId: string,
  bankAccountId: string,
  source: string,
  transactions: TxImport[],
): Promise<{ ajoutees: number; ignorees: number }> {
  if (transactions.length === 0) return { ajoutees: 0, ignorees: 0 };
  const refs = transactions.map((t) => t.refBanque).filter(Boolean);
  const existantes = new Set(
    (await db.bankTransaction.findMany({ where: { bankAccountId, refBanque: { in: refs } }, select: { refBanque: true } }))
      .map((t) => t.refBanque),
  );
  const inconnues = transactions.filter((t) => t.refBanque && !existantes.has(t.refBanque));
  // Le portail peut changer le LIBELLÉ d'une transaction déjà importée (« Shopify » → « SHOPIFY* 615… OTTAWA ON ») :
  // sa référence change alors. Une transaction de même jour et même montant déjà en base compte comme présente
  // (à compte égal : 2 en base + 3 dans le portail = 1 seule ajoutée).
  let nouvelles = inconnues;
  if (inconnues.length) {
    const jours = inconnues.map((t) => t.date);
    const min = new Date(Math.min(...jours.map((d) => d.getTime())) - 86_400_000);
    const max = new Date(Math.max(...jours.map((d) => d.getTime())) + 86_400_000);
    const enBase = await db.bankTransaction.findMany({ where: { bankAccountId, date: { gte: min, lte: max } }, select: { date: true, montant: true } });
    nouvelles = nouvellesSelonJourMontant(transactions, inconnues, enBase.map((t) => ({ date: t.date, montant: Number(t.montant) })));
  }
  if (nouvelles.length) {
    await db.bankTransaction.createMany({
      data: nouvelles.map((t) => ({
        organizationId, bankAccountId, source,
        refBanque: t.refBanque, date: t.date, description: t.description, montant: new Prisma.Decimal(t.montant),
      })),
      skipDuplicates: true, // course entre deux imports : l'index unique protège quand même
    });
    const derniere = nouvelles.reduce((m, t) => (t.date > m ? t.date : m), nouvelles[0].date);
    await db.bankAccount.update({ where: { id: bankAccountId }, data: { dernierImport: derniere } });
  }
  return { ajoutees: nouvelles.length, ignorees: transactions.length - nouvelles.length };
}
