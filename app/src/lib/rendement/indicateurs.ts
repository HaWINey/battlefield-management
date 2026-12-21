/**
 * L7-01 — Définitions UNIQUES des indicateurs de rendement (code PUR, sans base, testé). Une seule formule par chiffre,
 * utilisée plus tard par la page Rendement, le Bilan, le courriel du lundi et Claude (lecture `rendement.lire`, vague 5).
 * Les données arrivent déjà lues et attribuées (lecture.ts, à venir) : leads VALIDES (sources.ts `estLeadValide`), chacun
 * avec SA source (`sourceRendement`), périodes de Québec (periode.ts).
 *
 * Deux modes, jamais mélangés dans un même tableau :
 *  - COHORTE (onglet Sources) : les leads CRÉÉS dans la période, suivis jusqu'à aujourd'hui (`cohorteParSource`) ;
 *  - ACTIVITÉ (onglet Semaine) : les événements ARRIVÉS dans la période (fonctions « activité » plus bas).
 *
 * Réutilisé (un seul calcul dans le CRM) : dépense ÷ leads = `calculerCoutParEtape` (lib/marketing/cout-par-lead.ts) ;
 * étapes atteintes = `atteintes` et arrondis `cout` / `tauxPct` (lib/marketing/performance-pubs.ts) ; « soumission qui
 * dort » = motif DECISION de `classer` (lib/soumissions/a-signer.ts) ; plage d'options = `calculerMontants`
 * (lib/soumissions/montants.ts).
 */
import type { LeadStage } from "@prisma/client";
import { calculerCoutParEtape, type CoutParEtape } from "@/lib/marketing/cout-par-lead";
import type { Source } from "@/lib/marketing/entonnoir";
import { atteintes, cout, tauxPct } from "@/lib/marketing/performance-pubs";
import { classer } from "@/lib/soumissions/a-signer";
import { calculerMontants, type LigneOption } from "@/lib/soumissions/montants";
import { CLIENT_REPETE, estPorteAPorte, estSourcePayante, type SourceRendement } from "./sources";
import { dans, type PeriodeRendement } from "./periode";
import { minutesOuvrables, PLAGE_DEFAUT, SEUIL_PREMIER_APPEL_MIN, type PlageOuvrable } from "./heures-ouvrables";
import { mediane, moyenne } from "./delais";

/** Un taux sur moins de N éléments s'affiche « 2 / 3 » au lieu d'un pourcentage. */
export const SEUIL_TAUX_EN_FRACTION = 5;
/** Lead jamais appelé : aucun appel après ce délai (heures réelles) ; compté à part, hors médiane. */
export const HEURES_JAMAIS_APPELE = 48;
/** Taux de conclusion « 90 j » : décisions prises dans les N jours qui finissent à la fin de la période. */
export const JOURS_FENETRE_CONCLUSION = 90;
/** Carnet en semaines : moyenne hebdomadaire des factures émises sur N semaines. */
export const SEMAINES_MOYENNE_FACTURATION = 8;
/** Comptes clients en retard de PLUS de N jours. */
export const JOURS_RETARD_COMPTES_CLIENTS = 30;

const JOUR = 86_400_000;
const arrondi2 = (n: number) => Math.round(n * 100) / 100;
const arrondi1 = (n: number | null) => (n == null ? null : Math.round(n * 10) / 10);

// ── Affichage commun ─────────────────────────────────────────────────────────────────────────────────────────────

/** « 2 / 3 » sous le seuil, sinon « 66,7 % » ; « — » sans base. */
export function afficherTaux(n: number, base: number): string {
  if (base <= 0) return "—";
  if (base < SEUIL_TAUX_EN_FRACTION) return `${n} / ${base}`;
  return `${String(tauxPct(n, base)).replace(".", ",")} %`;
}

/** Coût sans dépense connue : « — (dépense inconnue) », jamais 0 $. */
export function afficherCout(c: number | null): string {
  if (c == null) return "— (dépense inconnue)";
  return `${new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(c)} $`;
}

