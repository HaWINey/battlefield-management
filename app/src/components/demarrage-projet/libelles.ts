/**
 * Module 16 — libellés et formats de l'interface du démarrage de projet. Module NEUTRE (ni "use client" ni accès à la
 * base) : importable par les composants serveur ET client. Les clés reprennent celles de lib/projects/lecture.ts.
 */

export const LIBELLE_STATUT_ACHAT: Record<string, string> = {
  A_ACHETER: "À acheter",
  COMMANDE: "Commandé",
  RECU: "Reçu",
  ANNULE: "Annulé",
};

export const LIBELLE_MODE_ACHAT: Record<string, string> = {
  LIVRAISON: "Livraison",
  RAMASSAGE: "Ramassage",
  EN_STOCK: "En stock",
  FOURNI_PAR_CLIENT: "Fourni par le client",
  SOUS_TRAITANT: "Sous-traitant",
};

export const LIBELLE_STATUT_EQUIPEMENT: Record<string, string> = {
  A_RESERVER: "À réserver",
  RESERVE: "Réservé",
  SUR_CHANTIER: "Sur le chantier",
  RETOURNE: "Retourné",
  ANNULE: "Annulé",
};

export const LIBELLE_MODE_EQUIPEMENT: Record<string, string> = {
  POSSEDE: "À nous",
  LOCATION: "Location",
  PETIT_OUTIL: "Petit outil",
};

export const LIBELLE_COURRIEL: Record<string, string> = {
  NON_ENVOYE: "Pas envoyé",
  ENVOYE: "Envoyé",
  ECHEC: "Échec de l'envoi",
  EN_ATTENTE_APPROBATION: "En attente d'approbation",
};

export const LIBELLE_ANCRAGE: Record<string, string> = {
  SIGNATURE: "Signature",
  DEBUT: "Début des travaux",
  FIN: "Fin des travaux",
};

export const LIBELLE_ACTION_DIFF: Record<string, string> = {
  AJOUTER: "Ajouter",
  MODIFIER: "Modifier",
  ANNULER: "Annuler",
  RETIRER: "Retirer",
  GARDER: "Garder",
};

export const LIBELLE_TYPE_DIFF: Record<string, string> = {
  TACHE: "Tâche",
  ACHAT: "Achat",
  EQUIPEMENT: "Équipement",
  TODO: "Tâche administrative",
};

/**
 * Jour « AAAA-MM-JJ » en français, SANS décalage de fuseau (midi UTC, affiché en UTC).
 * `forme` : « court » (3 déc. 2026), « long » (jeudi 3 décembre 2026), « jour » (jeu. 3 déc.).
 */
export function fmtJour(j: string | null | undefined, forme: "court" | "long" | "jour" = "court"): string {
  if (!j || !/^\d{4}-\d{2}-\d{2}/.test(j)) return "—";
  const d = new Date(`${j.slice(0, 10)}T12:00:00Z`);
  const o: Intl.DateTimeFormatOptions =
    forme === "long" ? { weekday: "long", day: "numeric", month: "long", year: "numeric" }
    : forme === "jour" ? { weekday: "short", day: "numeric", month: "short" }
    : { day: "numeric", month: "short", year: "numeric" };
  return d.toLocaleDateString("fr-CA", { ...o, timeZone: "UTC" });
}

/** Période « du … au … » entre deux jours (un seul jour : la date seule). */
export function fmtPeriode(debut: string | null | undefined, fin: string | null | undefined): string {
  if (!debut) return "—";
  if (!fin || fin === debut) return fmtJour(debut);
  return `${fmtJour(debut)} → ${fmtJour(fin)}`;
}

/** Quantité lisible (au plus 2 décimales, virgule française). */
export function fmtQuantite(q: number | null | undefined): string {
  if (q == null || !Number.isFinite(q)) return "—";
  return new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 2 }).format(q);
}

/** Message d'erreur d'un résultat d'action ({ ok: false, error }). */
export function erreurDe(r: { ok: boolean; error?: string } | null | undefined): string | null {
  if (!r) return "Aucune réponse du serveur.";
  return r.ok ? null : r.error ?? "Impossible.";
}
