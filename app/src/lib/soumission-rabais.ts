/**
 * Rabais de signature rapide : si le client signe avant la fin du délai (compté à partir de l'ENVOI de la soumission),
 * un rabais s'applique sur le prix avant taxes. Module NEUTRE et pur (page publique, formulaire, route de signature,
 * réglages, connecteur). Réglage de l'entreprise (désactivé par défaut), remplaçable par soumission, FIGÉ à l'envoi.
 * Les taxes sont calculées UNE fois sur le prix après rabais (taxesSur, la règle de la signature).
 */
import { r2, taxesSur, type Montants } from "@/lib/soumission-choix";

export const TYPES_RABAIS = ["POURCENTAGE", "MONTANT"] as const;
export type TypeRabais = (typeof TYPES_RABAIS)[number];
export const HEURES_RABAIS_MAX = 24 * 60; // 60 jours
/** Tolérance du serveur à la signature (horloge du client, formulaire déjà rempli). */
export const GRACE_RABAIS_MS = 2 * 60_000;

export interface TermesRabais { actif: boolean; heures: number; type: TypeRabais; valeur: number }

export const estTypeRabais = (v: unknown): v is TypeRabais => v === "POURCENTAGE" || v === "MONTANT";

/** Termes en vigueur : ceux de la soumission quand ils sont choisis, sinon ceux de l'entreprise. */
export function termesRabais(
  soumission: { rabaisActif?: boolean | null; rabaisHeures?: number | null; rabaisType?: string | null; rabaisValeur?: unknown },
  entreprise: { rabaisSignatureActif?: boolean | null; rabaisSignatureHeures?: number | null; rabaisSignatureType?: string | null; rabaisSignatureValeur?: unknown } | null | undefined,
): TermesRabais {
  const type: TypeRabais = estTypeRabais(soumission.rabaisType) ? soumission.rabaisType : estTypeRabais(entreprise?.rabaisSignatureType) ? entreprise.rabaisSignatureType : "POURCENTAGE";
  const brut = Number(soumission.rabaisValeur ?? entreprise?.rabaisSignatureValeur ?? 0);
  const valeur = Number.isFinite(brut) ? brut : 0;
  const heures = Number(soumission.rabaisHeures ?? entreprise?.rabaisSignatureHeures ?? 24);
  const actif = (soumission.rabaisActif ?? entreprise?.rabaisSignatureActif ?? false) === true;
  return { actif: actif && valeur > 0 && heures > 0, heures, type, valeur };
}

/** Erreur de saisie des termes (null = correct). */
export function erreurTermesRabais(t: { heures?: number | null; type?: string | null; valeur?: number | null }): string | null {
  if (t.type != null && !estTypeRabais(t.type)) return "Rabais : type POURCENTAGE ou MONTANT.";
  if (t.heures != null && (!Number.isInteger(t.heures) || t.heures < 1 || t.heures > HEURES_RABAIS_MAX)) return `Rabais : délai de 1 à ${HEURES_RABAIS_MAX} heures.`;
  if (t.valeur != null && (!Number.isFinite(t.valeur) || t.valeur < 0)) return "Rabais : valeur positive.";
  if (t.valeur != null && t.type !== "MONTANT" && t.valeur > 50) return "Rabais : 50 % au plus.";
  if (t.valeur != null && t.type === "MONTANT" && t.valeur > 100_000) return "Rabais : montant trop élevé.";
  return null;
}

/** Rabais en $ avant taxes sur un prix avant taxes (jamais plus que le prix). */
export function rabaisSur(ht: number, t: Pick<TermesRabais, "type" | "valeur">): number {
  if (!(ht > 0) || !(t.valeur > 0)) return 0;
  return Math.min(r2(ht), t.type === "MONTANT" ? r2(t.valeur) : r2(ht * (t.valeur / 100)));
}

export interface MontantsAvecRabais extends Montants {
  /** Prix avant taxes et avant rabais. */
  htAvant: number;
  /** Rabais en $ avant taxes. */
  rabais: number;
  /** Ce que le client épargne, taxes incluses (total sans rabais − total avec). */
  economieTtc: number;
}

/** Totaux d'un choix avec le rabais : taxes calculées une fois sur le prix après rabais. */
export function totauxAvecRabais(ht: number, t: Pick<TermesRabais, "type" | "valeur"> | null): MontantsAvecRabais {
  const rabais = t ? rabaisSur(ht, t) : 0;
  const m = taxesSur(r2(ht) - rabais);
  return { ...m, htAvant: r2(ht), rabais, economieTtc: r2(taxesSur(ht).ttc - m.ttc) };
}

/** « 5 % » ou « 250,00 $ » (avant taxes). */
export function libelleRabais(t: Pick<TermesRabais, "type" | "valeur">): string {
  if (t.type === "MONTANT") return new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD" }).format(t.valeur);
  return `${String(Math.round(t.valeur * 100) / 100).replace(".", ",")} %`;
}

/** Ce que la page publique reçoit. Jamais d'autre donnée du devis. */
export interface OffreRabais { etat: "EN_COURS" | "TERMINEE"; finLe: string; type: TypeRabais; valeur: number }

/**
 * État de l'offre pour une soumission ENVOYÉE : en cours jusqu'à `rabaisFinLe`, terminée ensuite.
 * null : aucune offre (désactivée, jamais envoyée, valeur nulle).
 */
export function offreRabais(
  q: { rabaisActif?: boolean | null; rabaisType?: string | null; rabaisValeur?: unknown; rabaisDebutLe?: Date | null; rabaisFinLe?: Date | null },
  maintenant: Date,
  graceMs = 0,
): OffreRabais | null {
  if (q.rabaisActif !== true || !q.rabaisDebutLe || !q.rabaisFinLe) return null;
  const valeur = Number(q.rabaisValeur ?? 0);
  if (!(valeur > 0) || !estTypeRabais(q.rabaisType)) return null;
  return { etat: maintenant.getTime() <= q.rabaisFinLe.getTime() + graceMs ? "EN_COURS" : "TERMINEE", finLe: q.rabaisFinLe.toISOString(), type: q.rabaisType, valeur };
}

/** « 23 h 04 min 09 s », « 2 j 03 h 15 min » : temps restant, jamais négatif. */
export function tempsRestant(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const j = Math.floor(s / 86_400), h = Math.floor((s % 86_400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return j > 0 ? `${j} j ${p(h)} h ${p(m)} min` : `${p(h)} h ${p(m)} min ${p(sec)} s`;
}

/** « lundi 30 novembre à 16 h 05 », heure de Québec. */
export function finLisible(iso: string): string {
  const d = new Date(iso);
  const jour = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", weekday: "long", day: "numeric", month: "long" }).format(d);
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const v = (t: string) => p.find((x) => x.type === t)?.value ?? "00";
  return `${jour} à ${Number(v("hour")) % 24} h ${v("minute")}`;
}