/** dépense ÷ n, null si la dépense est inconnue (0) ou n = 0. */
export const coutSi = (depense: number, n: number): number | null => (depense > 0 ? cout(depense, n) : null);

// ── Mode COHORTE ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface QuoteRendement {
  sousTotal: number;
  /** L4-01 : premier envoi au client (null = brouillon, ou date inconnue). */
  premierEnvoiLe: Date | null;
  /** Brouillon annulé, jamais envoyé : exclu. */
  brouillonAnnuleLe: Date | null;
  /** Signée (en ligne ou papier). */
  signedAt: Date | null;
  /** Coût prévu du budget interne du projet de cette soumission (lib/projects/budget.ts) ; null = projet non budgété. */
  coutPrevu?: number | null;
}

export interface LeadRendement {
  source: SourceRendement;
  stage: LeadStage | string;
  rdvAt: Date | null;
  /** Événements Conversions API déjà passés (MetaCapiLog). */
  evenements: string[];
  /** Historique : le lead est déjà passé par « RDV booké » (LeadEtapeChangement.a = RDV_BOOKE). */
  aEuRdvBooke: boolean;
  /** Au moins un rendez-vous (Appointment) non annulé. */
  rdvNonAnnule: boolean;
  /** Soumissions rattachées au lead. */
  quotes: QuoteRendement[];
}

export interface DepenseRendement {
  source: SourceRendement;
  montant: number;
}

export interface LigneSource {
  source: SourceRendement | "Total";
  /** null = aucune dépense connue. */
  depense: number | null;
  leads: number;
  coutParLead: number | null;
  rdv: number;
  tauxRdv: number | null;
  coutParRdv: number | null;
  soumissions: number;
  contrats: number;
  tauxConclusion: number | null;
  coutParContrat: number | null;
  valeurSignee: number;
  /** « 1 $ dépensé = X $ signés » (null sans dépense). */
  rendement: number | null;
  /** Marge prévue des ventes (%) sur les soumissions signées dont le projet a un budget interne. */
  margePrevuePct: number | null;
  projetsBudgetes: number;
  projetsSignes: number;
}

/** RDV obtenu : historique « RDV booké », étape actuelle au-delà (ou CAPI, ou date de RDV), ou un rendez-vous non annulé. */
export const rdvObtenu = (l: Pick<LeadRendement, "stage" | "rdvAt" | "evenements" | "aEuRdvBooke" | "rdvNonAnnule">): boolean =>
  l.aEuRdvBooke || l.rdvNonAnnule || atteintes(String(l.stage), l.rdvAt, l.evenements).rdv;

const quoteEnvoyee = (q: QuoteRendement) => !q.brouillonAnnuleLe && (!!q.premierEnvoiLe || !!q.signedAt);
const quoteSignee = (q: QuoteRendement) => !!q.signedAt;

/** Marge prévue : (Σ sousTotal − Σ coût prévu) ÷ Σ sousTotal, sur les signées budgétées. */
export function margePrevue(signees: Pick<QuoteRendement, "sousTotal" | "coutPrevu">[]): { pct: number | null; budgetes: number; total: number } {
  const b = signees.filter((q) => q.coutPrevu != null);
  const ventes = b.reduce((t, q) => t + q.sousTotal, 0);
  const couts = b.reduce((t, q) => t + (q.coutPrevu ?? 0), 0);
  return { pct: ventes > 0 ? arrondi1(((ventes - couts) / ventes) * 100) : null, budgetes: b.length, total: signees.length };
}

