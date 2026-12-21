/**
 * L7-05 — Onglet « Semaine » de la page Rendement : tableau de bord hebdomadaire du propriétaire.
 *
 * Chaque lundi, les mêmes chiffres au même endroit : la semaine choisie (lundi 0 h → lundi suivant 0 h, heure de Québec,
 * `semaine()` de periode.ts), la moyenne des 4 semaines d'avant et une cible. Mode ACTIVITÉ (L7-01) : on compte les
 * événements ARRIVÉS dans la semaine. Les formules sont celles de indicateurs.ts (une seule définition par chiffre) : ce
 * fichier ne fait que lire les données (une passe pour les 5 semaines) et les ranger en lignes.
 *
 * Partie PURE (testée, semaine.test.ts) : clé de semaine ISO, moyenne sur 4 semaines avec des trous, tendance selon le
 * sens de l'indicateur, cibles (départ / réglées), mise en forme. Partie LECTURE : `lireSemaine` (prismaPourOrg de
 * l'organisation passée ; jamais d'organisation venue d'un argument MCP : l'appelant donne getOrgId()).
 *
 * Réglages d'organisation (lib/reglages.ts) : `rendement:cibles` (JSON { indicateur: nombre | null }) et
 * `rendement:correction:AAAA-Www` (« La correction de la semaine », une phrase de l'admin).
 *
 * Choix prudents (décisions de l'admin en attente, réglables ici) :
 *  - Q9 : cibles de départ du rapport 17 §13 (`CIBLES_DEPART`), affichées « cible de départ » tant qu'un admin ne les règle pas ;
 *  - Q4 : PAS de courriel du lundi dans cette vague ;
 *  - indicateurs « instantanés » (soumissions qui dorment, carnet, comptes clients) : valeur d'AUJOURD'HUI, sans moyenne ;
 *  - coût par contrat (90 j) : calculé pour la semaine choisie seulement (fenêtre glissante, pas de moyenne) ;
 *  - date de décision d'une soumission refusée = dernière modification ; expirée = date de validité (sinon dernière modification).
 */
import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { reglagesDe } from "@/lib/reglages";
import { aujourdhuiQuebec, decalerJour } from "@/lib/fuseau-quebec";
import { PAS_PROSPECTION } from "@/lib/marketing/cout-par-lead";
import { archiveCompte } from "@/lib/leads/historique-etapes";
import { cohorte } from "./lecture";
import { tauxPct } from "@/lib/marketing/performance-pubs";
import { soumissionsASigner } from "@/lib/soumissions/a-signer";
import { periodeDeJours, semaine, type PeriodeRendement } from "./periode";
import { estLeadValide, sourceRendement } from "./sources";
import { delaiVisiteSoumissionJours, finDeVisite } from "./delais";
import {
  afficherTaux,
  carnetCommandes,
  carnetSemaines,
  cohorteParSource,
  comptesClientsEnRetard,
  delaiVisiteSoumission,
  delaisPremierContact,
  margePrevue,
  rdvManques,
  rdvObtenu,
  resumeOptions,
  soumissionsEnvoyees,
  soumissionsQuiDorment,
  tauxConclusion90j,
  ventesSignees,
} from "./indicateurs";

// ── Partie PURE ─────────────────────────────────────────────────────────────────────────────────────────────────

export type SensIndicateur = "haut" | "bas";
export type UniteIndicateur = "nombre" | "minutes" | "pct" | "argent" | "jours" | "semaines";
export type BlocSemaine = "leads" | "vente" | "argent";

export const CLES_INDICATEURS = [
  "leadsValides", "delaiAppel", "appelesCinqMin", "tauxRdv", "rdvManques",
  "delaiVisiteSoumission", "soumissionsEnvoyees", "soumissionsEnvoyeesMontant", "deuxOptions", "ventesSignees", "ticketMoyen", "tauxConclusion90j", "soumissionsQuiDorment",
  "coutParContrat90j", "carnet", "carnetSemaines", "comptesClients30j", "margePrevue",
] as const;
export type CleIndicateur = (typeof CLES_INDICATEURS)[number];

export interface DefinitionIndicateur {
  cle: CleIndicateur;
  bloc: BlocSemaine;
  libelle: string;
  unite: UniteIndicateur;
  /** haut = plus c'est haut, mieux c'est. */
  sens: SensIndicateur;
  /** Valeur d'aujourd'hui (pas de la semaine), sans moyenne ni tendance. */
  instantane?: boolean;
  /** Fenêtre glissante calculée pour la semaine choisie seulement (pas de moyenne). */
  semaineSeulement?: boolean;
  /** Définition (L7-01), montrée en info-bulle et à Claude. */
  definition: string;
}

