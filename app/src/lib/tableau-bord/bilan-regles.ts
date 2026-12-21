/**
 * Bilan du funnel (2026-12-08) — règles PURES, sans base de données (testées dans bilan-regles.test.ts).
 * Utilisées par getBilanFunnel (lib/tableau-bord/bilan.ts), donc par la page /dashboard ET l'outil MCP `bilan_funnel`.
 *  - scores de tri : soumissions envoyées (B) et leads à contacter (D) ;
 *  - détection : leads bidon (sollicitation, test, vide), messages entrants « pas reçu » / annulation-report,
 *    incohérences d'étape ;
 *  - insights de l'entonnoir (règles, jamais d'IA).
 * Le temps dans l'étape et la « traîne » restent ceux de regles.ts ; les motifs CHAUDE / PAS_OUVERTE / DECISION ceux de
 * lib/soumissions/a-signer.ts.
 */
import type { LeadStage } from "@prisma/client";
import type { Entonnoir } from "@/lib/leads/historique-etapes";

const JOUR = 86_400_000;

// ── Budget (texte libre de la demande : « 35 000 $ », « 20-35k », « 50k+ », « moins de 20 000 ») ─────────────────

/** Budget en dollars lu du texte (le plus grand montant mentionné), ou null. */
export function budgetEnDollars(texte: string | null | undefined): number | null {
  if (!texte) return null;
  const t = texte.toLowerCase().replace(/ /g, " ");
  let max: number | null = null;
  // « 35 000 », « 35000 », « 35,5k », « 35k », « 1,2 m »
  const re = /(\d{1,3}(?:[ .]\d{3})+|\d+(?:[.,]\d+)?)\s*(k|m|mille)?/g;
  for (const m of t.matchAll(re)) {
    let n = Number(m[1].replace(/[ .](?=\d{3}\b)/g, "").replace(",", "."));
    if (!Number.isFinite(n)) continue;
    if (m[2] === "k" || m[2] === "mille") n *= 1000;
    else if (m[2] === "m") n *= 1_000_000;
    // « 20-35k » : le 20 hérite du k du 35
    if (!m[2] && n < 1000 && /\d\s*k/.test(t)) n *= 1000;
    if (n < 500) continue; // un âge, un nombre de pièces…
    if (max === null || n > max) max = n;
  }
  return max;
}

/** Bonus du score D selon le budget : ≥ 35 k → 8, 20–35 k → 5, < 20 k → 2, inconnu → 0. */
export function bonusBudget(budget: number | null): number {
  if (budget == null) return 0;
  if (budget >= 35_000) return 8;
  if (budget >= 20_000) return 5;
  return 2;
}

// ── Scores ─────────────────────────────────────────────────────────────────────────────────────────────────────

export interface EntreeScoreSoumission {
  vues: number;
  /** Une ouverture du lien dans les 7 derniers jours. */
  vueRecente: boolean;
  montant: number;
  relancesFaites: number;
  /** Jours depuis l'envoi (null = inconnu). */
  jours: number | null;
}

/** B : vues×3 + (vue récente ? 5) + min(montant/5000, 6) + (0 relance et ≥ 7 j ? 4) + (≥ 14 j ? 3). */
export function scoreSoumission(s: EntreeScoreSoumission): number {
  const j = s.jours ?? 0;
  return (
    s.vues * 3 +
    (s.vueRecente ? 5 : 0) +
    Math.min(s.montant / 5000, 6) +
    (s.relancesFaites === 0 && j >= 7 ? 4 : 0) +
    (j >= 14 ? 3 : 0)
  );
}

/** D : jours dans l'étape + (lead acheté SoumissionRénovation ? 10) + bonus budget. */
export function scoreAContacter(l: { jours: number; achete: boolean; budget: number | null }): number {
  return l.jours + (l.achete ? 10 : 0) + bonusBudget(l.budget);
}

// ── Leads bidon ────────────────────────────────────────────────────────────────────────────────────────────────

export interface EntreeBidon {
  titre: string;
  description: string | null;
  /** Lead.details (demande structurée) : `sollicitation: true` quand l'IA juge que ce n'est pas une demande de travaux. */
  details: unknown;
  telephone: string | null;
  /** Téléphones de l'entreprise elle-même (un lead à ce numéro est un essai interne). */
  telephonesInternes?: Set<string>;
}

