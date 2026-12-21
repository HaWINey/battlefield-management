/**
 * Réservation atomique des ScheduledJob.
 *
 * Plusieurs déclencheurs appellent le worker (n8n /poll aux 30 s, n8n /jobs à la minute, cron hôte
 * /jobs aux 2 min). Chaque passage RÉSERVE ses jobs en une seule requête :
 *   PENDING → RUNNING, avec `FOR UPDATE SKIP LOCKED`
 * → un job n'est jamais pris par deux passages en même temps (fini les doubles textos/courriels).
 *
 * Métadonnées techniques rangées dans le payload (pas de colonne ajoutée : un retour en arrière vers
 * une image plus ancienne reste possible sans toucher au schéma) :
 *   _reserveA : ISO de la réservation (sert à récupérer un job resté RUNNING après un plantage)
 *   _essais   : nombre d'échecs consécutifs
 *   _erreur   : dernier message d'erreur (tronqué)
 *
 * Étape 7 (R8, T7.10) : ces requêtes sont de la PLATEFORME — elles portent sur les jobs de TOUTES
 * les organisations (un seul répartiteur), par id ou par état, jamais par organisation. Chaque job
 * rendu porte son organizationId ; le répartiteur exécute son handler dans cette organisation.
 * Ne pas y ajouter de filtre d'organisation (un job d'une organisation ne serait plus jamais pris).
 */
import { Prisma, type ScheduledJob } from "@prisma/client";
import { prismaPlateforme } from "@/lib/prisma";

/** Un job RUNNING depuis plus longtemps est considéré abandonné (plantage, redémarrage) et remis en file. */
export const DELAI_BLOCAGE_MS = 15 * 60_000;
/** Après ce nombre d'échecs consécutifs, le job passe FAILED et l'admin est alerté. */
export const ESSAIS_MAX = 5;

/** Délai avant le prochain essai : 2, 4, 8, 16 min… (plafonné à 1 h). */
export function delaiReessaiMs(essais: number): number {
  return Math.min(2 ** essais, 60) * 60_000;
}

/**
 * Jobs du CYCLE DE VIE d'une entreprise (module 13 R17) : les seuls exécutés pour une entreprise suspendue ou fermée
 * (export de ses données, expiration de l'export, échéance de la suppression — qui ne supprime rien elle-même).
 */
export const TYPES_JOBS_CYCLE_DE_VIE = ["EXPORT_ORGANISATION", "EXPIRATION_EXPORT", "ECHEANCE_SUPPRESSION"] as const;

/**
 * Réserve jusqu'à `max` jobs dus (PENDING, runAt passé), les plus anciens d'abord.
 * Module 13 R15/R17 : les jobs d'une entreprise SUSPENDUE ou FERMÉE ne sont pas pris (ils restent PENDING, intacts,
 * et repartent à la réactivation), sauf ceux de son cycle de vie. Ce n'est pas un filtre d'organisation : tout job
 * d'une entreprise active reste pris comme avant (Exemple : jamais suspendue).
 */
export async function reserverJobsDus(max = 20, maintenant = new Date()): Promise<ScheduledJob[]> {
  return prismaPlateforme.$queryRaw<ScheduledJob[]>`
    UPDATE "ScheduledJob" AS j
       SET status = 'RUNNING',
           payload = j.payload || jsonb_build_object('_reserveA', ${maintenant.toISOString()}::text)
     WHERE j.id IN (
       SELECT s.id FROM "ScheduledJob" s
        WHERE s.status = 'PENDING' AND s."runAt" <= ${maintenant}
          AND (s.type IN (${Prisma.join([...TYPES_JOBS_CYCLE_DE_VIE])})
               OR NOT EXISTS (SELECT 1 FROM "Organization" o WHERE o.id = s."organizationId" AND o.statut IN ('SUSPENDUE', 'FERMEE')))
        ORDER BY s."runAt" ASC
        LIMIT ${max}
        FOR UPDATE SKIP LOCKED
     )
 RETURNING j.*`;
}

/**
 * Fin normale d'un job. Les handlers qui se replanifient remettent eux-mêmes PENDING (ou CANCELLED) :
 * on ne touche qu'aux jobs encore RUNNING. `reporte` = le job doit revenir en file (PENDING).
 */
export async function terminerJob(id: string, reporte: boolean): Promise<void> {
  await prismaPlateforme.$executeRaw`
    UPDATE "ScheduledJob"
       SET status = CASE WHEN status = 'RUNNING' THEN ${reporte ? "PENDING" : "DONE"}::text ELSE status END,
           payload = payload - '_essais' - '_erreur'
     WHERE id = ${id}`;
}

/** Module 13 : limite atteinte (quota du jour / du mois) → le job attend que la limite reparte, sans compter d'essai. */
export async function reporterJob(id: string, runAt: Date, message: string): Promise<void> {
  await prismaPlateforme.$executeRaw`
    UPDATE "ScheduledJob"
       SET status = CASE WHEN status = 'RUNNING' THEN 'PENDING' ELSE status END,
           "runAt" = ${runAt},
           payload = payload || jsonb_build_object('_erreur', ${message.slice(0, 300)}::text)
     WHERE id = ${id}`;
}

/** Échec : nouvel essai différé, ou FAILED après ESSAIS_MAX. Retourne l'état final. */
export async function echecJob(
  job: Pick<ScheduledJob, "id" | "payload">,
  erreur: unknown,
  maintenant = new Date(),
  /** Erreur qu'un nouvel essai ne corrigera pas (ex. boîte courriel non connectée) : FAILED tout de suite. */
  definitif: boolean = false,
): Promise<{ statut: "PENDING" | "FAILED"; essais: number }> {
  const precedent = Number((job.payload as Record<string, unknown> | null)?._essais ?? 0) || 0;
  const essais = precedent + 1;
  const statut = definitif || essais >= ESSAIS_MAX ? "FAILED" : "PENDING";
  const message = (erreur instanceof Error ? erreur.message : String(erreur)).slice(0, 300);
  const runAt = new Date(maintenant.getTime() + delaiReessaiMs(essais));
  await prismaPlateforme.$executeRaw`
    UPDATE "ScheduledJob"
       SET status = ${statut}::text,
           "runAt" = CASE WHEN ${statut}::text = 'PENDING' THEN ${runAt} ELSE "runAt" END,
           payload = payload || jsonb_build_object('_essais', ${essais}::int, '_erreur', ${message}::text, '_definitif', ${definitif}::boolean)
     WHERE id = ${job.id}`;
  return { statut, essais };
}

/** Remet en file les jobs restés RUNNING trop longtemps (serveur redémarré pendant le traitement). */
export async function recupererJobsBloques(maintenant = new Date()): Promise<number> {
  const seuil = new Date(maintenant.getTime() - DELAI_BLOCAGE_MS).toISOString();
  return prismaPlateforme.$executeRaw`
    UPDATE "ScheduledJob"
       SET status = 'PENDING'
     WHERE status = 'RUNNING'
       AND payload->>'_reserveA' < ${seuil}`;
}