function ligne(source: LigneSource["source"], leads: LeadRendement[], depense: number, coutParLead: number | null): LigneSource {
  let rdv = 0, soumissions = 0, contrats = 0, valeur = 0;
  const signees: QuoteRendement[] = [];
  for (const l of leads) {
    if (rdvObtenu(l)) rdv++;
    if (l.quotes.some(quoteEnvoyee)) soumissions++;
    const s = l.quotes.filter(quoteSignee);
    if (s.length) contrats++;
    for (const q of s) {
      valeur += q.sousTotal;
      signees.push(q);
    }
  }
  const m = margePrevue(signees);
  return {
    source,
    depense: depense > 0 ? arrondi2(depense) : null,
    leads: leads.length,
    coutParLead,
    rdv,
    tauxRdv: tauxPct(rdv, leads.length),
    coutParRdv: coutSi(depense, rdv),
    soumissions,
    contrats,
    tauxConclusion: tauxPct(contrats, soumissions),
    coutParContrat: coutSi(depense, contrats),
    valeurSignee: arrondi2(valeur),
    rendement: depense > 0 ? Math.round((valeur / depense) * 10) / 10 : null,
    margePrevuePct: m.pct,
    projetsBudgetes: m.budgetes,
    projetsSignes: m.total,
  };
}

/** Entrées du calcul unique (`calculerCoutParEtape`). « Client répété » n'en est pas une source (jamais de dépense). */
function pourCalculUnique(leads: LeadRendement[], depenses: DepenseRendement[]) {
  const pourCout = leads.filter((l) => l.source !== CLIENT_REPETE).map((l) => ({ source: l.source as Source, stage: String(l.stage), rdvAt: l.rdvAt, evenements: l.evenements }));
  const depCout = depenses.filter((d) => d.source !== CLIENT_REPETE).map((d) => ({ source: d.source as Source, montant: d.montant }));
  return { pourCout, depCout };
}

/**
 * Onglet Sources (COHORTE) : une ligne par source + total. Dépense et coût par lead par le calcul unique
 * (`calculerCoutParEtape`) : par source = sa dépense ÷ ses leads ; total = dépense des sources payantes ÷ leurs leads.
 * `leads` : leads VALIDES créés dans la période ; `depenses` : dépenses de la période (pubs, achats, commissions, manuelles).
 */
export function cohorteParSource(leads: LeadRendement[], depenses: DepenseRendement[]): { lignes: LigneSource[]; total: LigneSource } {
  const { pourCout, depCout } = pourCalculUnique(leads, depenses);
  const sources = new Set<SourceRendement>([...leads.map((l) => l.source), ...depenses.filter((d) => d.montant > 0).map((d) => d.source)]);
  const lignes = [...sources].map((s) => {
    const des = leads.filter((l) => l.source === s);
    if (s === CLIENT_REPETE) return ligne(s, des, 0, null);
    const c = calculerCoutParEtape(depCout, pourCout, s);
    return ligne(s, des, c.depense, c.depense > 0 ? c.coutParLead : null);
  });
  lignes.sort((a, b) => b.leads - a.leads || (b.depense ?? 0) - (a.depense ?? 0) || a.source.localeCompare(b.source, "fr"));
  const t = calculerCoutParEtape(depCout, pourCout, null);
  const total = ligne("Total", leads, t.depense, t.depense > 0 ? t.coutParLead : null);
  return { lignes, total };
}

/**
 * Coût par lead / RDV / contrat de `coutParEtape` (lib/marketing/cout-par-lead.ts : en-têtes de /marketing et /pubs, outils
 * MCP) calculé sur la COHORTE de Rendement, pour qu'un même chiffre ne sorte pas de deux calculs :
 *  - une source : MÊMES chiffres que sa ligne de l'onglet Sources (dépense, leads, RDV obtenus, contrats signés, coûts) ;
 *  - sans source : sources PAYANTES seulement (dépense ÷ leurs leads, leurs RDV, leurs contrats) ; le coût par lead est
 *    alors celui de la ligne Total de l'onglet Sources.
 * Sans dépense connue : coûts null (« — »), jamais 0 $.
 */
export function coutParEtapeCohorte(leads: LeadRendement[], depenses: DepenseRendement[], source: Source | null): CoutParEtape {
  const { pourCout, depCout } = pourCalculUnique(leads, depenses);
  const c = calculerCoutParEtape(depCout, pourCout, source);
  const des = leads.filter((l) => l.source !== CLIENT_REPETE && (source ? l.source === source : estSourcePayante(l.source)));
  const rdv = des.filter((l) => rdvObtenu(l)).length;
  const contrats = des.filter((l) => l.quotes.some(quoteSignee)).length;
  return {
    ...c,
    coutParLead: coutSi(c.depense, c.leads),
    rdv,
    contrats,
    coutParRdv: coutSi(c.depense, rdv),
    coutParContrat: coutSi(c.depense, contrats),
  };
}