export const INDICATEURS_SEMAINE: readonly DefinitionIndicateur[] = [
  { cle: "leadsValides", bloc: "leads", libelle: "Leads valides", unite: "nombre", sens: "haut", definition: "Leads créés dans la semaine, hors archivés, bidon et prospection (permis, registre RBQ)." },
  { cle: "delaiAppel", bloc: "leads", libelle: "Délai médian du 1er appel", unite: "minutes", sens: "bas", definition: "Médiane des minutes OUVRABLES (8 h – 20 h, heure de Québec) entre l'arrivée du lead et le premier appel ; leads sans appel après 48 h comptés à part (« jamais appelés ») ; porte-à-porte exclu." },
  { cle: "appelesCinqMin", bloc: "leads", libelle: "% appelés en 5 min", unite: "pct", sens: "haut", definition: "Leads appelés en 5 minutes ouvrables ou moins ÷ leads valides de la semaine hors porte-à-porte." },
  { cle: "tauxRdv", bloc: "leads", libelle: "Taux de prise de RDV", unite: "pct", sens: "haut", definition: "Leads valides de la semaine qui ont obtenu un RDV (historique « RDV booké », étape au-delà ou rendez-vous non annulé) ÷ leads valides." },
  { cle: "rdvManques", bloc: "leads", libelle: "RDV manqués", unite: "pct", sens: "bas", definition: "Rendez-vous de la semaine en « client absent » ÷ rendez-vous de la semaine non annulés." },
  { cle: "delaiVisiteSoumission", bloc: "vente", libelle: "Délai visite → soumission", unite: "jours", sens: "bas", definition: "Médiane, en jours, entre la fin de la visite et le premier envoi, pour les soumissions envoyées pour la première fois dans la semaine." },
  { cle: "soumissionsEnvoyees", bloc: "vente", libelle: "Soumissions envoyées", unite: "nombre", sens: "haut", definition: "Soumissions envoyées pour la première fois dans la semaine (brouillons annulés exclus)." },
  { cle: "soumissionsEnvoyeesMontant", bloc: "vente", libelle: "Soumissions envoyées ($ HT)", unite: "argent", sens: "haut", definition: "Somme des sous-totaux HT des soumissions envoyées dans la semaine ; fourchette min – max pour les soumissions à options." },
  { cle: "deuxOptions", bloc: "vente", libelle: "% à 2 options ou plus", unite: "pct", sens: "haut", definition: "Soumissions envoyées dans la semaine qui donnent au moins 2 choix au client ÷ soumissions envoyées." },
  { cle: "ventesSignees", bloc: "vente", libelle: "Ventes signées ($ HT)", unite: "argent", sens: "haut", definition: "Sous-totaux HT des soumissions signées dans la semaine + avenants signés dans la semaine." },
  { cle: "ticketMoyen", bloc: "vente", libelle: "Ticket moyen ($ HT)", unite: "argent", sens: "haut", definition: "Sous-totaux HT signés dans la semaine ÷ nombre de soumissions signées (avenants exclus)." },
  { cle: "tauxConclusion90j", bloc: "vente", libelle: "Taux de conclusion (90 j)", unite: "pct", sens: "haut", definition: "Soumissions signées ÷ (signées + refusées + expirées), décisions prises dans les 90 jours qui finissent à la fin de la semaine." },
  { cle: "soumissionsQuiDorment", bloc: "vente", libelle: "Soumissions qui dorment", unite: "nombre", sens: "bas", instantane: true, definition: "Aujourd'hui : soumissions envoyées, non signées, depuis 14 jours ou plus sans signe d'intérêt récent (motif « décision » des soumissions à signer)." },
  { cle: "coutParContrat90j", bloc: "argent", libelle: "Coût par contrat (90 j)", unite: "argent", sens: "bas", semaineSeulement: true, definition: "Dépense des 90 jours qui finissent à la fin de la semaine (pubs, leads achetés, commissions du porte-à-porte, dépenses saisies à la main) ÷ contrats signés des leads valides arrivés dans ces 90 jours." },
  { cle: "carnet", bloc: "argent", libelle: "Carnet de commandes ($ HT)", unite: "argent", sens: "haut", instantane: true, definition: "Aujourd'hui : Σ (sous-total signé + avenants acceptés − factures émises HT) des projets non terminés (ni terminés, ni annulés, ni archivés)." },
  { cle: "carnetSemaines", bloc: "argent", libelle: "Carnet (semaines)", unite: "semaines", sens: "haut", instantane: true, definition: "Carnet de commandes ÷ moyenne hebdomadaire des factures émises HT des 8 dernières semaines." },
  { cle: "comptesClients30j", bloc: "argent", libelle: "Comptes clients > 30 j", unite: "argent", sens: "bas", instantane: true, definition: "Aujourd'hui : soldes des factures envoyées échues depuis plus de 30 jours (même calcul que list_receivables)." },
  { cle: "margePrevue", bloc: "argent", libelle: "Marge prévue des ventes", unite: "pct", sens: "haut", definition: "(Σ sous-totaux − Σ coût prévu) ÷ Σ sous-totaux des soumissions signées dans la semaine dont le projet a un budget interne ; « n / N projets budgétés »." },
];

