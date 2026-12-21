import { Prisma } from "@prisma/client";
import { clientComptable } from "./posting";
import { bornesPeriode, PERIODES, type Periode } from "./listes";
import { aujourdhuiQuebec } from "@/lib/fuseau-quebec";

/**
 * Rapports détaillés façon QuickBooks (lot 5) : période, comparaison (période précédente / année précédente),
 * colonnes (total, par mois, par trimestre), % des produits, clic sur un montant (lien vers le grand livre).
 * Tous les rapports rendent le même `TableauRapport`, partagé par la page, l'export Excel/PDF et le connecteur Claude.
 * Lecture seule ; écritures COMPTABILISE seulement. Le client reçu est celui de l'organisation (prismaPourOrg / prismaOrg).
 */

type Db = Prisma.TransactionClient;
const n = (v: Prisma.Decimal | number | null | undefined) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;
// Jours comptables : les pièces sont datées à midi (ou minuit) UTC de leur jour → tout se calcule en UTC ici ;
// seul « maintenant » est lu en heure de Québec (lib/fuseau-quebec.ts).
export const ymd = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const dateFr = (d: Date) => `${d.getUTCDate()} ${MOIS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

// ── Options ──────────────────────────────────────────────────────────────────

export type Comparer = "aucune" | "precedente" | "annee";
export type Colonnes = "total" | "mois" | "trimestre";

export const PERIODES_RAPPORT = PERIODES.filter((p) => p.value !== "tout");
export const COMPARAISONS: { value: Comparer; label: string }[] = [
  { value: "aucune", label: "Aucune comparaison" },
  { value: "precedente", label: "Période précédente" },
  { value: "annee", label: "Année précédente" },
];
export const COLONNES: { value: Colonnes; label: string }[] = [
  { value: "total", label: "Total seulement" },
  { value: "mois", label: "Par mois" },
  { value: "trimestre", label: "Par trimestre" },
];

export interface OptionsRapport {
  periode: Periode;
  du: string;
  au: string;
  de: Date;
  a: Date;
  comparer: Comparer;
  colonnes: Colonnes;
  pct: boolean;
  compte: string;
}

type Brut = Record<string, string | string[] | undefined>;
const un = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const dateOk = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "");
const finJour = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));

/** Lit les options d'un rapport. Accepte aussi les anciens paramètres `from` / `to` (liens existants). */
export function lireOptions(sp: Brut, defaut: { periode?: Periode; colonnes?: Colonnes } = {}, maintenant = new Date()): OptionsRapport {
  let du = dateOk(un(sp.du)) || dateOk(un(sp.from).slice(0, 10));
  let au = dateOk(un(sp.au)) || dateOk(un(sp.to).slice(0, 10));
  const brute = un(sp.periode);
  let periode = (PERIODES_RAPPORT.some((p) => p.value === brute) ? brute : (du || au) ? "perso" : defaut.periode ?? "annee") as Periode;
  const aujourdhui = aujourdhuiQuebec(maintenant);
  const finAujourdhui = new Date(`${aujourdhui}T23:59:59.999Z`);
  if (periode === "perso") {
    if (!du) du = `${aujourdhui.slice(0, 4)}-01-01`;
    if (!au) au = aujourdhui;
    if (au < du) [du, au] = [au, du];
  }
  const b = bornesPeriode(periode, du, au, maintenant);
  const de = b.de ?? new Date(`${aujourdhui.slice(0, 4)}-01-01T00:00:00.000Z`);
  // Période en cours : jusqu'à aujourd'hui (« à ce jour », jour de Québec), comme QuickBooks ; la comparaison suit les mêmes dates.
  let a = b.a ?? finAujourdhui;
  if (periode !== "perso" && a > finAujourdhui) a = finAujourdhui;
  if (a < de) a = finJour(de);
  const comparer = (COMPARAISONS.some((c) => c.value === un(sp.comparer)) ? un(sp.comparer) : "aucune") as Comparer;
  const colonnes = (COLONNES.some((c) => c.value === un(sp.colonnes)) ? un(sp.colonnes) : defaut.colonnes ?? "total") as Colonnes;
  return {
    periode, du: periode === "perso" ? du : "", au: periode === "perso" ? au : "", de, a, comparer, colonnes,
    pct: un(sp.pct) === "1", compte: un(sp.compte).slice(0, 40),
  };
}

export function libellePeriode(de: Date, a: Date) {
  return `Du ${dateFr(de)} au ${dateFr(a)}`;
}

const moisEntre = (de: Date, a: Date) => (a.getUTCFullYear() - de.getUTCFullYear()) * 12 + a.getUTCMonth() - de.getUTCMonth() + 1;
function decalerMois(d: Date, mois: number, fin = false) {
  const cible = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + mois, 1));
  const dernier = new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth() + 1, 0)).getUTCDate();
  const jour = Math.min(d.getUTCDate(), dernier);
  return fin
    ? new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth(), jour, 23, 59, 59, 999))
    : new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth(), jour));
}

/** Période de comparaison : même durée juste avant, ou mêmes dates l'année précédente. */
export function periodeComparee(de: Date, a: Date, comparer: Comparer): { de: Date; a: Date } | null {
  if (comparer === "aucune") return null;
  if (comparer === "annee") return { de: decalerMois(de, -12), a: decalerMois(a, -12, true) };
  if (de.getUTCDate() === 1) {
    const m = moisEntre(de, a);
    return { de: decalerMois(de, -m), a: decalerMois(a, -m, true) };
  }
  const duree = a.getTime() - de.getTime();
  const fin = new Date(de.getTime() - 1);
  return { de: new Date(fin.getTime() - duree), a: fin };
}

export interface Tranche { cle: string; label: string; de: Date; a: Date }

/** Découpe la période en colonnes (au plus 36). */
export function decouper(de: Date, a: Date, colonnes: Colonnes): Tranche[] {
  if (colonnes === "total") return [{ cle: "total", label: "Total", de, a }];
  const pas = colonnes === "mois" ? 1 : 3;
  const out: Tranche[] = [];
  let debut = new Date(Date.UTC(de.getUTCFullYear(), colonnes === "mois" ? de.getUTCMonth() : Math.floor(de.getUTCMonth() / 3) * 3, 1));
  while (debut <= a && out.length < 36) {
    const suivant = new Date(Date.UTC(debut.getUTCFullYear(), debut.getUTCMonth() + pas, 1));
    const t = { de: debut < de ? de : debut, a: new Date(Math.min(suivant.getTime() - 1, a.getTime())) };
    const label = colonnes === "mois" ? `${MOIS[debut.getUTCMonth()]} ${String(debut.getUTCFullYear()).slice(2)}` : `T${Math.floor(debut.getUTCMonth() / 3) + 1} ${debut.getUTCFullYear()}`;
    out.push({ cle: ymd(debut), label, ...t });
    debut = suivant;
  }
  return out;
}

// ── Tableau commun ───────────────────────────────────────────────────────────

export interface ColonneRapport {
  cle: string;
  label: string;
  type: "montant" | "pct" | "texte";
}

export interface LigneTableau {
  cle: string;
  label: string;
  /** 0 = section, 1 = ligne, 2 = sous-ligne */
  niveau: 0 | 1 | 2;
  style?: "section" | "groupe" | "total" | "grand-total";
  valeurs: (number | string | null)[];
  /** Lien de chaque cellule (même ordre que `colonnes`) ; `hrefLabel` pour le libellé. */
  liens?: (string | null)[];
  hrefLabel?: string;
}

/** Série de graphique : une valeur par tranche. */
export interface SerieGraphique { cle: string; label: string; valeurs: number[] }

export interface TableauRapport {
  nom: string;
  titre: string;
  sousTitre: string;
  libelleColonne: string;
  colonnes: ColonneRapport[];
  lignes: LigneTableau[];
  /** Pour les graphiques de la page. */
  graphique?: { tranches: string[]; series: SerieGraphique[] };
  note?: string;
}

// ── Sommes du grand livre ────────────────────────────────────────────────────

interface Compte { id: string; numero: string; nom: string; type: string; sousType: string | null }
type Sommes = Map<string, number>; // accountId → solde naturel

async function sommes(db: Db, comptes: Compte[], de: Date | null, a: Date): Promise<Sommes> {
  const rows = await db.journalLine.groupBy({
    by: ["accountId"],
    _sum: { debit: true, credit: true },
    where: { journalEntry: { statut: "COMPTABILISE", date: { ...(de ? { gte: de } : {}), lte: a } } },
  });
  const type = new Map(comptes.map((c) => [c.id, c.type]));
  const m: Sommes = new Map();
  for (const r of rows) {
    const t = type.get(r.accountId);
    if (!t) continue;
    const dc = n(r._sum.debit) - n(r._sum.credit);
    m.set(r.accountId, r2(t === "ACTIF" || t === "CHARGES" ? dc : -dc));
  }
  return m;
}

async function lireComptes(db: Db, types: string[]): Promise<Compte[]> {
  return db.account.findMany({
    where: { type: { in: types as never } },
    orderBy: { numero: "asc" },
    select: { id: true, numero: true, nom: true, type: true, sousType: true },
  });
}

const lienGL = (compte: string, de: Date | null, a: Date) =>
  `/comptabilite/rapports/grand-livre?compte=${compte}&periode=perso&du=${de ? ymd(de) : "2000-01-01"}&au=${ymd(a)}`;

/** Colonnes d'un rapport à périodes + valeurs dérivées (total, %, comparaison, écarts). */
interface Disposition {
  colonnes: ColonneRapport[];
  /** valeurs brutes par tranche (+ comparaison en dernier) → valeurs affichées */
  derive: (brutes: number[], base: { totalRef: number[] }) => (number | null)[];
  periodes: { de: Date | null; a: Date }[]; // une par valeur brute
  /** index de la valeur « courante » utilisée pour les % (le total) */
}

function disposition(o: OptionsRapport, tranches: Tranche[], avecPct: boolean, cumul = false): Disposition {
  const comp = periodeComparee(o.de, o.a, o.comparer);
  const plusieurs = tranches.length > 1;
  const colonnes: ColonneRapport[] = tranches.map((t) => ({ cle: t.cle, label: cumul ? `Au ${dateFr(t.a)}` : plusieurs ? t.label : "Total", type: "montant" }));
  if (plusieurs && !cumul) colonnes.push({ cle: "total", label: "Total", type: "montant" });
  if (avecPct) colonnes.push({ cle: "pct", label: "% des produits", type: "pct" });
  if (comp) {
    colonnes.push({ cle: "compare", label: cumul ? `Au ${dateFr(comp.a)}` : o.comparer === "annee" ? "Année précédente" : "Période précédente", type: "montant" });
    colonnes.push({ cle: "ecart", label: "Écart $", type: "montant" });
    colonnes.push({ cle: "ecartPct", label: "Écart %", type: "pct" });
  }
  const periodes: { de: Date | null; a: Date }[] = tranches.map((t) => ({ de: cumul ? null : t.de, a: t.a }));
  if (comp) periodes.push({ de: cumul ? null : comp.de, a: comp.a });
  return {
    colonnes,
    periodes,
    derive: (brutes, base) => {
      const vals = brutes.slice(0, tranches.length);
      const out: (number | null)[] = [...vals];
      // Rapport cumulatif (bilan) : la valeur « courante » est la dernière date, pas une somme.
      const total = cumul ? vals[vals.length - 1] : r2(vals.reduce((s, v) => s + v, 0));
      if (plusieurs && !cumul) out.push(total);
      if (avecPct) {
        const ref = base.totalRef[0];
        out.push(ref ? Math.round((total / ref) * 1000) / 10 : null);
      }
      if (comp) {
        const c = brutes[tranches.length];
        out.push(c, r2(total - c), c ? Math.round(((total - c) / Math.abs(c)) * 1000) / 10 : null);
      }
      return out;
    },
  };
}

/** Liens d'une ligne de compte : chaque montant ouvre le grand livre de la tranche. */
function liensCompte(d: Disposition, compteId: string, o: OptionsRapport, tranches: Tranche[], cumul = false): (string | null)[] {
  const out: (string | null)[] = tranches.map((t) => lienGL(compteId, cumul ? null : t.de, t.a));
  if (tranches.length > 1 && !cumul) out.push(lienGL(compteId, o.de, o.a));
  const comp = periodeComparee(o.de, o.a, o.comparer);
  for (const c of d.colonnes.slice(out.length)) {
    out.push(c.cle === "compare" && comp ? lienGL(compteId, cumul ? null : comp.de, comp.a) : null);
  }
  return out;
}

const somme = (a: number[], b: number[]) => a.map((v, i) => r2(v + (b[i] ?? 0)));
const moins = (a: number[], b: number[]) => a.map((v, i) => r2(v - (b[i] ?? 0)));

// ── État des résultats ───────────────────────────────────────────────────────

export async function rapportResultats(dbRecu: Db, o: OptionsRapport, organizationId?: string): Promise<TableauRapport> {
  const { db } = await clientComptable(dbRecu, organizationId);
  const comptes = await lireComptes(db, ["PRODUITS", "CHARGES"]);
  const tranches = decouper(o.de, o.a, o.colonnes);
  const d = disposition(o, tranches, o.pct);
  const parPeriode = await Promise.all(d.periodes.map((p) => sommes(db, comptes, p.de, p.a)));
  const vals = (id: string) => parPeriode.map((m) => m.get(id) ?? 0);
  const zero = parPeriode.map(() => 0);

  const revenus = comptes.filter((c) => c.type === "PRODUITS" && c.sousType !== "Autres produits");
  const autresProduits = comptes.filter((c) => c.type === "PRODUITS" && c.sousType === "Autres produits");
  const cout = comptes.filter((c) => c.type === "CHARGES" && c.sousType === "Coût des travaux");
  const charges = comptes.filter((c) => c.type === "CHARGES" && c.sousType !== "Coût des travaux");

  const totalDe = (cs: Compte[]) => cs.reduce((s, c) => somme(s, vals(c.id)), zero);
  const tRevenus = totalDe(revenus);
  const tAutres = totalDe(autresProduits);
  const totalRef = somme(tRevenus, tAutres);
  const base = { totalRef: [d.derive(totalRef, { totalRef: [0] })[tranches.length > 1 ? tranches.length : 0] as number] };

  const lignes: LigneTableau[] = [];
  const section = (cle: string, label: string) => lignes.push({ cle, label, niveau: 0, style: "section", valeurs: d.colonnes.map(() => null) });
  const ligneCompte = (c: Compte, niveau: 1 | 2) => {
    const v = vals(c.id);
    if (v.every((x) => x === 0)) return;
    lignes.push({ cle: c.id, label: `${c.numero} · ${c.nom}`, niveau, valeurs: d.derive(v, base), liens: liensCompte(d, c.id, o, tranches) });
  };
  const total = (cle: string, label: string, v: number[], style: "total" | "grand-total" = "total") =>
    lignes.push({ cle, label, niveau: style === "grand-total" ? 0 : 1, style, valeurs: d.derive(v, base) });
  /** Comptes groupés par sous-type (sous-total quand le groupe a plus d'un compte). */
  const groupes = (cs: Compte[]) => {
    const parType = new Map<string, Compte[]>();
    for (const c of cs) parType.set(c.sousType ?? "Autres", [...(parType.get(c.sousType ?? "Autres") ?? []), c]);
    for (const [st, liste] of Array.from(parType.entries())) {
      const actifs = liste.filter((c) => vals(c.id).some((x) => x !== 0));
      if (actifs.length === 0) continue;
      if (actifs.length === 1) { ligneCompte(actifs[0], 1); continue; }
      lignes.push({ cle: `g-${st}`, label: st, niveau: 1, style: "groupe", valeurs: d.colonnes.map(() => null) });
      for (const c of actifs) ligneCompte(c, 2);
      total(`t-${st}`, `Total ${st.toLowerCase()}`, totalDe(actifs));
    }
  };

  section("revenus", "Revenus");
  for (const c of revenus) ligneCompte(c, 1);
  total("t-revenus", "Total des revenus", tRevenus);
  const tCout = totalDe(cout);
  if (cout.some((c) => vals(c.id).some((x) => x !== 0))) {
    section("cout", "Coût des travaux");
    for (const c of cout) ligneCompte(c, 1);
    total("t-cout", "Total du coût des travaux", tCout);
  }
  const brut = moins(tRevenus, tCout);
  total("brut", "Bénéfice brut", brut, "grand-total");
  section("charges", "Charges");
  groupes(charges);
  const tCharges = totalDe(charges);
  total("t-charges", "Total des charges", tCharges);
  const exploitation = moins(brut, tCharges);
  if (autresProduits.some((c) => vals(c.id).some((x) => x !== 0))) {
    total("exploitation", "Bénéfice d'exploitation", exploitation, "grand-total");
    section("autres", "Autres produits");
    for (const c of autresProduits) ligneCompte(c, 1);
    total("t-autres", "Total des autres produits", tAutres);
  }
  const net = somme(exploitation, tAutres);
  total("net", "Bénéfice net", net, "grand-total");

  const nb = tranches.length;
  return {
    nom: "resultats",
    titre: "État des résultats",
    sousTitre: libellePeriode(o.de, o.a),
    libelleColonne: "Compte",
    colonnes: d.colonnes,
    lignes,
    graphique: {
      tranches: tranches.map((t) => t.label),
      series: [
        { cle: "produits", label: "Produits", valeurs: totalRef.slice(0, nb) },
        { cle: "charges", label: "Charges", valeurs: somme(tCout, tCharges).slice(0, nb) },
        { cle: "net", label: "Bénéfice net", valeurs: net.slice(0, nb) },
        ...(d.periodes.length > nb ? [
          { cle: "produits-compare", label: "Produits (comparé)", valeurs: [totalRef[nb]] },
          { cle: "charges-compare", label: "Charges (comparé)", valeurs: [somme(tCout, tCharges)[nb]] },
          { cle: "net-compare", label: "Bénéfice net (comparé)", valeurs: [net[nb]] },
        ] : []),
      ],
    },
  };
}

// ── Bilan ────────────────────────────────────────────────────────────────────

export async function rapportBilan(dbRecu: Db, o: OptionsRapport, organizationId?: string): Promise<TableauRapport> {
  const { db } = await clientComptable(dbRecu, organizationId);
  const comptes = await lireComptes(db, ["ACTIF", "PASSIF", "CAPITAUX", "PRODUITS", "CHARGES"]);
  const tranches = o.colonnes === "total" ? [{ cle: "total", label: "Total", de: o.de, a: o.a }] : decouper(o.de, o.a, o.colonnes);
  const comp = periodeComparee(o.de, o.a, o.comparer);
  const d = disposition(o, tranches, false, true);
  // Bilan précédent : à la fin de la période précédente.
  if (comp && o.comparer === "precedente") d.periodes[d.periodes.length - 1] = { de: null, a: new Date(o.de.getTime() - 1) };
  if (comp && o.comparer === "precedente") d.colonnes.find((c) => c.cle === "compare")!.label = `Au ${dateFr(new Date(o.de.getTime() - 1))}`;
  const parPeriode = await Promise.all(d.periodes.map((p) => sommes(db, comptes, null, p.a)));
  const vals = (id: string) => parPeriode.map((m) => m.get(id) ?? 0);
  const zero = parPeriode.map(() => 0);
  const totalDe = (cs: Compte[]) => cs.reduce((s, c) => somme(s, vals(c.id)), zero);
  const base = { totalRef: [0] };
  const lignes: LigneTableau[] = [];
  const liens = (c: Compte) => {
    const l = liensCompte(d, c.id, o, tranches, true);
    const i = d.colonnes.findIndex((x) => x.cle === "compare");
    if (i >= 0) l[i] = lienGL(c.id, null, d.periodes[d.periodes.length - 1].a);
    return l;
  };
  const section = (cle: string, label: string) => lignes.push({ cle, label, niveau: 0, style: "section", valeurs: d.colonnes.map(() => null) });
  const total = (cle: string, label: string, v: number[], style: "total" | "grand-total" = "total") =>
    lignes.push({ cle, label, niveau: style === "grand-total" ? 0 : 1, style, valeurs: d.derive(v, base) });
  const groupes = (cs: Compte[]) => {
    const parType = new Map<string, Compte[]>();
    for (const c of cs) parType.set(c.sousType ?? "Autres", [...(parType.get(c.sousType ?? "Autres") ?? []), c]);
    for (const [st, liste] of Array.from(parType.entries())) {
      const actifs = liste.filter((c) => vals(c.id).some((x) => x !== 0));
      if (actifs.length === 0) continue;
      lignes.push({ cle: `g-${st}`, label: st, niveau: 1, style: "groupe", valeurs: d.colonnes.map(() => null) });
      for (const c of actifs) lignes.push({ cle: c.id, label: `${c.numero} · ${c.nom}`, niveau: 2, valeurs: d.derive(vals(c.id), base), liens: liens(c) });
      total(`t-${st}`, `Total ${st.toLowerCase()}`, totalDe(actifs));
    }
  };
  const actif = comptes.filter((c) => c.type === "ACTIF");
  const passif = comptes.filter((c) => c.type === "PASSIF");
  const capitaux = comptes.filter((c) => c.type === "CAPITAUX");
  const resultat = moins(totalDe(comptes.filter((c) => c.type === "PRODUITS")), totalDe(comptes.filter((c) => c.type === "CHARGES")));

  section("actif", "Actif");
  groupes(actif);
  const tActif = totalDe(actif);
  total("t-actif", "Total de l'actif", tActif, "grand-total");
  section("passif", "Passif");
  groupes(passif);
  const tPassif = totalDe(passif);
  total("t-passif", "Total du passif", tPassif);
  section("capitaux", "Capitaux propres");
  for (const c of capitaux) if (vals(c.id).some((x) => x !== 0)) lignes.push({ cle: c.id, label: `${c.numero} · ${c.nom}`, niveau: 1, valeurs: d.derive(vals(c.id), base), liens: liens(c) });
  lignes.push({ cle: "resultat", label: "Résultat de l'exercice (non clôturé)", niveau: 1, valeurs: d.derive(resultat, base), hrefLabel: "/comptabilite/rapports/resultats" });
  const tCapitaux = somme(totalDe(capitaux), resultat);
  total("t-capitaux", "Total des capitaux propres", tCapitaux);
  const tPC = somme(tPassif, tCapitaux);
  total("t-pc", "Total du passif et des capitaux propres", tPC, "grand-total");
  const ecart = moins(tActif, tPC);
  const nb = tranches.length;
  return {
    nom: "bilan",
    titre: "Bilan",
    sousTitre: `Au ${dateFr(o.a)}`,
    libelleColonne: "Compte",
    colonnes: d.colonnes,
    lignes,
    graphique: {
      tranches: tranches.map((t) => `Au ${dateFr(t.a)}`),
      series: [
        { cle: "actif", label: "Actif", valeurs: tActif.slice(0, nb) },
        { cle: "passif", label: "Passif", valeurs: tPassif.slice(0, nb) },
        { cle: "capitaux", label: "Capitaux propres", valeurs: tCapitaux.slice(0, nb) },
        // Composition de l'actif et du passif à la date (sous-types)
        ...groupesComposition(actif, vals, nb - 1, "actif"),
        ...groupesComposition(passif, vals, nb - 1, "passif"),
      ],
    },
    note: ecart.some((x) => Math.abs(x) > 0.01) ? `Déséquilibre : écart de ${ecart[nb - 1].toFixed(2)} $ entre l'actif et le passif + capitaux.` : undefined,
  };
}

