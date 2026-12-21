/**
 * Tableau de bord « Ma journée » (2026-12-02) — règles pures, sans base de données.
 *
 *  - Fiches qui TRAÎNENT : une fiche (lead ouvert) traîne quand elle reste trop longtemps dans son étape.
 *    Temps dans l'étape = depuis le dernier changement d'étape (LeadEtapeChangement, réel depuis le 2026-12-02),
 *    sinon depuis la dernière activité de la fiche, sinon depuis sa création.
 *  - AVIS : tâches créées par le système (createdById null, origine null). Les « informatifs » (RDV confirmé, courriel
 *    reçu…) ne demandent rien ; les autres (réponse à traiter, reprise humaine…) vont dans la liste « Maintenant ».
 */
import type { LeadStage } from "@prisma/client";
import { SEUIL_PREMIER_APPEL_MIN, minutesOuvrables } from "@/lib/rendement/heures-ouvrables";
import { SEUIL_VISITE_SOUMISSION_H, finDeVisite, joursDepuisVisite, visiteEnRetard, type RdvPourVisite } from "@/lib/rendement/delais";

const JOUR = 86_400_000;

/** Étapes ouvertes affichées par le compteur, dans l'ordre du parcours. */
export const ETAPES_COMPTEUR: LeadStage[] = [
  "NOUVEAU",
  "CONTACTE",
  "APPEL_SANS_REPONSE",
  "A_RELANCER",
  "RDV_BOOKE",
  "SOUMISSION_A_FAIRE",
  "PROPOSITION_3D",
  "CORRECTION_SOUMISSION",
  "SOUMISSION",
  "EN_ATTENTE",
  "PAS_SUR",
  "PLUS_TARD",
];

export const LIBELLE_ETAPE: Partial<Record<LeadStage, string>> = {
  NOUVEAU: "Nouveau",
  CONTACTE: "Contacté",
  APPEL_SANS_REPONSE: "Appelé, pas répondu",
  A_RELANCER: "À relancer",
  RDV_BOOKE: "RDV booké",
  SOUMISSION_A_FAIRE: "Soumission à faire",
  PROPOSITION_3D: "Proposition 3D",
  CORRECTION_SOUMISSION: "Correction soumission",
  SOUMISSION: "Soumission envoyée",
  EN_ATTENTE: "En attente",
  PAS_SUR: "Pas sûr",
  PLUS_TARD: "Plus tard",
};

/**
 * Délais (jours) au-delà desquels une fiche traîne. RDV_BOOKE / PAS_SUR / PLUS_TARD : règle par date (voir `traine`).
 * SOUMISSION_A_FAIRE (L4-09) : compté depuis la FIN DE LA VISITE quand elle est connue ; 72 h par défaut
 * (lib/rendement/delais.ts, question Q1 de l'admin non tranchée ; avant : 5 j depuis l'entrée dans la colonne), réglable ici.
 */
export const SEUILS_DEFAUT: Partial<Record<LeadStage, number>> = {
  NOUVEAU: 1,
  CONTACTE: 3,
  APPEL_SANS_REPONSE: 3,
  A_RELANCER: 1,
  SOUMISSION_A_FAIRE: SEUIL_VISITE_SOUMISSION_H / 24,
  PROPOSITION_3D: 5,
  CORRECTION_SOUMISSION: 3,
  SOUMISSION: 14,
  EN_ATTENTE: 14,
};
export const CLE_REGLAGE_SEUILS = "tableau-bord:seuils";

export interface FicheEtape {
  stage: LeadStage;
  /** Début du temps dans l'étape (changement d'étape, dernière activité ou création). */
  depuis: Date;
  rdvAt: Date | null;
  /** PAS_SUR / PLUS_TARD : échéance de la tâche « Recontacter » ouverte (null = aucune). */
  rappelLe: Date | null;
  /** SOUMISSION_A_FAIRE (L4-09) : fin de la visite (finDeVisite) ; le délai compte alors depuis elle. */
  finVisite?: Date | null;
}