// ── Mode ACTIVITÉ ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface LeadDelais {
  source: SourceRendement;
  createdAt: Date;
  premierAppelLe: Date | null;
  premierContactLe: Date | null;
}

export interface Delais {
  /** Médiane du délai du premier appel, en minutes ouvrables (leads appelés seulement). */
  medianeAppelMin: number | null;
  appeles: number;
  /** Appelés en ≤ 5 min ouvrables. */
  appelesDansLeDelai: number;
  /** Base du % : leads valides hors porte-à-porte. */
  base: number;
  pctAppelesDansLeDelai: number | null;
  /** Sans appel après 48 h (comptés à part, hors médiane). */
  jamaisAppeles: number;
  /** Chiffre secondaire : premier contact tout canal (Alex comprise). */
  medianeContactMin: number | null;
}

/** Délai du premier appel et du premier contact (leads valides de la période ; porte-à-porte exclu). */
export function delaisPremierContact(leads: LeadDelais[], maintenant: Date = new Date(), plage: PlageOuvrable = PLAGE_DEFAUT, seuilMin = SEUIL_PREMIER_APPEL_MIN): Delais {
  const vises = leads.filter((l) => !estPorteAPorte(l.source));
  const appels: number[] = [];
  const contacts: number[] = [];
  let jamais = 0;
  for (const l of vises) {
    if (l.premierAppelLe) appels.push(minutesOuvrables(l.createdAt, l.premierAppelLe, plage));
    else if (maintenant.getTime() - l.createdAt.getTime() >= HEURES_JAMAIS_APPELE * 3_600_000) jamais++;
    if (l.premierContactLe) contacts.push(minutesOuvrables(l.createdAt, l.premierContactLe, plage));
  }
  const dansLeDelai = appels.filter((m) => m <= seuilMin).length;
  return {
    medianeAppelMin: arrondi1(mediane(appels)),
    appeles: appels.length,
    appelesDansLeDelai: dansLeDelai,
    base: vises.length,
    pctAppelesDansLeDelai: tauxPct(dansLeDelai, vises.length),
    jamaisAppeles: jamais,
    medianeContactMin: arrondi1(mediane(contacts)),
  };
}

/** RDV manqués : rendez-vous de la période en NO_SHOW ÷ rendez-vous de la période non annulés. */
export function rdvManques(rdvs: { dateHeure: Date; statut: string }[], p: Pick<PeriodeRendement, "debut" | "fin">): { manques: number; base: number; pct: number | null } {
  const de = rdvs.filter((r) => dans(r.dateHeure, p) && r.statut !== "ANNULE");
  const manques = de.filter((r) => r.statut === "NO_SHOW").length;
  return { manques, base: de.length, pct: tauxPct(manques, de.length) };
}

/** Délai visite → soumission : médiane (jours) pour les soumissions dont le premier envoi est dans la période. */
export function delaiVisiteSoumission(quotes: { premierEnvoiLe: Date | null; delaiJours: number | null }[], p: Pick<PeriodeRendement, "debut" | "fin">): { medianeJours: number | null; n: number } {
  const v = quotes.filter((q) => dans(q.premierEnvoiLe, p) && q.delaiJours != null).map((q) => q.delaiJours!);
  return { medianeJours: arrondi1(mediane(v)), n: v.length };
}

export interface QuoteEnvoyee {
  premierEnvoiLe: Date | null;
  brouillonAnnuleLe: Date | null;
  sousTotal: number;
  /** Plage HT des soumissions à options (`resumeOptions`) ; null = montant unique (sousTotal). */
  min?: number | null;
  max?: number | null;
  /** Au moins 2 choix pour le client (`resumeOptions`). */
  deuxChoixOuPlus: boolean;
}