function groupesComposition(cs: Compte[], vals: (id: string) => number[], i: number, prefixe: string): SerieGraphique[] {
  const m = new Map<string, number>();
  for (const c of cs) m.set(c.sousType ?? "Autres", r2((m.get(c.sousType ?? "Autres") ?? 0) + vals(c.id)[i]));
  return Array.from(m.entries()).filter(([, v]) => v !== 0).map(([st, v]) => ({ cle: `${prefixe}:${st}`, label: st, valeurs: [v] }));
}

// ── Dépenses par catégorie (comptes de charges) ──────────────────────────────

export async function rapportDepensesCategorie(dbRecu: Db, o: OptionsRapport, organizationId?: string): Promise<TableauRapport> {
  const { db } = await clientComptable(dbRecu, organizationId);
  const comptes = await lireComptes(db, ["CHARGES"]);
  const tranches = decouper(o.de, o.a, o.colonnes);
  const d = disposition(o, tranches, false);
  const parPeriode = await Promise.all(d.periodes.map((p) => sommes(db, comptes, p.de, p.a)));
  const vals = (id: string) => parPeriode.map((m) => m.get(id) ?? 0);
  const zero = parPeriode.map(() => 0);
  const base = { totalRef: [0] };
  const nb = tranches.length;
  const actifs = comptes.filter((c) => vals(c.id).some((x) => x !== 0));
  const totalDe = (cs: Compte[]) => cs.reduce((s, c) => somme(s, vals(c.id)), zero);
  const parType = new Map<string, Compte[]>();
  for (const c of actifs) parType.set(c.sousType ?? "Autres", [...(parType.get(c.sousType ?? "Autres") ?? []), c]);
  const groupesTries = Array.from(parType.entries())
    .map(([st, cs]) => ({ st, cs, total: totalDe(cs) }))
    .sort((a, b) => b.total.slice(0, nb).reduce((s, v) => s + v, 0) - a.total.slice(0, nb).reduce((s, v) => s + v, 0));
  const lignes: LigneTableau[] = [];
  for (const g of groupesTries) {
    lignes.push({ cle: `g-${g.st}`, label: g.st, niveau: 0, style: "section", valeurs: d.colonnes.map(() => null) });
    for (const c of g.cs) lignes.push({ cle: c.id, label: `${c.numero} · ${c.nom}`, niveau: 1, valeurs: d.derive(vals(c.id), base), liens: liensCompte(d, c.id, o, tranches) });
    lignes.push({ cle: `t-${g.st}`, label: `Total ${g.st.toLowerCase()}`, niveau: 1, style: "total", valeurs: d.derive(g.total, base) });
  }
  lignes.push({ cle: "total", label: "Total des dépenses", niveau: 0, style: "grand-total", valeurs: d.derive(totalDe(actifs), base) });
  return {
    nom: "depenses-categorie",
    titre: "Dépenses par catégorie",
    sousTitre: libellePeriode(o.de, o.a),
    libelleColonne: "Catégorie",
    colonnes: d.colonnes,
    lignes,
    graphique: {
      tranches: tranches.map((t) => t.label),
      series: groupesTries.map((g) => ({ cle: g.st, label: g.st, valeurs: g.total.slice(0, nb) })),
    },
  };
}