/** Début du temps passé dans l'étape. */
export function debutEtape(changementLe: Date | null, derniereActivite: Date | null, creeLe: Date): Date {
  if (changementLe) return changementLe;
  if (derniereActivite && derniereActivite > creeLe) return derniereActivite;
  return creeLe;
}

export function joursDepuis(d: Date, maintenant = new Date()): number {
  return Math.max(0, Math.floor((maintenant.getTime() - d.getTime()) / JOUR));
}

/** Raison pour laquelle la fiche traîne (texte court), ou null si elle est dans les temps. */
export function traine(f: FicheEtape, maintenant = new Date(), seuils: Partial<Record<LeadStage, number>> = SEUILS_DEFAUT): string | null {
  if (f.stage === "RDV_BOOKE") {
    if (!f.rdvAt) return "RDV sans date";
    return f.rdvAt.getTime() < maintenant.getTime() - JOUR / 2 ? `RDV passé depuis ${joursDepuis(f.rdvAt, maintenant)} j` : null;
  }
  if (f.stage === "PAS_SUR" || f.stage === "PLUS_TARD") {
    if (!f.rappelLe) return "aucune date de rappel";
    return f.rappelLe.getTime() < maintenant.getTime() ? `rappel dû depuis ${joursDepuis(f.rappelLe, maintenant)} j` : null;
  }
  const seuil = seuils[f.stage];
  if (seuil == null) return null;
  if (f.stage === "SOUMISSION_A_FAIRE" && f.finVisite) {
    const jv = joursDepuis(f.finVisite, maintenant);
    return visiteEnRetard(f.finVisite, null, maintenant, seuil * 24) ? `visite il y a ${jv} j` : null;
  }
  const j = joursDepuis(f.depuis, maintenant);
  return j >= seuil ? `${j} j dans l'étape` : null;
}

/** Lit les seuils réglés (JSON { ETAPE: jours }) par-dessus ceux par défaut ; valeur illisible = ignorée. */
export function lireSeuils(brut: string | null | undefined): Partial<Record<LeadStage, number>> {
  const s: Partial<Record<LeadStage, number>> = { ...SEUILS_DEFAUT };
  if (!brut) return s;
  try {
    const o = JSON.parse(brut) as Record<string, unknown>;
    for (const [k, v] of Object.entries(o)) {
      if (k in SEUILS_DEFAUT && typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 365) s[k as LeadStage] = Math.round(v);
    }
  } catch {
    /* réglage illisible : valeurs par défaut */
  }
  return s;
}

// ── Avis (tâches créées par le système) ──────────────────────────────────────

/** Préfixes des avis purement informatifs (rien à faire, se ferment seuls après 3 jours). */
export const PREFIXES_INFO = ["✅", "📅", "🔁", "🎉", "📣", "🧮", "📎"];
/** Tâches de rappel gérées par les étapes (lib/leads/etapes.ts) : jamais fermées par le ménage. */
export const PREFIXE_RAPPEL = "📞";
/** Marque posée sur un avis fermé par le ménage (pour le distinguer et pouvoir le rouvrir). */
export const ORIGINE_AVIS_FERME = "AVIS_FERME";

export function estAvisInfo(titre: string): boolean {
  return PREFIXES_INFO.some((p) => titre.startsWith(p));
}

export interface AvisOuvert {
  titre: string;
  createdAt: Date;
  echeance: Date | null;
  /** Le lead relié a changé d'étape APRÈS la création de l'avis, ou est fermé (gagné, perdu, fini). */
  leadAvance: boolean;
}

/** L'avis doit-il être fermé par le ménage ? (raison courte, ou null) */
export function avisAFermer(a: AvisOuvert, maintenant = new Date()): string | null {
  if (a.titre.startsWith(PREFIXE_RAPPEL)) return null;
  if (a.echeance && a.echeance.getTime() > maintenant.getTime()) return null;
  const age = maintenant.getTime() - a.createdAt.getTime();
  if (a.leadAvance) return "lead avancé";
  if (estAvisInfo(a.titre) && age > 3 * JOUR) return "information de plus de 3 jours";
  if (age > 7 * JOUR) return "plus de 7 jours";
  return null;
}