/** Résumé des options d'une soumission (lignes du devis) : plage HT et « au moins 2 choix ». */
export function resumeOptions(lignes: LigneOption[]): { min: number; max: number; deuxChoixOuPlus: boolean } {
  const p = calculerMontants(lignes);
  return { min: p.min.ht, max: p.max.ht, deuxChoixOuPlus: !p.exact };
}

/** Soumissions envoyées dans la période : nombre, Σ sousTotal, fourchette min–max, % à 2 options ou plus. */
export function soumissionsEnvoyees(quotes: QuoteEnvoyee[], p: Pick<PeriodeRendement, "debut" | "fin">) {
  const de = quotes.filter((q) => !q.brouillonAnnuleLe && dans(q.premierEnvoiLe, p));
  const total = de.reduce((t, q) => t + q.sousTotal, 0);
  const min = de.reduce((t, q) => t + (q.min ?? q.sousTotal), 0);
  const max = de.reduce((t, q) => t + (q.max ?? q.sousTotal), 0);
  const deux = de.filter((q) => q.deuxChoixOuPlus).length;
  return { nombre: de.length, total: arrondi2(total), min: arrondi2(min), max: arrondi2(max), deuxOptionsOuPlus: deux, pctDeuxOptionsOuPlus: tauxPct(deux, de.length) };
}

/** Ventes signées ($) : Σ sousTotal des soumissions signées dans la période + avenants signés dans la période ; ticket moyen. */
export function ventesSignees(quotes: { signedAt: Date | null; sousTotal: number }[], avenants: { signeLe: Date | null; montant: number }[], p: Pick<PeriodeRendement, "debut" | "fin">) {
  const q = quotes.filter((x) => dans(x.signedAt, p));
  const a = avenants.filter((x) => dans(x.signeLe, p));
  const soum = q.reduce((t, x) => t + x.sousTotal, 0);
  const av = a.reduce((t, x) => t + x.montant, 0);
  return { total: arrondi2(soum + av), soumissions: arrondi2(soum), avenants: arrondi2(av), nombre: q.length, ticketMoyen: q.length ? arrondi2(soum / q.length) : null };
}

/**
 * Taux de conclusion 90 j : signées ÷ (signées + refusées + expirées), décisions prises dans les 90 jours qui finissent à
 * la fin de la période. `decideLe` : date du refus / de l'expiration ; brouillons annulés exclus.
 */
export function tauxConclusion90j(quotes: { status: string; signedAt: Date | null; decideLe: Date | null; brouillonAnnuleLe: Date | null }[], p: Pick<PeriodeRendement, "fin">) {
  const f = { debut: new Date(p.fin.getTime() - JOURS_FENETRE_CONCLUSION * JOUR), fin: p.fin };
  let signees = 0, perdues = 0;
  for (const q of quotes) {
    if (q.brouillonAnnuleLe) continue;
    if (q.signedAt) {
      if (dans(q.signedAt, f)) signees++;
    } else if ((q.status === "REFUSE" || q.status === "EXPIRE") && dans(q.decideLe, f)) perdues++;
  }
  return { signees, decidees: signees + perdues, pct: tauxPct(signees, signees + perdues) };
}

/** Soumissions qui dorment (instantané) : envoyées, non signées, motif DECISION (14 j et plus) de lib/soumissions/a-signer. */
export function soumissionsQuiDorment(quotes: { status: string; signedAt: Date | null; envoyeeLe: Date | null; vues: number; derniereVue: Date | null; sousTotal: number }[], maintenant: Date = new Date()) {
  const d = quotes.filter((q) => q.status === "ENVOYE" && !q.signedAt && classer({ envoyeeLe: q.envoyeeLe, vues: q.vues, derniereVue: q.derniereVue }, maintenant) === "DECISION");
  return { nombre: d.length, total: arrondi2(d.reduce((t, q) => t + q.sousTotal, 0)) };
}

