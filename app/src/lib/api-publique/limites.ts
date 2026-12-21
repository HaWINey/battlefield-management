/** Limites de l'API publique /api/v1 (module léger : lu par l'écran des Réglages et par rest.ts). */
export const VERSION_API = "1.0.0";
/** Appels par minute et par clé. */
export const LIMITE_PAR_CLE = 120;
export const FENETRE_CLE_MS = 60_000;
/** Clés refusées par IP avant blocage, sur FENETRE_ECHECS_MS. */
export const LIMITE_ECHECS_IP = 20;
export const FENETRE_ECHECS_MS = 10 * 60_000;
export const TAILLE_MAX_CORPS = 1_000_000;