// ── Temps dans la colonne, sur le tableau des leads (2026-12-03) ──────────────────────────────────────────────────

/** gris = dans les temps ; orange = la moitié du délai est passée (ou rappel / RDV dans les 2 jours) ; rouge = la fiche traîne. */
export type NiveauEtape = "ok" | "bientot" | "retard";

export interface EtatEtape {
  /** Jours passés dans l'étape. */
  jours: number;
  /** null = étape sans délai (gagné, perdu, en cours, fini…) : pas de pastille. */
  niveau: NiveauEtape | null;
  /** Raison du retard (texte court), ou null. */
  raison: string | null;
  /** Plus grand = plus urgent (tri des cartes dans la colonne). */
  urgence: number;
}

const RANG_NIVEAU: Record<NiveauEtape, number> = { retard: 2, bientot: 1, ok: 0 };

export function etatEtape(f: FicheEtape, maintenant = new Date(), seuils: Partial<Record<LeadStage, number>> = SEUILS_DEFAUT): EtatEtape {
  const jours = joursDepuis(f.depuis, maintenant);
  const raison = traine(f, maintenant, seuils);
  let niveau: NiveauEtape | null = null;
  if (raison) niveau = "retard";
  else if (f.stage === "RDV_BOOKE" || f.stage === "PAS_SUR" || f.stage === "PLUS_TARD") {
    const le = f.stage === "RDV_BOOKE" ? f.rdvAt : f.rappelLe;
    niveau = le && le.getTime() - maintenant.getTime() < 2 * JOUR ? "bientot" : "ok";
  } else {
    const seuil = seuils[f.stage];
    if (seuil != null) niveau = seuil > 0 && jours >= seuil / 2 ? "bientot" : "ok";
  }
  const urgence = niveau ? RANG_NIVEAU[niveau] * 100_000 + jours : -1;
  return { jours, niveau, raison, urgence };
}

/** Ligne d'historique d'étape : de = null pour la création du lead ou le départ de l'historique (2026-12-02). */
export interface ChangementEtape { de: LeadStage | null; le: Date }

/**
 * Début du temps dans l'étape à partir de l'historique (LeadEtapeChangement), et s'il est estimé.
 *  - dernier changement réel, ou création du lead suivie dans l'historique → date exacte ;
 *  - sinon (lead plus vieux que l'historique) → estimé : dernière activité ou création, jamais plus tard que la ligne
 *    « départ de l'historique » (le lead était déjà dans cette étape à ce moment).
 */
export function debutEtapeHistorique(
  changements: ChangementEtape[],
  creeLe: Date,
  derniereActivite: Date | null,
): { depuis: Date; estime: boolean } {
  const dernier = [...changements].sort((a, b) => b.le.getTime() - a.le.getTime())[0];
  if (dernier && (dernier.de !== null || dernier.le.getTime() - creeLe.getTime() <= 5 * 60_000)) return { depuis: dernier.le, estime: false };
  const repli = debutEtape(null, derniereActivite, creeLe);
  return { depuis: dernier && dernier.le < repli ? dernier.le : repli, estime: true };
}

// ── Chronomètres (L4-08, L4-09) ──────────────────────────────────────────────────────────────────────────────────
// Calculs de délai : lib/rendement/heures-ouvrables.ts et lib/rendement/delais.ts (jamais un deuxième calcul ici).

/** Fenêtre de l'alerte « pas encore appelé » : un lead plus vieux n'est plus « nouveau » (le Bilan le montre déjà). */
export const FENETRE_ALERTE_APPEL_H = 24;
/** Au-delà, une visite sans soumission n'alerte plus (vieux dossiers : le Bilan les liste déjà en retard). */
export const FENETRE_ALERTE_VISITE_J = 14;

/** Sommes-nous dans les heures ouvrables (8 h – 20 h, heure de Québec) ? Rien n'alerte la nuit. */
export function dansHeuresOuvrables(maintenant: Date = new Date()): boolean {
  return minutesOuvrables(new Date(maintenant.getTime() - 60_000), maintenant) > 0;
}

