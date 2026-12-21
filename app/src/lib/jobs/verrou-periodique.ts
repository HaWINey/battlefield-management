import { journal } from "@/lib/journal";
import { prismaPlateforme } from "@/lib/prisma";

/**
 * Verrou des tâches périodiques du worker (L2B-40). /api/worker/jobs est appelé par n8n (chaque minute) ET par le cron
 * de l'hôte (minutes paires) : les deux appels tombent à la même seconde. La réservation des jobs est déjà atomique
 * (FOR UPDATE SKIP LOCKED) ; les tâches périodiques (archivage, scanneurs Gmail, courriels du chat, résumé, après-RDV…)
 * ne l'étaient pas → courriels ou alertes en double.
 *
 * Verrou CONSULTATIF transactionnel de Postgres (pg_try_advisory_xact_lock) : aucune table, aucun index. Le pool de
 * Prisma ne garantit pas la même connexion entre deux requêtes, donc pas de pg_try_advisory_lock de session : la
 * transaction garde sa connexion pendant tout `fn` et le verrou tombe tout seul à sa fin (fin normale, erreur, délai
 * dépassé ou connexion perdue). Le second appelant n'attend pas : il saute (`fait: false`).
 */

/** Durée maximale de la transaction qui tient le verrou (au-delà, Prisma la ferme et le verrou est relâché). */
const DUREE_MAX_MS = 10 * 60_000;

export type ResultatVerrou<T> = { fait: true; valeur: T } | { fait: false };

export async function uneSeuleFois<T>(cle: string, fn: () => Promise<T>, dureeMaxMs: number = DUREE_MAX_MS): Promise<ResultatVerrou<T>> {
  let resultat = { fait: false } as ResultatVerrou<T>;
  try {
    await prismaPlateforme.$transaction(
      async (tx) => {
        const r = await tx.$queryRaw<{ pris: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtext(${`worker:${cle}`}::text)) AS pris`;
        if (!r[0]?.pris) return;
        resultat = { fait: true, valeur: await fn() };
      },
      { maxWait: 10_000, timeout: dureeMaxMs },
    );
  } catch (e) {
    // Travail fait, mais la transaction n'a pas pu se fermer proprement (délai dépassé) : le verrou est déjà relâché.
    if (resultat.fait) {
      journal.warn(`[worker] verrou « ${cle} » relâché après le délai :`, (e as Error).message);
      return resultat;
    }
    throw e;
  }
  return resultat;
}
