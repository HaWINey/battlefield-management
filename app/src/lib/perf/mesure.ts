/**
 * L10-01 — Mesure de la vitesse : on JOURNALISE seulement ce qui est lent (journal.warn, module « perf »).
 *
 *   docker logs crm-app 2>&1 | grep '"module":"perf"'
 *
 * - Requête Prisma lente (≥ PERF_SEUIL_REQUETE_MS, défaut 500 ms) : `[perf] requête lente` { modele, operation, ms, route? }.
 *   Appelée par le middleware de lib/prisma.ts pour chaque requête (les deux clients, SQL brut compris : modele « sql »).
 * - Page, action serveur ou tâche du worker lente (≥ PERF_SEUIL_PAGE_MS, défaut 2 000 ms) : `[perf] page lente` /
 *   `[perf] action lente` / `[perf] tâche lente` { route, ms, requetes, msBase } (requetes / msBase = requêtes Prisma
 *   faites PENDANT la mesure, par AsyncLocalStorage).
 * JAMAIS de donnée personnelle : nom du modèle, opération, gabarit de route (« /projets/[id] », nom d'action « x.verbe »,
 * nom de tâche), durées et compteurs seulement — ni arguments, ni identifiants, ni SQL.
 * Coût quand rien n'est lent : deux lectures d'horloge et un getStore() par requête, rien d'écrit.
 * Limite connue : une page mesurée couvre son chargement (le corps de la fonction), pas les composants serveur enfants
 * rendus après son `return`.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { journal } from "../journal";

export type GenreMesure = "page" | "action" | "tache";

interface ContexteMesure {
  route: string;
  requetes: number;
  msBase: number;
}

const contexte = new AsyncLocalStorage<ContexteMesure>();

/** Seuil lu une fois (valeur positive), sinon le défaut. Fonction pure (exportée pour les tests). */
export function lireSeuil(brut: string | undefined, defaut: number): number {
  const n = Number(brut);
  return brut !== undefined && brut.trim() !== "" && Number.isFinite(n) && n > 0 ? n : defaut;
}

let seuils: { requete: number; page: number } | null = null;
function seuilsActifs(): { requete: number; page: number } {
  seuils ??= {
    requete: lireSeuil(process.env.PERF_SEUIL_REQUETE_MS, 500),
    page: lireSeuil(process.env.PERF_SEUIL_PAGE_MS, 2000),
  };
  return seuils;
}

/** Tests seulement : relire les seuils (après un changement de process.env). */
export function reinitialiserSeuils(): void {
  seuils = null;
}

const arrondi = (ms: number) => Math.round(ms * 10) / 10;

/** Une requête Prisma vient de finir (appelé par lib/prisma.ts). */
export function noterRequete(modele: string | undefined, operation: string, ms: number): void {
  const ctx = contexte.getStore();
  if (ctx) {
    ctx.requetes++;
    ctx.msBase += ms;
  }
  if (ms >= seuilsActifs().requete) {
    journal.warn("[perf] requête lente", { modele: modele ?? "sql", operation, ms: arrondi(ms), ...(ctx ? { route: ctx.route } : {}) });
  }
}

const LIBELLE: Record<GenreMesure, string> = { page: "page lente", action: "action lente", tache: "tâche lente" };

/**
 * Exécute fn en comptant ses requêtes ; journalise si la durée totale dépasse le seuil. `route` = gabarit SANS
 * identifiant (ex. « /dashboard », « leads.modifier », « poll:planifierFlotte »). Une mesure imbriquée ajoute ses
 * compteurs à la mesure englobante.
 */
export async function mesurer<T>(genre: GenreMesure, route: string, fn: () => Promise<T>): Promise<T> {
  const parent = contexte.getStore();
  const ctx: ContexteMesure = { route, requetes: 0, msBase: 0 };
  const t0 = performance.now();
  try {
    return await contexte.run(ctx, fn);
  } finally {
    const ms = performance.now() - t0;
    if (parent) {
      parent.requetes += ctx.requetes;
      parent.msBase += ctx.msBase;
    }
    if (ms >= seuilsActifs().page) {
      journal.warn(`[perf] ${LIBELLE[genre]}`, { route, ms: arrondi(ms), requetes: ctx.requetes, msBase: arrondi(ctx.msBase) });
    }
  }
}

/** Requêtes comptées dans la mesure en cours (null hors mesure). Tests et diagnostic. */
export function compteurCourant(): { requetes: number; msBase: number } | null {
  const ctx = contexte.getStore();
  return ctx ? { requetes: ctx.requetes, msBase: ctx.msBase } : null;
}