/** Lot 6 (WIP) pas encore livré : affichés « bientôt ». */
export const INDICATEURS_BIENTOT = ["Marge réelle des projets fermés", "Sur / sous-facturation des projets en cours"] as const;

/**
 * Q9 — cibles de départ (rapport 17 §13) : appel < 5 min, RDV 70 %, visite → soumission < 72 h (3 j), ≥ 50 % à 2 options,
 * carnet 6 à 8 semaines (6 = le minimum visé). Marquées « cible de départ » tant qu'un admin ne les a pas réglées.
 */
export const CIBLES_DEPART: Partial<Record<CleIndicateur, number>> = {
  delaiAppel: 5,
  tauxRdv: 70,
  delaiVisiteSoumission: 3,
  deuxOptions: 50,
  carnetSemaines: 6,
};

export const CLE_REGLAGE_CIBLES = "rendement:cibles";
export const cleReglageCorrection = (cleSemaine: string) => `rendement:correction:${cleSemaine}`;
export const LONGUEUR_MAX_CORRECTION = 280;

export interface Cible {
  valeur: number | null;
  /** Cible de départ (jamais réglée par un admin). */
  depart: boolean;
}

/** Cibles en vigueur : réglage de l'organisation (JSON) par-dessus les cibles de départ ; une valeur null retire la cible. */
export function lireCibles(json: string | null | undefined): Record<CleIndicateur, Cible> {
  let reglees: Record<string, unknown> = {};
  try {
    const o = json ? JSON.parse(json) : {};
    if (o && typeof o === "object" && !Array.isArray(o)) reglees = o as Record<string, unknown>;
  } catch {
    reglees = {};
  }
  const res = {} as Record<CleIndicateur, Cible>;
  for (const cle of CLES_INDICATEURS) {
    if (cle in reglees) {
      const v = reglees[cle];
      res[cle] = { valeur: typeof v === "number" && Number.isFinite(v) ? v : null, depart: false };
    } else res[cle] = { valeur: CIBLES_DEPART[cle] ?? null, depart: CIBLES_DEPART[cle] != null };
  }
  return res;
}

/**
 * Valide des cibles reçues (écran ou Claude) : indicateurs connus seulement, nombre ≥ 0 (≤ 100 pour un %), ou null
 * (= pas de cible). Retourne l'objet à fusionner dans le réglage.
 */
export function validerCibles(entree: unknown): { ok: true; cibles: Partial<Record<CleIndicateur, number | null>> } | { ok: false; error: string } {
  if (!entree || typeof entree !== "object" || Array.isArray(entree)) return { ok: false, error: "Cibles attendues : { indicateur: nombre ou null }." };
  const cibles: Partial<Record<CleIndicateur, number | null>> = {};
  for (const [k, v] of Object.entries(entree as Record<string, unknown>)) {
    const def = INDICATEURS_SEMAINE.find((d) => d.cle === k);
    if (!def) return { ok: false, error: `Indicateur inconnu : ${k}.` };
    if (v === null || v === "") {
      cibles[def.cle] = null;
      continue;
    }
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(",", ".").replace(/\s|\$|%/g, "")) : NaN;
    if (!Number.isFinite(n) || n < 0) return { ok: false, error: `Cible invalide pour « ${def.libelle} » (nombre positif).` };
    if (def.unite === "pct" && n > 100) return { ok: false, error: `Cible invalide pour « ${def.libelle} » (0 à 100 %).` };
    cibles[def.cle] = Math.round(n * 100) / 100;
  }
  return { ok: true, cibles };
}

