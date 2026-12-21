/**
 * Limiteur de débit en mémoire (fenêtre glissante), par clé.
 *
 * Le CRM tourne en un seul processus `next start` (conteneur unique) : une Map
 * en mémoire suffit et survit entre les requêtes. Un redémarrage remet les
 * compteurs à zéro — acceptable pour un simple garde-fou anti-abus.
 */

const journaux = new Map<string, number[]>();

export interface ResultatLimite {
  ok: boolean;
  /** Nombre d'appels déjà comptés dans la fenêtre. */
  compte: number;
  /** Millisecondes avant qu'un créneau se libère (si bloqué). */
  resteMs: number;
}

/**
 * Enregistre une tentative pour `cle` et indique si elle est permise.
 * @param cle       identifiant (ex. `rendu:<userId>`)
 * @param max       nombre maximal d'appels dans la fenêtre
 * @param fenetreMs durée de la fenêtre en millisecondes
 */
export function verifierLimite(cle: string, max: number, fenetreMs: number): ResultatLimite {
  const maintenant = Date.now();
  const recents = (journaux.get(cle) ?? []).filter((t) => maintenant - t < fenetreMs);

  if (recents.length >= max) {
    journaux.set(cle, recents);
    const resteMs = fenetreMs - (maintenant - recents[0]);
    return { ok: false, compte: recents.length, resteMs };
  }

  recents.push(maintenant);
  journaux.set(cle, recents);
  return { ok: true, compte: recents.length, resteMs: 0 };
}

/** Vrai si `cle` a déjà atteint `max` tentatives dans la fenêtre — SANS enregistrer de tentative (échecs comptés à part). */
export function limiteAtteinte(cle: string, max: number, fenetreMs: number): boolean {
  const maintenant = Date.now();
  return (journaux.get(cle) ?? []).filter((t) => maintenant - t < fenetreMs).length >= max;
}
