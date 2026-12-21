/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §8, T2.5, T2.13) — textes de l'appli vendeur. Module neutre.
 * L'avis de la Loi 25 vient du réglage « pap:aideMemoire » (section « AVIS LOI 25 ») ; sinon le texte de repli ici.
 */

export const AVIS_LOI25_REPLI =
  "« Pour fixer le rendez-vous, nous gardons votre nom, votre numéro et votre adresse. Ils servent seulement à votre estimation et à vous rappeler le rendez-vous. Vous pouvez demander à les faire effacer en tout temps. Ça vous va ? »";

export interface SectionAideMemoire { titre: string; texte: string }

/** Découpe l'aide-mémoire en sections : une ligne en MAJUSCULES (avec parenthèse facultative) ouvre une section. */
export function sectionsAideMemoire(texte: string): SectionAideMemoire[] {
  const sections: SectionAideMemoire[] = [];
  for (const ligne of (texte ?? "").split(/\r?\n/)) {
    const titre = /^([A-ZÀÂÇÉÈÊËÎÏÔÛÙÜ0-9][A-ZÀÂÇÉÈÊËÎÏÔÛÙÜ0-9 '’«»-]{2,})(\s*\(.*\))?\s*$/.exec(ligne.trim());
    if (titre && ligne.trim().length < 80) sections.push({ titre: ligne.trim(), texte: "" });
    else if (sections.length) sections[sections.length - 1].texte += (sections[sections.length - 1].texte ? "\n" : "") + ligne;
    else if (ligne.trim()) sections.push({ titre: "", texte: ligne });
  }
  return sections.map((s) => ({ ...s, texte: s.texte.trim() }));
}

/** Avis de la Loi 25 à lire au client (section « AVIS LOI 25 » de l'aide-mémoire, sinon le repli). */
export function avisLoi25(aideMemoire: string | null | undefined): string {
  const s = sectionsAideMemoire(aideMemoire ?? "").find((x) => /LOI\s*25/i.test(x.titre));
  return s?.texte || AVIS_LOI25_REPLI;
}

export const PROJETS_TERRASSEMENT = ["Pavé ou muret", "Asphalte", "Gazon ou plates-bandes", "Drain ou excavation", "Autour de la piscine", "Autre"] as const;
export const ECHEANCES = ["Ce printemps", "Cet été", "Cet automne", "L'an prochain", "À voir"] as const;
/** Fourchettes de budget (jamais montrées au client par texto). */
export const BUDGETS = ["Moins de 5 000 $", "5 000 à 10 000 $", "10 000 à 25 000 $", "25 000 à 50 000 $", "Plus de 50 000 $", "Ne sait pas"] as const;

/** Pictogramme texte d'une épingle selon le statut (double toujours la couleur, daltonisme). */
export function pictoStatut(code: string | null | undefined, tentatives = 0): string | null {
  switch (code) {
    case "PAS_LA": return tentatives > 1 ? String(Math.min(tentatives, 3)) : "·";
    case "PAS_LA_ACCROCHE": return "✉";
    case "PAS_INTERESSE": return "✕";
    case "REVENIR": return "↺";
    case "INTERESSE": return "✓";
    case "RDV_PRIS": return "RDV";
    case "VENDU": return "$";
    case "NE_PAS_COGNER": return "⛔";
    case "AFFICHE": return "!";
    case "NON_ADMISSIBLE": return "⊘";
    case "DEJA_CLIENT": return "★";
    default: return null;
  }
}

export const formatArgent = (n: number | null | undefined) =>
  typeof n === "number" && Number.isFinite(n) ? `${Math.round(n).toLocaleString("fr-CA")} $` : null;

/** « 12 nov. 18 h 10 » (heure de Québec). */
export function dateCourte(iso: string): string {
  const d = new Date(iso);
  const j = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "short" }).format(d);
  const h = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d);
  const hh = Number(h.find((p) => p.type === "hour")?.value ?? 0);
  const mm = h.find((p) => p.type === "minute")?.value ?? "00";
  return `${j} ${hh} h ${mm}`;
}