/** Fusion d'un réglage existant (JSON) et de nouvelles cibles ; retourne le JSON à écrire. */
export function fusionnerCibles(json: string | null | undefined, nouvelles: Partial<Record<CleIndicateur, number | null>>): string {
  let avant: Record<string, unknown> = {};
  try {
    const o = json ? JSON.parse(json) : {};
    if (o && typeof o === "object" && !Array.isArray(o)) avant = o as Record<string, unknown>;
  } catch {
    avant = {};
  }
  return JSON.stringify({ ...avant, ...nouvelles });
}

/** Clé ISO de la semaine qui commence le lundi `jourLundi` (AAAA-MM-JJ) : « AAAA-Www » (année du jeudi). */
export function cleSemaine(jourLundi: string): string {
  const jeudi = decalerJour(jourLundi, 3);
  const annee = Number(jeudi.slice(0, 4));
  const jourDeLAnnee = Math.round((Date.parse(`${jeudi}T00:00:00Z`) - Date.UTC(annee, 0, 1)) / 86_400_000) + 1;
  return `${annee}-W${String(Math.floor((jourDeLAnnee - 1) / 7) + 1).padStart(2, "0")}`;
}

/** Une clé « AAAA-Www » valide ? */
export const estCleSemaine = (s: string): boolean => /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/.test(s);

/** Décalage de l'URL (`?s=-2`) : entier ≤ 0, au plus 2 ans en arrière ; défaut -1 (semaine précédente complète). */
export function lireDecalage(v: unknown): number {
  const s = Array.isArray(v) ? v[0] : v;
  const n = typeof s === "number" ? s : typeof s === "string" && s.trim() ? Number(s) : NaN;
  if (!Number.isFinite(n)) return -1;
  return Math.max(-104, Math.min(0, Math.trunc(n)));
}

/** La semaine choisie (décalage) et les 4 précédentes, la plus récente d'abord. */
export function cinqSemaines(maintenant: Date, decalage: number): PeriodeRendement[] {
  return [0, 1, 2, 3, 4].map((i) => semaine(maintenant, decalage - i));
}

