/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §6, §7, T2.13, T3.7) — réglages du porte-à-porte, PAR ORGANISATION
 * (lib/reglages.ts → AppSetting). Clés :
 *   pap:commission:taux          taux par défaut (« 0.05 » = 5 %)
 *   pap:purge:<donnee>           durée de purge en jours (DUREES_PURGE_DEPART)
 *   pap:aideMemoire              texte de l'aide-mémoire (AIDE_MEMOIRE_DEPART)
 *   pap:estimateurs              identifiants (JSON) des utilisateurs qui reçoivent les RDV
 *   pap:taches:jour              jour (AAAA-MM-JJ, Québec) des dernières tâches quotidiennes planifiées
 *   pap:stats:purges             compteurs anonymes gardés après les purges (JSON { "AAAA-MM": { code: n } })
 */
import { reglagesDe } from "@/lib/reglages";

export const CLE_TAUX = "pap:commission:taux";
export const CLE_AIDE_MEMOIRE = "pap:aideMemoire";
export const CLE_ESTIMATEURS = "pap:estimateurs";
export const CLE_TACHES_JOUR = "pap:taches:jour";
export const CLE_COMPTEURS_PURGE = "pap:stats:purges";
export const PREFIXE_PURGE = "pap:purge:";

/** Taux par défaut quand rien n'est réglé : 0 (aucune commission tant que l'admin n'a pas choisi, question ouverte §13). */
export const TAUX_DEFAUT = 0;

/** Durées de purge (jours) du plan §6, documentées dans l'EFVP. « Ne pas cogner » : permanent (aucune clé). */
export const DUREES_PURGE_DEPART = {
  /** Cognages « Pas là » (et accroche-porte) : 6 mois. */
  pasLa: 183,
  /** « Pas intéressé » : 12 mois, puis la porte redevient neutre. */
  refus: 365,
  /** Positions GPS des vendeurs : 30 jours. */
  positions: 30,
  /** Prospect sans suite (nom, téléphone) : 6 mois. */
  prospect: 183,
  /** Notes de cognage : 12 mois. */
  notes: 365,
} as const;
export type CleDureePurge = keyof typeof DUREES_PURGE_DEPART;
export const CLES_DUREE_PURGE = Object.keys(DUREES_PURGE_DEPART) as CleDureePurge[];

/** Aide-mémoire de départ (T2.13), modifiable par l'admin dans Réglages → Porte-à-porte. */
export const AIDE_MEMOIRE_DEPART = `OUVERTURE (honnête, 20 secondes)
« Bonjour ! Je m'appelle [prénom], je suis avec Exemple Construction, une entreprise de terrassement d'ici, licence RBQ [numéro].
Je ne vends rien aujourd'hui : je prends des rendez-vous d'estimation gratuits pour les projets extérieurs du quartier
(pavé, muret, asphalte, gazon, drain, aménagement autour de la piscine). Avez-vous un projet en tête pour votre terrain ? »

OBJECTIONS FRÉQUENTES
• « Pas intéressé. » → « Aucun problème, merci de votre temps. Bonne journée ! » (On note « Pas intéressé ». On n'insiste jamais.)
• « Je n'ai pas le temps. » → « Je comprends. L'estimation se fait à l'heure qui vous convient, même le soir ou le samedi. »
• « C'est combien ? » → « Ça dépend du terrain : c'est justement le but de l'estimation gratuite. Aucun prix à la porte. »
• « On a déjà quelqu'un. » → « Parfait ! Si jamais vous voulez une deuxième estimation, voici notre carte. »
• « On verra au printemps. » → « Bonne idée de planifier tôt : les calendriers se remplissent vite. Je peux revenir à une date qui vous va ? »
• « Comment je sais que vous êtes sérieux ? » → Montrer la licence RBQ, la carte, et les chantiers faits près d'ici.
• « Ne revenez plus. » → « C'est noté, on ne cognera plus chez vous. » (On note « Ne pas cogner ».)

AVIS LOI 25 (à lire avant de prendre le nom et le numéro)
« Pour fixer le rendez-vous, Exemple Construction garde votre nom, votre numéro et votre adresse. Ils servent seulement à
votre estimation et à vous rappeler le rendez-vous. Vous pouvez demander à les faire effacer en tout temps. Ça vous va ? »`;