/** Carnet de commandes ($, instantané) : Σ (sousTotal signé + avenants acceptés − factures émises HT) des projets non terminés. */
export function carnetCommandes(projets: { termine: boolean; sousTotalSigne: number; avenantsAcceptes: number; facturesHt: number }[]): number {
  return arrondi2(projets.filter((p) => !p.termine).reduce((t, p) => t + p.sousTotalSigne + p.avenantsAcceptes - p.facturesHt, 0));
}

/** Carnet en semaines : carnet ÷ moyenne hebdomadaire des factures émises HT des 8 dernières semaines. */
export function carnetSemaines(carnet: number, facturesHtHuitSemaines: number): number | null {
  const parSemaine = facturesHtHuitSemaines / SEMAINES_MOYENNE_FACTURATION;
  return parSemaine > 0 ? arrondi1(carnet / parSemaine) : null;
}

/**
 * Comptes clients en retard de plus de 30 j : même calcul que l'outil list_receivables (factures ENVOYEE / EN_RETARD,
 * solde = total − paiements reçus, échéance = date d'échéance sinon date de facture, jours de Québec). `aujourdhui` :
 * AAAA-MM-JJ (aujourdhuiQuebec).
 */
export function comptesClientsEnRetard(
  factures: { statut: string; total: number; paye: number; date: Date; dateEcheance: Date | null }[],
  aujourdhui: string,
  joursMin = JOURS_RETARD_COMPTES_CLIENTS,
): { nombre: number; total: number } {
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const ecart = (de: string, a: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / JOUR);
  let n = 0, cents = 0;
  for (const f of factures) {
    if (f.statut !== "ENVOYEE" && f.statut !== "EN_RETARD") continue;
    const solde = Math.round(f.total * 100) - Math.round(f.paye * 100);
    if (solde <= 0 || ecart(ymd(f.dateEcheance ?? f.date), aujourdhui) <= joursMin) continue;
    n++;
    cents += solde;
  }
  return { nombre: n, total: cents / 100 };
}

/** Motifs de perte : répartition de perduRaison des leads passés à Perdu dans la période. */
export function motifsPerte(leads: { perduRaison: string | null; perduLe: Date | null }[], p: Pick<PeriodeRendement, "debut" | "fin">) {
  const m = new Map<string, number>();
  const de = leads.filter((l) => dans(l.perduLe, p));
  for (const l of de) m.set(l.perduRaison ?? "Non précisée", (m.get(l.perduRaison ?? "Non précisée") ?? 0) + 1);
  return [...m.entries()].map(([raison, nombre]) => ({ raison, nombre, pct: tauxPct(nombre, de.length) })).sort((a, b) => b.nombre - a.nombre || a.raison.localeCompare(b.raison, "fr"));
}

/**
 * Temps par étape (activité) : médiane et moyenne des jours passés dans chaque étape, pour les séjours TERMINÉS (sortie)
 * dans la période. Même règle que l'entonnoir (lib/leads/historique-etapes.ts) : une ligne « début de l'historique »
 * (historique depuis le 2026-12-02) n'est pas une vraie entrée, sa durée serait tronquée.
 */
export function tempsParEtape(leads: { createdAt: Date; passages: { de: string | null; a: string; le: Date }[] }[], p: Pick<PeriodeRendement, "debut" | "fin">) {
  const durees = new Map<string, number[]>();
  for (const l of leads) {
    const t = [...l.passages].sort((a, b) => a.le.getTime() - b.le.getTime());
    for (let i = 0; i < t.length - 1; i++) {
      if (t[i].de === null && t[i].le.getTime() - l.createdAt.getTime() > 5 * 60_000) continue;
      if (!dans(t[i + 1].le, p)) continue;
      durees.set(t[i].a, [...(durees.get(t[i].a) ?? []), (t[i + 1].le.getTime() - t[i].le.getTime()) / JOUR]);
    }
  }
  return [...durees.entries()].map(([etape, v]) => ({ etape, medianeJours: arrondi1(mediane(v)), moyenneJours: arrondi1(moyenne(v)), sejours: v.length }));
}