export interface EntreeChronoAppel {
  stage: LeadStage;
  createdAt: Date;
  premierAppelLe: Date | null;
  source: string | null;
  /** Nombre d'Activity APPEL du lead (un appel noté avant L4-01 n'a pas posé premierAppelLe). */
  appels: number;
}

/** Délai du premier appel : en cours (« 3 min sans appel ») ou figé (« appelé en 4 min »), en minutes ouvrables. */
export interface ChronoAppel {
  minutes: number;
  /** Cible (5 min ouvrables) dépassée. */
  enRetard: boolean;
  /** Le lead a été appelé : délai figé. */
  fige: boolean;
}

/**
 * Chronomètre du premier appel, ou null quand il ne s'applique pas : porte-à-porte (le vendeur était devant la
 * personne), ou lead sans date de premier appel mais déjà avancé (étape au-delà de « Nouveau » ou appel déjà noté :
 * le rattrapage des premières fois n'a pas été lancé, ces leads ne sont pas « jamais appelés »).
 */
export function chronoPremierAppel(l: EntreeChronoAppel, maintenant: Date = new Date(), seuilMin: number = SEUIL_PREMIER_APPEL_MIN): ChronoAppel | null {
  if (l.source === "PORTE_A_PORTE") return null;
  if (l.premierAppelLe) {
    const m = minutesOuvrables(l.createdAt, l.premierAppelLe);
    return { minutes: Math.round(m), enRetard: m > seuilMin, fige: true };
  }
  if (l.stage !== "NOUVEAU" || l.appels > 0) return null;
  const m = minutesOuvrables(l.createdAt, maintenant);
  return { minutes: Math.floor(m), enRetard: m >= seuilMin, fige: false };
}

/** Faut-il sonner la cloche « nouveau lead pas encore appelé » (une seule fois par lead : voir lib/jobs/chronometres.ts) ? */
export function doitAlerterPremierAppel(l: EntreeChronoAppel, maintenant: Date = new Date(), seuilMin: number = SEUIL_PREMIER_APPEL_MIN): boolean {
  if (maintenant.getTime() - l.createdAt.getTime() > FENETRE_ALERTE_APPEL_H * 3_600_000) return false;
  const c = chronoPremierAppel(l, maintenant, seuilMin);
  return !!c && !c.fige && c.enRetard && dansHeuresOuvrables(maintenant);
}

export interface EntreeVisite {
  rdvs: RdvPourVisite[];
  rdvAt: Date | null;
  /** Une soumission du lead est envoyée (ou acceptée). */
  envoyee: boolean;
}

export interface EtatVisite {
  finVisite: Date | null;
  /** « Visite il y a N j » ; null sans visite passée. */
  jours: number | null;
  /** Visite passée depuis plus que le seuil sans soumission envoyée. */
  enRetard: boolean;
}

/** Chronomètre « visite → soumission envoyée » (L4-09). seuilJours = réglage SOUMISSION_A_FAIRE (défaut 3 j = 72 h). */
export function etatVisite(e: EntreeVisite, maintenant: Date = new Date(), seuilJours: number = SEUIL_VISITE_SOUMISSION_H / 24): EtatVisite {
  const finVisite = finDeVisite(e.rdvs, e.rdvAt, maintenant);
  return {
    finVisite,
    jours: joursDepuisVisite(finVisite, maintenant),
    enRetard: !e.envoyee && visiteEnRetard(finVisite, null, maintenant, seuilJours * 24),
  };
}

/** Faut-il sonner la cloche « soumission pas encore envoyée après la visite » (une seule fois par lead) ? */
export function doitAlerterVisite(e: EntreeVisite, maintenant: Date = new Date(), seuilJours: number = SEUIL_VISITE_SOUMISSION_H / 24): boolean {
  const v = etatVisite(e, maintenant, seuilJours);
  if (!v.enRetard || !v.finVisite) return false;
  if (maintenant.getTime() - v.finVisite.getTime() > FENETRE_ALERTE_VISITE_J * JOUR) return false;
  return dansHeuresOuvrables(maintenant);
}