/**
 * Aide-mémoire de départ d'une organisation : celui de l'opératrice tel quel (`nom` null) ; pour une autre organisation,
 * son nom commercial à la place de celui de l'opératrice (audit 2e organisation, restes : le texte disait « Exemple
 * Construction » à toute organisation). Pur, testé.
 */
export function aideMemoireDepart(nom: string | null): string {
  const n = nom?.trim();
  return n ? AIDE_MEMOIRE_DEPART.replaceAll("Exemple Construction", n) : AIDE_MEMOIRE_DEPART;
}

export interface ReglagesPap {
  /** Taux par défaut (0.05 = 5 %). */
  taux: number;
  aideMemoire: string;
  estimateurs: string[];
  purge: Record<CleDureePurge, number>;
}

/** Taux lu d'une chaîne (« 0.05 », « 5 % » est refusé : on garde la fraction). null = invalide. */
export function lireTaux(v: string | null | undefined): number | null {
  if (v == null || v.trim() === "") return null;
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : null;
}

/** Liste d'identifiants lue d'un JSON (tableau de chaînes) ; invalide = []. */
export function lireListe(v: string | null | undefined): string[] {
  if (!v) return [];
  try {
    const x = JSON.parse(v) as unknown;
    return Array.isArray(x) ? x.filter((e): e is string => typeof e === "string" && e.length > 0) : [];
  } catch {
    return [];
  }
}

/** Durée (jours) lue d'une chaîne ; invalide ou < 1 = défaut. */
export function lireDuree(v: string | null | undefined, defaut: number): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 3650 ? n : defaut;
}

/** Tous les réglages du porte-à-porte d'une organisation (valeurs de départ si absentes). */
export async function lireReglagesPap(orgId: string): Promise<ReglagesPap> {
  const r = reglagesDe(orgId);
  const lignes = await r.parPrefixe("pap:");
  const v = new Map(lignes.map((l) => [l.key, l.value]));
  const purge = {} as Record<CleDureePurge, number>;
  for (const c of CLES_DUREE_PURGE) purge[c] = lireDuree(v.get(PREFIXE_PURGE + c), DUREES_PURGE_DEPART[c]);
  return {
    taux: lireTaux(v.get(CLE_TAUX)) ?? TAUX_DEFAUT,
    aideMemoire: v.get(CLE_AIDE_MEMOIRE) ?? (await aideMemoireDepartDe(orgId)),
    estimateurs: lireListe(v.get(CLE_ESTIMATEURS)),
    purge,
  };
}

/** Aide-mémoire de départ de `orgId` (opératrice : inchangé ; autre : son nom, lu dans ses paramètres). */
async function aideMemoireDepartDe(orgId: string): Promise<string> {
  const { ORG_OPERATEUR_ID, getIdentite } = await import("@/lib/organisation/parametres");
  if (orgId === ORG_OPERATEUR_ID) return AIDE_MEMOIRE_DEPART;
  const nom = await getIdentite(orgId).then((i) => i.nom, () => null);
  // Nom illisible : le texte de départ sans nom d'entreprise plutôt que celui de l'opératrice.
  return aideMemoireDepart(nom ?? "notre entreprise");
}

/** Enregistre les réglages fournis (les autres restent). Valide avant d'écrire. */
export async function ecrireReglagesPap(orgId: string, m: Partial<ReglagesPap>): Promise<void> {
  const r = reglagesDe(orgId);
  if (m.taux !== undefined) {
    if (lireTaux(String(m.taux)) === null) throw new Error("Taux invalide (entre 0 et 100 %).");
    await r.ecrire(CLE_TAUX, String(m.taux));
  }
  if (m.aideMemoire !== undefined) await r.ecrire(CLE_AIDE_MEMOIRE, m.aideMemoire.slice(0, 20_000));
  if (m.estimateurs !== undefined) await r.ecrire(CLE_ESTIMATEURS, JSON.stringify([...new Set(m.estimateurs)].slice(0, 20)));
  if (m.purge) {
    for (const c of CLES_DUREE_PURGE) {
      const d = m.purge[c];
      if (d === undefined) continue;
      if (lireDuree(String(d), -1) === -1) throw new Error(`Durée de purge invalide : ${c}.`);
      await r.ecrire(PREFIXE_PURGE + c, String(d));
    }
  }
}
