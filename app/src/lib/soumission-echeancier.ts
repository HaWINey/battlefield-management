/**
 * Durée, échéancier et encadré de tête des soumissions (gabarit RÉNOVATION).
 * Module neutre (formulaire client, actions serveur, PDF, DOCX).
 *
 * Décisions de l'admin (2026-10-16) :
 * - Durée = aiDraft.details[i].mainOeuvre.jours (jours de chantier de l'équipe ;
 *   la taille de l'équipe y est déjà comprise). Semaines = jours ÷ 5, arrondi au-dessus.
 *   Ne compte PAS les délais des sous-traitants ni la fabrication (comptoir…).
 * - Pas de donnée de durée → pas de durée affichée. Jamais d'échéancier inventé.
 * - L'échéancier envoyé au client est SAISI À LA MAIN. La règle automatique ci-dessous
 *   n'est qu'une PROPOSITION à vérifier (elle ignore l'ordre réel du chantier : elle
 *   peut placer la plomberie après les armoires).
 * - Début probable vide → « À convenir à la signature ».
 */

import type { SoumissionDraft } from "@/lib/soumission-ai";
import { verifierListeClient } from "@/lib/soumission-types";

/** Détail d'estimation minimal lu ici (structure de lib/soumission-pricing.ts). */
interface DetailDuree {
  mainOeuvre?: { jours?: unknown };
}

export const DEBUT_PROBABLE_VIDE = "À convenir à la signature";
export const MAX_CARACTERES_DEBUT = 120;

/** Jours de chantier de chaque option (null si inconnu). */
export function dureesOptions(details: DetailDuree[] | null | undefined, nbOptions: number): (number | null)[] {
  return Array.from({ length: nbOptions }, (_, i) => {
    const j = Number(details?.[i]?.mainOeuvre?.jours);
    return Number.isFinite(j) && j > 0 ? j : null;
  });
}

const fmtJours = (j: number) => (Number.isInteger(j) ? String(j) : j.toLocaleString("fr-CA", { maximumFractionDigits: 2 }));
export const semainesDe = (jours: number) => Math.max(1, Math.ceil(jours / 5));
const motSemaines = (n: number) => `${n} semaine${n > 1 ? "s" : ""}`;
const motJours = (j: number) => `${fmtJours(j)} jour${j > 1 ? "s" : ""} de chantier`;

/** « environ 2 semaines (7 jours de chantier) » */
export function libelleDuree(jours: number): string {
  return `environ ${motSemaines(semainesDe(jours))} (${motJours(jours)})`;
}

/**
 * Durée de l'encadré de tête. null si UNE durée manque (pas de donnée, pas de ligne).
 * Plusieurs options : de la plus courte à « toutes les options » (même équipe, à la suite),
 * ou à la plus longue si les options sont mutuellement exclusives.
 */
export function resumeDuree(durees: (number | null)[], structure: SoumissionDraft["structure"]): string | null {
  if (!durees.length || durees.some((d) => d === null)) return null;
  const ds = durees as number[];
  if (ds.length === 1) return libelleDuree(ds[0]);
  const min = Math.min(...ds);
  const max = structure === "EXCLUSIVES" ? Math.max(...ds) : ds.reduce((s, d) => s + d, 0);
  if (min === max) return libelleDuree(min);
  const [smin, smax] = [semainesDe(min), semainesDe(max)];
  const semaines = smin === smax ? motSemaines(smin) : `${smin} à ${motSemaines(smax)}`;
  return `environ ${semaines} selon les options (${fmtJours(min)} à ${motJours(max)})`;
}