/** « Semaine du 7 déc. 2026 ». */
export function libelleSemaine(p: Pick<PeriodeRendement, "jourDebut">): string {
  const f = new Intl.DateTimeFormat("fr-CA", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(new Date(`${p.jourDebut}T12:00:00Z`));
  return `Semaine du ${f}`;
}

/** Moyenne des semaines qui ont une valeur (null = trou : aucune donnée cette semaine-là) ; null si aucune. */
export function moyenneSemaines(valeurs: (number | null | undefined)[]): number | null {
  const v = valeurs.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  if (!v.length) return null;
  return Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100;
}

export type Tendance = "mieux" | "moins bien" | "pareil";

/** Tendance de la semaine vs la moyenne des 4 d'avant, selon le sens de l'indicateur (écart ≤ 2 % = pareil). */
export function tendance(valeur: number | null, reference: number | null, sens: SensIndicateur): Tendance | null {
  if (valeur == null || reference == null) return null;
  const tolerance = Math.max(Math.abs(reference) * 0.02, 1e-9);
  if (Math.abs(valeur - reference) <= tolerance) return "pareil";
  return (valeur > reference) === (sens === "haut") ? "mieux" : "moins bien";
}

/** Cible atteinte ? (haut : ≥ cible ; bas : ≤ cible) ; null sans valeur ou sans cible. */
export function cibleAtteinte(valeur: number | null, cible: number | null, sens: SensIndicateur): boolean | null {
  if (valeur == null || cible == null) return null;
  return sens === "haut" ? valeur >= cible : valeur <= cible;
}

const nf = (max: number) => new Intl.NumberFormat("fr-CA", { maximumFractionDigits: max, minimumFractionDigits: 0 });

/** Mise en forme d'une valeur selon son unité (« — » sans valeur). */
export function formater(v: number | null | undefined, unite: UniteIndicateur): string {
  if (v == null || !Number.isFinite(v)) return "—";
  switch (unite) {
    case "nombre": return nf(1).format(v);
    case "minutes": return `${nf(1).format(v)} min`;
    case "pct": return `${nf(1).format(v)} %`;
    case "argent": return `${nf(0).format(Math.round(v))} $`;
    case "jours": return `${nf(1).format(v)} j`;
    case "semaines": return `${nf(1).format(v)} sem.`;
  }
}

/** Texte d'une cible : « ≥ 70 % » (haut) ou « ≤ 5 min » (bas). */
export function texteCible(c: number | null, def: Pick<DefinitionIndicateur, "unite" | "sens">): string {
  if (c == null) return "—";
  return `${def.sens === "haut" ? "≥" : "≤"} ${formater(c, def.unite)}`;
}

export interface Cellule {
  valeur: number | null;
  texte: string;
  /** Précision (ex. « 3 jamais appelés », « fourchette … »). */
  detail?: string;
}

const cellule = (valeur: number | null, unite: UniteIndicateur, detail?: string): Cellule => ({ valeur, texte: formater(valeur, unite), ...(detail ? { detail } : {}) });
/** Taux : « 2 / 3 » sous 5 éléments (afficherTaux), la valeur numérique restant le % pour la moyenne. */
const celluleTaux = (n: number, base: number, detail?: string): Cellule => ({ valeur: tauxPct(n, base), texte: afficherTaux(n, base), ...(detail ? { detail } : {}) });

export interface LigneSemaine {
  cle: CleIndicateur;
  libelle: string;
  unite: UniteIndicateur;
  sens: SensIndicateur;
  definition: string;
  instantane: boolean;
  semaineSeulement: boolean;
  /** Cette semaine (ou aujourd'hui pour un indicateur instantané). */
  semaine: Cellule;
  /** Valeurs des 4 semaines d'avant, la plus récente d'abord (null = trou). */
  precedentes: (number | null)[];
  moyenne: Cellule;
  cible: Cible & { texte: string };
  atteinte: boolean | null;
  tendance: Tendance | null;
}

/** Assemble une ligne : `cellules[0]` = semaine choisie, 1 à 4 = semaines d'avant (code pur). */
export function ligneSemaine(def: DefinitionIndicateur, cellules: Cellule[], cible: Cible): LigneSemaine {
  const sem = cellules[0] ?? cellule(null, def.unite);
  const precedentes = def.instantane || def.semaineSeulement ? [] : cellules.slice(1, 5).map((c) => c.valeur);
  const moy = def.instantane || def.semaineSeulement ? null : moyenneSemaines(precedentes);
  return {
    cle: def.cle,
    libelle: def.libelle,
    unite: def.unite,
    sens: def.sens,
    definition: def.definition,
    instantane: !!def.instantane,
    semaineSeulement: !!def.semaineSeulement,
    semaine: sem,
    precedentes,
    moyenne: cellule(moy, def.unite),
    cible: { ...cible, texte: texteCible(cible.valeur, def) },
    atteinte: cibleAtteinte(sem.valeur, cible.valeur, def.sens),
    tendance: tendance(sem.valeur, moy, def.sens),
  };
}

// ── LECTURE ─────────────────────────────────────────────────────────────────────────────────────────────────────

const JOUR = 86_400_000;

export interface SemaineRendement {
  semaine: { cle: string; libelle: string; jourDebut: string; jourFin: string; decalage: number; enCours: boolean };
  /** Les 4 semaines de la moyenne, la plus récente d'abord. */
  precedentes: { cle: string; libelle: string }[];
  blocs: { leads: LigneSemaine[]; vente: LigneSemaine[]; argent: LigneSemaine[] | null };
  /** Lot 6 pas encore livré (null sans le bloc Argent). */
  bientot: string[] | null;
  correction: string | null;
  notes: string[];
}

/**
 * Les 5 semaines (choisie + 4 précédentes) en une passe. `decalage` : 0 = semaine en cours, -1 = semaine précédente
 * complète (défaut). `avecArgent` : bloc Argent (rôles finance, `canEditFinance`). Lectures par prismaPourOrg de
 * `organizationId` seulement.
 */
export async function lireSemaine(organizationId: string, o: { decalage?: number; avecArgent: boolean; maintenant?: Date }): Promise<SemaineRendement> {
  const maintenant = o.maintenant ?? new Date();
  const decalage = lireDecalage(o.decalage ?? -1);
  const db = prismaPourOrg(prisma, organizationId);
  const reglages = reglagesDe(organizationId);
  const sems = cinqSemaines(maintenant, decalage);
  const choisie = sems[0];
  const debut = sems[4].debut;
  const fin = choisie.fin;
  const debut90 = new Date(sems[4].fin.getTime() - 90 * JOUR);
  const cle = cleSemaine(choisie.jourDebut);

  const [leadsBruts, rdvs, quotes, avenants, aSigner, ciblesJson, correction] = await Promise.all([
    db.lead.findMany({
      where: { AND: [PAS_PROSPECTION, { createdAt: { gte: debut, lt: fin } }] },
      select: {
        id: true, createdAt: true, source: true, metaLeadId: true, qualificationData: true, archivedAt: true, title: true, description: true, details: true, phone: true,
        premierAppelLe: true, premierContactLe: true, stage: true, rdvAt: true,
        metaCapiLogs: { select: { eventName: true } },
        appointments: { where: { statut: { not: "ANNULE" } }, select: { id: true }, take: 1 },
        etapesHistorique: { where: { a: "RDV_BOOKE" }, select: { id: true }, take: 1 },
      },
    }),
    db.appointment.findMany({ where: { dateHeure: { gte: debut, lt: fin } }, select: { dateHeure: true, statut: true } }),
    db.quote.findMany({
      where: {
        OR: [
          { premierEnvoiLe: { gte: debut, lt: fin } },
          { signedAt: { gte: debut90, lt: fin } },
          { status: { in: ["REFUSE", "EXPIRE"] }, updatedAt: { gte: debut90 } },
        ],
      },
      select: {
        id: true, status: true, sousTotal: true, premierEnvoiLe: true, brouillonAnnuleLe: true, signedAt: true, updatedAt: true, dateValidite: true,
        lead: { select: { rdvAt: true, appointments: { select: { dateHeure: true, dureeMin: true, statut: true } } } },
        lignes: { select: { id: true, description: true, montant: true, role: true, groupe: true, requiert: true, parDefaut: true }, orderBy: { ordre: "asc" } },
        project: { select: { budget: true, _count: { select: { budgetItems: true } } } },
      },
    }),
    db.changeOrder.findMany({ where: { signedAt: { gte: debut, lt: fin } }, select: { signedAt: true, montant: true } }),
    avecOrganisation(organizationId, () => soumissionsASigner(maintenant)),
    reglages.lire(CLE_REGLAGE_CIBLES),
    reglages.lire(cleReglageCorrection(cle)),
  ]);
  const cibles = lireCibles(ciblesJson);

  // Leads valides, chacun avec sa source (seulement pour exclure le porte-à-porte des délais d'appel).
  const leads = leadsBruts
    .filter((l) => estLeadValide({ archivedAt: archiveCompte(l.stage, l.archivedAt), prospection: false, titre: l.title, description: l.description, details: l.details, telephone: l.phone }))
    .map((l) => {
      const q = (l.qualificationData ?? {}) as Record<string, unknown>;
      const metaLeadgen = !!l.metaLeadId || typeof q.meta_leadgen_id === "string";
      return {
        ...l,
        sourceR: sourceRendement({ source: l.source, metaLeadgen, canalSite: null, clientRepete: false }),
        rdv: rdvObtenu({ stage: l.stage, rdvAt: l.rdvAt, evenements: l.metaCapiLogs.map((e) => e.eventName), aEuRdvBooke: l.etapesHistorique.length > 0, rdvNonAnnule: l.appointments.length > 0 }),
      };
    });

  const q2 = quotes.map((q) => {
    const sousTotal = Number(q.sousTotal);
    const opts = q.lignes.length
      ? resumeOptions(q.lignes.map((l) => ({ id: l.id, description: l.description, montant: Number(l.montant), role: l.role, groupe: l.groupe, requiert: l.requiert, parDefaut: l.parDefaut })))
      : null;
    const finVisite = q.lead && q.premierEnvoiLe ? finDeVisite(q.lead.appointments, q.lead.rdvAt, q.premierEnvoiLe) : null;
    return {
      status: String(q.status),
      sousTotal,
      premierEnvoiLe: q.premierEnvoiLe,
      brouillonAnnuleLe: q.brouillonAnnuleLe,
      signedAt: q.signedAt,
      decideLe: q.status === "EXPIRE" ? (q.dateValidite ?? q.updatedAt) : q.updatedAt,
      delaiJours: delaiVisiteSoumissionJours(finVisite, q.premierEnvoiLe),
      min: opts && !opts.deuxChoixOuPlus ? null : opts?.min ?? null,
      max: opts && !opts.deuxChoixOuPlus ? null : opts?.max ?? null,
      deuxChoixOuPlus: !!opts?.deuxChoixOuPlus,
      coutPrevu: q.project && q.project._count.budgetItems > 0 && q.project.budget != null ? Number(q.project.budget) : null,
    };
  });
  const av = avenants.map((a) => ({ signeLe: a.signedAt, montant: Number(a.montant) }));

  // Une cellule par semaine (0 = choisie), pour chaque indicateur d'activité.
  const parSemaine = sems.map((p) => {
    const deLaSemaine = leads.filter((l) => l.createdAt >= p.debut && l.createdAt < p.fin);
    const d = delaisPremierContact(deLaSemaine.map((l) => ({ source: l.sourceR, createdAt: l.createdAt, premierAppelLe: l.premierAppelLe, premierContactLe: l.premierContactLe })), maintenant);
    const m = rdvManques(rdvs, p);
    const v = delaiVisiteSoumission(q2, p);
    const env = soumissionsEnvoyees(q2, p);
    const vs = ventesSignees(q2, av, p);
    const tc = tauxConclusion90j(q2, p);
    const signees = q2.filter((q) => q.signedAt && q.signedAt >= p.debut && q.signedAt < p.fin);
    const mp = margePrevue(signees);
    const rdvObtenus = deLaSemaine.filter((l) => l.rdv).length;
    const c: Partial<Record<CleIndicateur, Cellule>> = {
      leadsValides: cellule(deLaSemaine.length, "nombre"),
      delaiAppel: cellule(d.medianeAppelMin, "minutes", [d.jamaisAppeles ? `${d.jamaisAppeles} jamais appelé${d.jamaisAppeles > 1 ? "s" : ""}` : "", d.medianeContactMin != null ? `1er contact (tout canal) : ${formater(d.medianeContactMin, "minutes")}` : ""].filter(Boolean).join(" · ") || undefined),
      appelesCinqMin: celluleTaux(d.appelesDansLeDelai, d.base),
      tauxRdv: celluleTaux(rdvObtenus, deLaSemaine.length),
      rdvManques: celluleTaux(m.manques, m.base),
      delaiVisiteSoumission: cellule(v.medianeJours, "jours", v.n ? `${v.n} soumission${v.n > 1 ? "s" : ""}` : undefined),
      soumissionsEnvoyees: cellule(env.nombre, "nombre"),
      soumissionsEnvoyeesMontant: cellule(env.total, "argent", env.min !== env.max ? `fourchette ${formater(env.min, "argent")} – ${formater(env.max, "argent")}` : undefined),
      deuxOptions: celluleTaux(env.deuxOptionsOuPlus, env.nombre),
      ventesSignees: cellule(vs.total, "argent", [vs.nombre ? `${vs.nombre} soumission${vs.nombre > 1 ? "s" : ""}` : "", vs.avenants ? `dont avenants ${formater(vs.avenants, "argent")}` : ""].filter(Boolean).join(" · ") || undefined),
      ticketMoyen: cellule(vs.ticketMoyen, "argent"),
      tauxConclusion90j: celluleTaux(tc.signees, tc.decidees),
      margePrevue: cellule(mp.pct, "pct", mp.total ? `${mp.budgetes} / ${mp.total} projet${mp.total > 1 ? "s" : ""} budgété${mp.budgetes > 1 ? "s" : ""}` : undefined),
    };
    return c;
  });

  // Instantanés (aujourd'hui).
  const dormantes = aSigner.length ? await db.quote.findMany({ where: { id: { in: aSigner.map((s) => s.quoteId) } }, select: { id: true, sousTotal: true } }) : [];
  const stDe = new Map(dormantes.map((q) => [q.id, Number(q.sousTotal)]));
  const dort = soumissionsQuiDorment(
    aSigner.map((s) => ({ status: "ENVOYE", signedAt: null, envoyeeLe: s.envoyeeLe ? new Date(s.envoyeeLe) : null, vues: s.vues, derniereVue: s.derniereVue ? new Date(s.derniereVue) : null, sousTotal: stDe.get(s.quoteId) ?? 0 })),
    maintenant,
  );
  const instant: Partial<Record<CleIndicateur, Cellule>> = {
    soumissionsQuiDorment: cellule(dort.nombre, "nombre", dort.nombre ? `${formater(dort.total, "argent")} HT` : undefined),
  };

  const notes = [
    "Mode activité : on compte ce qui est ARRIVÉ dans la semaine (lundi 0 h → lundi 0 h, heure de Québec). Montants hors taxes.",
    "Moyenne 4 sem. : moyenne des 4 semaines d'avant qui ont une valeur (une semaine sans donnée n'entre pas dans la moyenne).",
    "Indicateurs « aujourd'hui » : valeur du moment, sans moyenne ni tendance.",
  ];

  if (o.avecArgent) {
    const [projets, factures8, factures, cout90] = await Promise.all([
      db.project.findMany({
        where: { status: { notIn: ["TERMINE", "ANNULE"] }, archivedAt: null },
        select: {
          quotes: { where: { signedAt: { not: null } }, select: { sousTotal: true } },
          changeOrders: { where: { status: "ACCEPTE" }, select: { montant: true } },
          invoices: { where: { statut: { notIn: ["BROUILLON", "ANNULEE"] } }, select: { sousTotal: true } },
        },
      }),
      db.invoice.aggregate({ _sum: { sousTotal: true }, where: { statut: { notIn: ["BROUILLON", "ANNULEE"] }, date: { gte: new Date(maintenant.getTime() - 56 * JOUR), lt: maintenant } } }),
      db.invoice.findMany({
        where: { statut: { in: ["ENVOYEE", "EN_RETARD"] } },
        select: { statut: true, total: true, date: true, dateEcheance: true, payments: { where: { sens: "RECU" }, select: { montant: true } } },
      }),
      coutParContrat90j(db, choisie),
    ]);
    const carnet = carnetCommandes(projets.map((p) => ({
      termine: false,
      sousTotalSigne: p.quotes.reduce((t, q) => t + Number(q.sousTotal), 0),
      avenantsAcceptes: p.changeOrders.reduce((t, c) => t + Number(c.montant), 0),
      facturesHt: p.invoices.reduce((t, i) => t + Number(i.sousTotal), 0),
    })));
    const facture8 = Number(factures8._sum.sousTotal ?? 0);
    const cc = comptesClientsEnRetard(
      factures.map((f) => ({ statut: String(f.statut), total: Number(f.total), paye: f.payments.reduce((t, p) => t + Number(p.montant), 0), date: f.date, dateEcheance: f.dateEcheance })),
      aujourdhuiQuebec(maintenant),
    );
    instant.carnet = cellule(carnet, "argent", `${projets.length} projet${projets.length > 1 ? "s" : ""} non terminé${projets.length > 1 ? "s" : ""}`);
    instant.carnetSemaines = cellule(carnetSemaines(carnet, facture8), "semaines", `facturé (8 sem.) : ${formater(facture8, "argent")} HT`);
    instant.comptesClients30j = cellule(cc.total, "argent", cc.nombre ? `${cc.nombre} facture${cc.nombre > 1 ? "s" : ""} (taxes comprises)` : undefined);
    parSemaine[0].coutParContrat90j = cellule(cout90.coutParContrat, "argent", cout90.coutParContrat == null ? (cout90.depense ? `${cout90.contrats} contrat · dépense ${formater(cout90.depense, "argent")}` : "dépense inconnue") : `${cout90.contrats} contrat${cout90.contrats > 1 ? "s" : ""} · dépense ${formater(cout90.depense, "argent")}`);
    notes.push("Coût par contrat (90 j) : fenêtre glissante de la semaine choisie seulement (pas de moyenne)..");
  }

  const ligneDe = (def: DefinitionIndicateur): LigneSemaine => {
    const cellules = def.instantane ? [instant[def.cle] ?? cellule(null, def.unite)] : parSemaine.map((c) => c[def.cle] ?? cellule(null, def.unite));
    return ligneSemaine(def, cellules, cibles[def.cle]);
  };
  const bloc = (b: BlocSemaine) => INDICATEURS_SEMAINE.filter((d) => d.bloc === b).map(ligneDe);

  return {
    semaine: { cle, libelle: libelleSemaine(choisie), jourDebut: choisie.jourDebut, jourFin: choisie.jourFin, decalage, enCours: choisie.fin > maintenant },
    precedentes: sems.slice(1).map((p) => ({ cle: cleSemaine(p.jourDebut), libelle: libelleSemaine(p) })),
    blocs: { leads: bloc("leads"), vente: bloc("vente"), argent: o.avecArgent ? bloc("argent") : null },
    bientot: o.avecArgent ? [...INDICATEURS_BIENTOT] : null,
    correction: correction?.trim() || null,
    notes,
  };
}

/**
 * Coût par contrat des 90 jours de Québec qui finissent le dernier jour de la semaine (mode cohorte, L7-01) : leads
 * et dépenses lus par `cohorte` de lecture.ts (la lecture de l'onglet Sources), leads VALIDES,
 * contrats = soumissions signées (cohorteParSource, ligne Total).
 */
async function coutParContrat90j(db: PrismaClient, choisie: PeriodeRendement): Promise<{ coutParContrat: number | null; contrats: number; depense: number }> {
  // Même lecture que l'onglet Sources (dépenses saisies à la main et archivage automatique compris) : un seul chiffre.
  const c = await cohorte(db, periodeDeJours(choisie.jourFin, 90));
  const t = cohorteParSource(c.leads, c.depenses).total;
  return { coutParContrat: t.coutParContrat, contrats: t.contrats, depense: t.depense ?? 0 };
}
