/**
 * L7-08 — Dépenses marketing saisies à la main (pancartes, salon, Kijiji, imprimés…) : validation (code PUR, testée).
 * Elles comptent dans le coût par lead / RDV / contrat de leur source (lecture.ts). Ce n'est PAS une écriture comptable :
 * la comptabilité reste la source des dépenses réelles.
 *
 * Question Q10 de l'admin NON TRANCHÉE (liste des sources manuelles) : choix prudent = les sources de la page Rendement
 * (`SOURCES` de lib/marketing/entonnoir.ts, mêmes libellés que les lignes du tableau) + « Autre : … » en texte libre.
 */
import { SOURCES } from "@/lib/marketing/entonnoir";

export const PREFIXE_AUTRE = "Autre : ";
/** Sources proposées dans la fenêtre (« Non attribué » n'en est pas une : une dépense a toujours un but). */
export const SOURCES_DEPENSE: readonly string[] = SOURCES.filter((s) => s !== "Non attribué");
export const MONTANT_MAX = 1_000_000;
export const NOTE_MAX = 500;
export const SOURCE_MAX = 80;

export interface EntreeDepense {
  source?: unknown;
  montant?: unknown;
  /** AAAA-MM-JJ (jour de Québec) ; « AAAA-MM » = 1er du mois. */
  date?: unknown;
  note?: unknown;
}

export interface DepenseValide {
  source: string;
  montant: number;
  date: string;
  note: string | null;
}

/** Valide une saisie ; `aujourdhui` (AAAA-MM-JJ) = dernier jour permis. */
export function validerDepense(e: EntreeDepense, aujourdhui: string): { ok: true; depense: DepenseValide } | { ok: false; error: string } {
  const source = typeof e.source === "string" ? e.source.trim().replace(/\s+/g, " ") : "";
  if (!source) return { ok: false, error: "Choisis la source de la dépense." };
  if (source.length > SOURCE_MAX) return { ok: false, error: `Source trop longue (${SOURCE_MAX} caractères au plus).` };
  if (source.startsWith(PREFIXE_AUTRE.trim())) {
    if (!source.slice(PREFIXE_AUTRE.trim().length).replace(/^[\s:]+/, "")) return { ok: false, error: "Précise l'autre source (ex. « Autre : Salon de l'habitation »)." };
  } else if (!SOURCES_DEPENSE.includes(source)) return { ok: false, error: `Source inconnue : ${source}.` };

  const brut = typeof e.montant === "number" ? e.montant : typeof e.montant === "string" ? Number(e.montant.replace(/\s|\$/g, "").replace(",", ".")) : NaN;
  if (!Number.isFinite(brut) || brut <= 0) return { ok: false, error: "Montant avant taxes plus grand que 0." };
  if (brut > MONTANT_MAX) return { ok: false, error: "Montant trop élevé." };
  const montant = Math.round(brut * 100) / 100;

  let date = typeof e.date === "string" ? e.date.trim() : "";
  if (/^\d{4}-\d{2}$/.test(date)) date = `${date}-01`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T12:00:00Z`)) || new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) !== date) {
    return { ok: false, error: "Date invalide (AAAA-MM-JJ)." };
  }
  if (date > aujourdhui) return { ok: false, error: "La date ne peut pas être dans le futur." };

  const n = typeof e.note === "string" ? e.note.trim() : "";
  if (n.length > NOTE_MAX) return { ok: false, error: `Note trop longue (${NOTE_MAX} caractères au plus).` };
  return { ok: true, depense: { source, montant, date, note: n || null } };
}