// ── Ventes par client / Dépenses par fournisseur ─────────────────────────────

type ParTiers = Map<string, number>; // tiersId ("" = aucun) → montant avant taxes

async function rapportParTiers(
  o: OptionsRapport,
  meta: { nom: string; titre: string; libelle: string; aucun: string; lien: (nom: string, de: Date, a: Date) => string },
  charger: (de: Date, a: Date) => Promise<ParTiers>,
  noms: (ids: string[]) => Promise<Map<string, string>>,
): Promise<TableauRapport> {
  const tranches = decouper(o.de, o.a, o.colonnes);
  const d = disposition(o, tranches, false);
  const parPeriode = await Promise.all(d.periodes.map((p) => charger(p.de ?? o.de, p.a)));
  const ids = Array.from(new Set(parPeriode.flatMap((m) => Array.from(m.keys()))));
  const nomDe = await noms(ids.filter(Boolean));
  const nb = tranches.length;
  const base = { totalRef: [0] };
  const rangs = ids
    .map((id) => ({ id, nom: id ? nomDe.get(id) ?? "—" : meta.aucun, v: parPeriode.map((m) => r2(m.get(id) ?? 0)) }))
    .filter((r) => r.v.some((x) => x !== 0))
    .sort((a, b) => b.v.slice(0, nb).reduce((s, x) => s + x, 0) - a.v.slice(0, nb).reduce((s, x) => s + x, 0) || a.nom.localeCompare(b.nom, "fr"));
  const comp = periodeComparee(o.de, o.a, o.comparer);
  const lignes: LigneTableau[] = rangs.map((r) => {
    const liens: (string | null)[] = tranches.map((t) => (r.id ? meta.lien(r.nom, t.de, t.a) : null));
    if (nb > 1) liens.push(r.id ? meta.lien(r.nom, o.de, o.a) : null);
    for (const c of d.colonnes.slice(liens.length)) liens.push(c.cle === "compare" && comp && r.id ? meta.lien(r.nom, comp.de, comp.a) : null);
    return { cle: r.id || "aucun", label: r.nom, niveau: 1, valeurs: d.derive(r.v, base), liens };
  });
  const total = parPeriode.map((m) => r2(Array.from(m.values()).reduce((s, v) => s + v, 0)));
  lignes.push({ cle: "total", label: "Total", niveau: 0, style: "grand-total", valeurs: d.derive(total, base) });
  const top = rangs.slice(0, 10);
  return {
    nom: meta.nom,
    titre: meta.titre,
    sousTitre: libellePeriode(o.de, o.a),
    libelleColonne: meta.libelle,
    colonnes: d.colonnes,
    lignes,
    note: "Montants avant taxes.",
    graphique: {
      tranches: tranches.map((t) => t.label),
      series: top.map((r) => ({ cle: r.id || "aucun", label: r.nom, valeurs: r.v.slice(0, nb) })),
    },
  };
}

