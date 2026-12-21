/**
 * Plafond MENSUEL des appels à Google Places (payants). Même principe que
 * lib/ia-quota.ts : une entrée « Appel Google Places — … » par appel dans
 * l'AuditLog, comptée AVANT l'appel (aucune table, aucune migration).
 * Mois du Québec (remis à zéro le 1er à minuit, heure de l'Est).
 * Deux recherches simultanées peuvent dépasser d'un appel ou deux : accepté.
 */

import { prismaPlateforme } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { debutJourQuebec } from "@/lib/ia-quota";

export const PREFIXE_APPEL_PLACES = "Appel Google Places —";

export function plafondPlacesMois(): number {
  const n = Number(process.env.PLACES_MAX_APPELS_MOIS);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 100;
}

/** Le 1er du mois courant à minuit, heure du Québec (en instant UTC). */
export function debutMoisQuebec(maintenant = new Date()): Date {
  const jour = Number(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", day: "numeric" }).format(maintenant),
  );
  // Midi d'aujourd'hui moins (jour − 1) jours = midi du 1er (à l'abri des changements d'heure).
  const midiDu1er = new Date(debutJourQuebec(maintenant).getTime() + 12 * 3_600_000 - (jour - 1) * 86_400_000);
  return debutJourQuebec(midiDu1er);
}

/**
 * Appels du mois, TOUTES organisations confondues : la clé Google Places est celle de la PLATEFORME
 * (étape 7, lot 6), son plafond est commun. Chaque appel reste journalisé dans l'organisation active.
 */
export async function appelsPlacesDuMois(maintenant = new Date()): Promise<number> {
  const [{ n }] = await prismaPlateforme.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM "AuditLog"
     WHERE "entityType" = 'USER' AND starts_with(summary, ${PREFIXE_APPEL_PLACES}) AND "createdAt" >= ${debutMoisQuebec(maintenant)}`;
  return n;
}

/** À appeler JUSTE AVANT chaque appel. false = plafond atteint (rien n'est compté). */
export async function reserverAppelPlaces(
  user: { id: string; name?: string | null; email?: string | null },
  requete: string,
  maintenant = new Date(),
): Promise<boolean> {
  if ((await appelsPlacesDuMois(maintenant)) >= plafondPlacesMois()) return false;
  const { db, orgId } = await prismaOrg();
  await db.auditLog.create({
    data: {
      organizationId: orgId,
      entityType: "USER",
      entityId: user.id,
      action: "CREATE",
      userId: user.id,
      userName: user.name ?? user.email ?? "—",
      summary: `${PREFIXE_APPEL_PLACES} ${requete.slice(0, 120)}`,
      changes: { requete },
    },
  });
  return true;
}
