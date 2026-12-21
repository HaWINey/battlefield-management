/**
 * État de santé du CRM (route /api/health, healthcheck Docker, surveillance externe).
 *  - base : la base répond ;
 *  - file : jobs dus depuis plus de 15 min encore PENDING (le worker ne passe plus ?),
 *           jobs FAILED des dernières 24 h, jobs RUNNING bloqués ;
 *  - integrations : compteurs d'échecs consécutifs tenus par suivreSante (AppSetting « sante:* »).
 */
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { DELAI_BLOCAGE_MS } from "@/lib/jobs/reservation";
import { coutIaDuMois } from "@/lib/llm";
import { reglagesPlateforme } from "@/lib/reglages";

export const RETARD_MAX_MS = 15 * 60_000;

export interface EtatSante {
  ok: boolean;
  base: boolean;
  file?: { enRetard: number; plusVieuxRetardMin: number | null; echoues24h: number; bloques: number };
  integrations?: { cle: string; echecs: number }[];
  /** Coût IA (OpenRouter) cumulé du mois en cours, USD. */
  iaMois?: { totalUsd: number; parOutil: Record<string, number> };
  problemes: string[];
  demarreLe: string;
}

const DEMARRAGE = new Date().toISOString();

export async function etatSante(maintenant = new Date()): Promise<EtatSante> {
  const problemes: string[] = [];
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    return { ok: false, base: false, problemes: ["base de données injoignable"], demarreLe: DEMARRAGE };
  }
  const seuilRetard = new Date(maintenant.getTime() - RETARD_MAX_MS);
  // Étape 7 (lot 6) : la file est celle de la PLATEFORME (un seul répartiteur) → jobs de TOUTES les
  // organisations, en SQL brut (lecture seule, mêmes critères qu'avant). Santé et coût IA : plateforme.
  const seuilEchec = new Date(maintenant.getTime() - 24 * 3600_000);
  const seuilBlocage = new Date(maintenant.getTime() - DELAI_BLOCAGE_MS).toISOString();
  const [[file], integrations, iaMois] = await Promise.all([
    prismaPlateforme.$queryRaw<{ enRetard: number; plusVieux: Date | null; echoues24h: number; bloques: number }[]>`
      SELECT count(*) FILTER (WHERE j.status = 'PENDING' AND j."runAt" < ${seuilRetard} AND NOT o.inactive)::int AS "enRetard",
             min(j."runAt") FILTER (WHERE j.status = 'PENDING' AND j."runAt" < ${seuilRetard} AND NOT o.inactive) AS "plusVieux",
             count(*) FILTER (WHERE j.status = 'FAILED' AND j."runAt" > ${seuilEchec} AND coalesce(j.payload->>'_definitif', 'false') <> 'true')::int AS "echoues24h",
             count(*) FILTER (WHERE j.status = 'RUNNING' AND j.payload->>'_reserveA' < ${seuilBlocage})::int AS "bloques"
        FROM "ScheduledJob" j
        -- Entreprise suspendue ou fermée : ses jobs restent en file VOLONTAIREMENT (reservation.ts), pas un retard.
        -- Échec « définitif » (boîte absente, fonction non incluse, intégration absente) : configuration, pas une panne.
        CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM "Organization" x WHERE x.id = j."organizationId" AND x.statut IN ('SUSPENDUE', 'FERMEE')) AS inactive) o`,
    reglagesPlateforme().parPrefixe("sante:"),
    coutIaDuMois(maintenant, { plateforme: true }).catch(() => ({ totalUsd: 0, parOutil: {} })),
  ]);
  const { enRetard, echoues24h, bloques } = file;
  const plusVieux = file.plusVieux ? { runAt: new Date(file.plusVieux) } : null;

  const plusVieuxRetardMin = plusVieux ? Math.round((maintenant.getTime() - plusVieux.runAt.getTime()) / 60000) : null;
  if (enRetard > 0) problemes.push(`${enRetard} tâche(s) en retard (la plus vieille : ${plusVieuxRetardMin} min)`);
  if (echoues24h > 0) problemes.push(`${echoues24h} tâche(s) abandonnée(s) (FAILED) en 24 h`);
  if (bloques > 0) problemes.push(`${bloques} tâche(s) bloquée(s) en cours`);
  const integ = integrations.map((s) => ({ cle: s.key.slice("sante:".length), echecs: Number(s.value) || 0 }));
  for (const i of integ) if (i.echecs >= 3) problemes.push(`intégration « ${i.cle} » en échec (${i.echecs} fois de suite)`);

  return {
    ok: problemes.length === 0,
    base: true,
    file: { enRetard, plusVieuxRetardMin, echoues24h, bloques },
    integrations: integ,
    iaMois,
    problemes,
    demarreLe: DEMARRAGE,
  };
}