const lienListe = (chemin: string) => (nom: string, de: Date, a: Date) =>
  `${chemin}?q=${encodeURIComponent(nom)}&periode=perso&du=${ymd(de)}&au=${ymd(a)}`;

export async function rapportVentesClient(dbRecu: Db, o: OptionsRapport, organizationId?: string): Promise<TableauRapport> {
  const { db } = await clientComptable(dbRecu, organizationId);
  return rapportParTiers(
    o,
    { nom: "ventes-client", titre: "Ventes par client", libelle: "Client", aucun: "—", lien: lienListe("/comptabilite/factures") },
    async (de, a) => {
      const rows = await db.invoice.groupBy({
        by: ["clientId"],
        _sum: { sousTotal: true },
        where: { statut: { notIn: ["BROUILLON", "ANNULEE"] }, date: { gte: de, lte: a } },
      });
      return new Map(rows.map((r) => [r.clientId, n(r._sum.sousTotal)]));
    },
    async (ids) => new Map((await db.client.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((c) => [c.id, c.name])),
  );
}

export async function rapportDepensesFournisseur(dbRecu: Db, o: OptionsRapport, organizationId?: string): Promise<TableauRapport> {
  const { db } = await clientComptable(dbRecu, organizationId);
  return rapportParTiers(
    o,
    { nom: "depenses-fournisseur", titre: "Dépenses par fournisseur", libelle: "Fournisseur", aucun: "Sans fournisseur", lien: lienListe("/comptabilite/depenses") },
    async (de, a) => {
      const [dep, fact] = await Promise.all([
        db.expense.groupBy({ by: ["vendorId"], _sum: { montant: true }, where: { date: { gte: de, lte: a } } }),
        db.bill.groupBy({ by: ["vendorId"], _sum: { sousTotal: true }, where: { statut: { notIn: ["BROUILLON", "ANNULEE"] }, date: { gte: de, lte: a } } }),
      ]);
      const m: ParTiers = new Map();
      for (const r of dep) m.set(r.vendorId ?? "", (m.get(r.vendorId ?? "") ?? 0) + n(r._sum.montant));
      for (const r of fact) m.set(r.vendorId, (m.get(r.vendorId) ?? 0) + n(r._sum.sousTotal));
      return m;
    },
    async (ids) => new Map((await db.vendor.findMany({ where: { id: { in: ids } }, select: { id: true, nom: true } })).map((v) => [v.id, v.nom])),
  );
}

// ── Grand livre détaillé (solde d'ouverture, lien vers l'écriture) ───────────

export async function rapportGrandLivre(dbRecu: Db, o: OptionsRapport, organizationId?: string): Promise<TableauRapport & { points: { date: string; solde: number }[] }> {
  const { db } = await clientComptable(dbRecu, organizationId);
  const compte = o.compte ? await db.account.findFirst({ where: { id: o.compte }, select: { id: true, numero: true, nom: true, type: true } }) : null;
  const colonnes: ColonneRapport[] = [
    { cle: "numero", label: "N°", type: "texte" },
    { cle: "description", label: "Description", type: "texte" },
    { cle: "debit", label: "Débit", type: "montant" },
    { cle: "credit", label: "Crédit", type: "montant" },
    { cle: "solde", label: "Solde", type: "montant" },
  ];
  const vide = { nom: "grand-livre", titre: "Grand livre", sousTitre: libellePeriode(o.de, o.a), libelleColonne: "Date", colonnes, lignes: [], points: [] };
  if (!compte) return { ...vide, note: "Choisissez un compte." };
  // Solde naturel : débit − crédit pour l'actif et les charges, l'inverse sinon.
  const signe = compte.type === "ACTIF" || compte.type === "CHARGES" ? 1 : -1;
  const [avant, lignesGL] = await Promise.all([
    db.journalLine.aggregate({ _sum: { debit: true, credit: true }, where: { accountId: compte.id, journalEntry: { statut: "COMPTABILISE", date: { lt: o.de } } } }),
    db.journalLine.findMany({
      where: { accountId: compte.id, journalEntry: { statut: "COMPTABILISE", date: { gte: o.de, lte: o.a } } },
      select: { debit: true, credit: true, description: true, journalEntry: { select: { id: true, numero: true, date: true, description: true } } },
      orderBy: [{ journalEntry: { date: "asc" } }, { journalEntry: { numero: "asc" } }, { ordre: "asc" }],
      take: 5000,
    }),
  ]);
  let solde = r2(signe * (n(avant._sum.debit) - n(avant._sum.credit)));
  const lignes: LigneTableau[] = [{ cle: "ouverture", label: ymd(o.de), niveau: 1, style: "groupe", valeurs: ["", "Solde d'ouverture", null, null, solde] }];
  const points = [{ date: ymd(o.de), solde }];
  let td = 0, tc = 0;
  for (const l of lignesGL) {
    const dbt = n(l.debit), cr = n(l.credit);
    td += dbt; tc += cr;
    solde = r2(solde + signe * (dbt - cr));
    const lien = `/comptabilite/journal/${l.journalEntry.id}`;
    lignes.push({
      cle: `${l.journalEntry.id}-${lignes.length}`, label: ymd(l.journalEntry.date), niveau: 1,
      valeurs: [l.journalEntry.numero, l.description ?? l.journalEntry.description, dbt || null, cr || null, solde],
      liens: [lien, null, null, null, null], hrefLabel: lien,
    });
    const jour = ymd(l.journalEntry.date);
    if (points[points.length - 1].date === jour) points[points.length - 1].solde = solde; else points.push({ date: jour, solde });
  }
  lignes.push({ cle: "total", label: "Total", niveau: 0, style: "grand-total", valeurs: ["", `${lignesGL.length} mouvement${lignesGL.length > 1 ? "s" : ""}`, r2(td), r2(tc), solde] });
  return {
    ...vide,
    titre: `Grand livre : ${compte.numero} · ${compte.nom}`,
    lignes,
    points,
    note: lignesGL.length >= 5000 ? "Affichage limité à 5 000 mouvements : réduisez la période." : undefined,
  };
}

// ── Registre ─────────────────────────────────────────────────────────────────

export interface DefinitionRapport {
  nom: string;
  titre: string;
  colonnesDefaut: Colonnes;
  /** options disponibles dans la barre */
  options: { colonnes: boolean; comparer: boolean; pct: boolean };
  construire: (db: Db, o: OptionsRapport) => Promise<TableauRapport>;
}

export const RAPPORTS: Record<string, DefinitionRapport> = {
  resultats: { nom: "resultats", titre: "État des résultats", colonnesDefaut: "total", options: { colonnes: true, comparer: true, pct: true }, construire: rapportResultats },
  bilan: { nom: "bilan", titre: "Bilan", colonnesDefaut: "total", options: { colonnes: true, comparer: true, pct: false }, construire: rapportBilan },
  "depenses-categorie": { nom: "depenses-categorie", titre: "Dépenses par catégorie", colonnesDefaut: "mois", options: { colonnes: true, comparer: true, pct: false }, construire: rapportDepensesCategorie },
  "ventes-client": { nom: "ventes-client", titre: "Ventes par client", colonnesDefaut: "total", options: { colonnes: true, comparer: true, pct: false }, construire: rapportVentesClient },
  "depenses-fournisseur": { nom: "depenses-fournisseur", titre: "Dépenses par fournisseur", colonnesDefaut: "total", options: { colonnes: true, comparer: true, pct: false }, construire: rapportDepensesFournisseur },
  "grand-livre": { nom: "grand-livre", titre: "Grand livre", colonnesDefaut: "total", options: { colonnes: false, comparer: false, pct: false }, construire: rapportGrandLivre },
};