const RE_TEST = /<\s*test lead|\bdummy\b|\btest(?:e|s)?\b|\bexemple\b|\bexample\b|lorem ipsum|\basdf\b|\bqwerty\b/i;
const chiffres10 = (t: string | null | undefined) => { const d = (t ?? "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : null; };

/** Raison courte si le lead est probablement bidon (exclu des chiffres, montré dans le Ménage), sinon null. */
export function raisonBidon(l: EntreeBidon): string | null {
  const det = l.details && typeof l.details === "object" ? (l.details as { sollicitation?: unknown }) : null;
  if (det?.sollicitation === true || /probablement une sollicitation/i.test(l.description ?? "")) return "Probablement une sollicitation";
  if (RE_TEST.test(l.titre) || /<\s*test lead|dummy data/i.test(l.description ?? "")) return "Lead d'essai (test, dummy, exemple)";
  const tel = chiffres10(l.telephone);
  if (tel && l.telephonesInternes?.has(tel)) return "Téléphone de l'entreprise";
  const nom = l.titre.replace(/[^\p{L}]/gu, "");
  if (nom.length < 2) return "Nom vide ou illisible";
  return null;
}

// ── Messages entrants ──────────────────────────────────────────────────────────────────────────────────────────

export type GenreMessage = "pas_recu" | "annulation" | "autre";

const RE_PAS_RECU = /(pas|jamais|rien)\s+(encore\s+)?re[çc]u|re[çc]u\s*\?|pas\s+eu\s+(la|ma|votre)\s+soumission|o[uù]\s+est\s+(ma|la)\s+soumission/i;
const RE_ANNULATION = /\b(annul\w*|report\w*|d[ée]plac\w*\s+(le|mon|notre|la)\s+(rdv|rendez|rencontre|visite)|change[rz]?\s+(le|mon|la)\s+(rdv|rendez|heure|date)|peux plus|pourrai(s)? pas|pourra pas|empêchement|empechement)\b/i;

/** Genre d'un message entrant d'un client (mots-clés simples). */
export function genreMessage(texte: string): GenreMessage {
  if (RE_PAS_RECU.test(texte)) return "pas_recu";
  if (RE_ANNULATION.test(texte)) return "annulation";
  return "autre";
}

// ── Incohérences d'étape ───────────────────────────────────────────────────────────────────────────────────────

export interface EntreeIncoherence {
  stage: LeadStage;
  rdvAt: Date | null;
  telephone: string | null;
  joursDansEtape: number;
  /** Au moins une soumission envoyée ou signée liée au lead. */
  soumissionEnvoyee: boolean;
}

export type GenreIncoherence = "soumission_sans_envoi" | "rdv_sans_date" | "rdv_passe" | "soumission_sans_tel";

/** Incohérences d'étape d'un lead ouvert (codes), dans l'ordre de gravité. */
export function incoherences(l: EntreeIncoherence, maintenant = new Date()): GenreIncoherence[] {
  const r: GenreIncoherence[] = [];
  if (l.stage === "SOUMISSION" && !l.soumissionEnvoyee) r.push("soumission_sans_envoi");
  if (l.stage === "RDV_BOOKE" && !l.rdvAt) r.push("rdv_sans_date");
  if (l.stage === "RDV_BOOKE" && l.rdvAt && l.rdvAt.getTime() < maintenant.getTime() - JOUR / 2) r.push("rdv_passe");
  if (l.stage === "SOUMISSION" && l.joursDansEtape > 30 && !chiffres10(l.telephone)) r.push("soumission_sans_tel");
  return r;
}

export const LIBELLE_INCOHERENCE: Record<GenreIncoherence, string> = {
  soumission_sans_envoi: "À « Soumission envoyée » sans aucune soumission envoyée",
  rdv_sans_date: "« RDV booké » sans date de RDV",
  rdv_passe: "RDV passé, encore à « RDV booké »",
  soumission_sans_tel: "À « Soumission envoyée » depuis plus de 30 j, sans téléphone",
};

// ── Insights de l'entonnoir (règles) ──────────────────────────────────────────────────────────────────────────

export interface Insight { ton: "alerte" | "bon" | "info"; texte: string }

/** 3 à 5 constats lisibles tirés de l'entonnoir (déjà calculé SANS les leads bidon). */
export function insightsEntonnoir(e: Entonnoir): Insight[] {
  const r: Insight[] = [];
  if (!e.total) return r;
  const [recus, contactes] = e.marches;
  if (recus && contactes && recus.nombre > 0) {
    const taux = (contactes.nombre / recus.nombre) * 100;
    const jamais = recus.nombre - contactes.nombre;
    if (taux < 70 && jamais > 0) r.push({ ton: "alerte", texte: `${jamais} lead${jamais > 1 ? "s" : ""} jamais contacté${jamais > 1 ? "s" : ""} (${Math.round(taux)} % de contact) : c'est la plus grosse fuite.` });
  }
  for (const s of e.parSource) {
    if (s.leads >= 10 && s.gagnes === 0) r.push({ ton: "alerte", texte: `${s.source} : ${s.leads} leads, ${s.rdv} RDV, 0 signé.` });
  }
  const meilleure = e.parSource.filter((s) => s.leads >= 3 && s.gagnes > 0).sort((a, b) => b.tauxGagne - a.tauxGagne || b.gagnes - a.gagnes)[0];
  if (meilleure) r.push({ ton: "bon", texte: `Meilleure source : ${meilleure.source}, ${meilleure.gagnes} signé${meilleure.gagnes > 1 ? "s" : ""} sur ${meilleure.leads} (${Math.round(meilleure.tauxGagne)} %).` });
  const nonPrecisee = e.pertes.find((p) => p.raison === "Non précisée");
  if (nonPrecisee && e.perdus >= 3 && nonPrecisee.pct > 30) r.push({ ton: "info", texte: `${Math.round(nonPrecisee.pct)} % des leads perdus sans raison : remplis la raison quand tu classes un lead perdu.` });
  const aFaire = e.tempsParEtape.find((t) => t.etape === "SOUMISSION_A_FAIRE");
  if (aFaire && aFaire.passages >= 3 && aFaire.medianeJours > 3) r.push({ ton: "alerte", texte: `Délai médian entre la visite et la soumission envoyée : ${aFaire.medianeJours} j (objectif : 3 j).` });
  return r.slice(0, 5);
}

// ── Divers ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** « 12 345 $ » ou « 12 k$–18 k$ » pour une fourchette (équipe seulement). */
export function fourchette(min: number, max: number): string {
  const k = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10} k$`.replace(".", ",") : `${Math.round(n)} $`);
  return Math.abs(max - min) < 1 ? k(max) : `${k(min)}–${k(max)}`;
}