const fmt = (n: number) =>
  n.toLocaleString("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " $";

/** Montant TTC de l'encadré : total (1 option) ou fourchette (plusieurs). */
export function montantEncadre(d: Pick<SoumissionDraft, "options" | "structure" | "totaux">): string {
  const ttcs = d.options.map((o) => o.ttc);
  if (ttcs.length === 1) return fmt(ttcs[0]);
  const min = Math.min(...ttcs);
  const max = d.structure === "EXCLUSIVES" ? Math.max(...ttcs) : d.totaux.ttc;
  return `de ${fmt(min)} à ${fmt(max)} selon les options retenues`;
}

/** Acompte de l'encadré : « 20 % à la signature (10 504,12 $) » — montant seulement si 1 option. */
export function acompteEncadre(d: Pick<SoumissionDraft, "options" | "acomptePct" | "totaux">): string {
  const base = `${d.acomptePct} % à la signature`;
  return d.options.length === 1 ? `${base} (${fmt(d.totaux.acompte)})` : base;
}

/** « 30 jours (jusqu'au 15 novembre 2026) » ; texte tel quel si ce n'est pas « N jours ». */
export function validiteEncadre(validite: string, emission: Date): string {
  const m = /^\s*(\d{1,3})\s*jours?\s*$/i.exec(validite);
  if (!m) return validite;
  const fin = new Date(emission);
  fin.setDate(fin.getDate() + Number(m[1]));
  const jour = fin.getDate();
  const mois = new Intl.DateTimeFormat("fr-CA", { month: "long" }).format(fin);
  return `${m[1]} jours (jusqu'au ${jour === 1 ? "1er" : jour} ${mois} ${fin.getFullYear()})`;
}

// ── Proposition automatique d'échéancier (règle 2 : phases par mots-clés) ──────

const PHASES: [string, RegExp][] = [
  ["démolition et préparation", /protection|démolition|retrait|réparation|préparation|ouverture du mur|panneau de ciment|membrane/i],
  ["plomberie et électricité", /plomberie|électricit|ventilateur|raccordement/i],
  ["finition et nettoyage", /finition|joints|peinture|nettoyage/i],
];
const ORDRE = ["démolition et préparation", "plomberie et électricité", "installation", "finition et nettoyage"];
const phaseDe = (etape: string) => PHASES.find(([, rx]) => rx.test(etape))?.[0] ?? "installation";

/**
 * Lignes proposées pour UNE option : périodes en jours (≤ 5 jours) ou en semaines,
 * étapes réparties à parts égales, périodes voisines identiques fusionnées.
 * À VÉRIFIER : l'ordre des étapes de l'IA n'est pas l'ordre réel du chantier.
 */
export function proposerEcheancierOption(etapes: string[], jours: number): string[] {
  if (!etapes.length || !(jours > 0)) return [];
  const enJours = jours <= 5;
  const n = enJours ? Math.ceil(jours) : semainesDe(jours);
  const parPeriode: string[][] = Array.from({ length: n }, () => []);
  etapes.forEach((e, k) => parPeriode[Math.floor((k * n) / etapes.length)].push(phaseDe(e)));
  const lignes: { de: number; a: number; libelle: string }[] = [];
  parPeriode.forEach((ph, k) => {
    if (!ph.length) return;
    const uniques = [...new Set(ph)].sort((x, y) => ORDRE.indexOf(x) - ORDRE.indexOf(y));
    const libelle = uniques.join(", ");
    const der = lignes[lignes.length - 1];
    if (der && der.libelle === libelle && der.a === k - 1) der.a = k;
    else lignes.push({ de: k, a: k, libelle });
  });
  const unite = enJours ? ["Jour", "Jours"] : ["Semaine", "Semaines"];
  return lignes.map(({ de, a, libelle }) =>
    de === a ? `${unite[0]} ${de + 1} — ${libelle}` : `${unite[1]} ${de + 1} à ${a + 1} — ${libelle}`,
  );
}

/** Proposition pour toute la soumission (préfixée par option s'il y en a plusieurs). */
export function proposerEcheancier(options: { numero: number; titre: string; etapes: string[] }[], durees: (number | null)[]): string[] {
  const lignes: string[] = [];
  options.forEach((o, i) => {
    const j = durees[i];
    if (j === null || j === undefined) return;
    const prefixe = options.length > 1 ? `Option ${o.numero} — ` : "";
    for (const l of proposerEcheancierOption(o.etapes, j)) lignes.push(prefixe + l);
  });
  return lignes;
}

/** Début probable (lu par le client) : longueur maximale + même garde-fou que les listes. */
export function erreurDebutProbable(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  if (t.length > MAX_CARACTERES_DEBUT) return `Début probable : ${MAX_CARACTERES_DEBUT} caractères au maximum.`;
  const e = verifierListeClient("Début probable", t ? [t] : []).erreur;
  // Champ d'une seule ligne : pas de « ligne 1 » dans le message.
  return e ? e.replace("Début probable, ligne 1 :", "Début probable :") : null;
}

// ── Concordance durée de l'encadré / échéancier saisi à la main (avertissement seulement) ──

/**
 * Étendue de l'échéancier lue dans ses libellés « Semaine N », « Semaines N à M »,
 * « Jour N », « Jours N à M » (préfixe « Option X — » permis). null si aucun libellé
 * reconnu : on ne devine jamais (pas de fausse alerte).
 */
export function etendueEcheancier(lignes: string[]): { unite: "semaine" | "jour"; max: number } | null {
  let semaines = 0;
  let jours = 0;
  for (const l of lignes) {
    for (const m of l.matchAll(/\b(semaines?|jours?)\s+(\d+)(?:\s*(?:à|a|-|–)\s*(\d+))?/gi)) {
      const n = Math.max(Number(m[2]), Number(m[3] ?? 0));
      if (/^semaine/i.test(m[1])) semaines = Math.max(semaines, n);
      else jours = Math.max(jours, n);
    }
  }
  if (semaines > 0) return { unite: "semaine", max: semaines };
  if (jours > 0) return { unite: "jour", max: jours };
  return null;
}

/**
 * Avertissement (non bloquant) quand l'échéancier dépasse ou n'atteint pas la durée
 * annoncée dans l'encadré (tirée de l'estimation). null = rien à signaler, ou rien à
 * comparer (durée inconnue, échéancier vide ou sans « Semaine » / « Jour »).
 */
export function avertissementConcordance(
  echeancier: string[],
  durees: (number | null)[],
  structure: SoumissionDraft["structure"],
): string | null {
  const e = etendueEcheancier(echeancier);
  if (!e || !durees.length || durees.some((d) => d === null)) return null;
  const ds = durees as number[];
  const min = Math.min(...ds);
  const max = ds.length === 1 ? ds[0] : structure === "EXCLUSIVES" ? Math.max(...ds) : ds.reduce((s, d) => s + d, 0);
  const [bas, haut] = e.unite === "semaine" ? [semainesDe(min), semainesDe(max)] : [Math.ceil(min), Math.ceil(max)];
  if (e.max >= bas && e.max <= haut) return null;
  const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;
  const couvre = pluriel(e.max, e.unite);
  const annonce = bas === haut ? pluriel(bas, e.unite) : `${bas} à ${pluriel(haut, e.unite)}`;
  return `L'échéancier couvre ${couvre}, mais l'encadré annonce environ ${annonce} (tiré de l'estimation). Le client verra les deux : ajustez l'un ou l'autre.`;
}
