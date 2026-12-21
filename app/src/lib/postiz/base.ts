import { Prisma, PrismaClient } from "@prisma/client";

/**
 * Connexion à la BASE de Postiz (lot I2) — postiz-postgres, base postiz-db-local, par POSTIZ_DATABASE_URL.
 * Postiz n'a pas d'API d'administration et ses inscriptions publiques sont fermées : le CRM crée lui-même l'espace d'une
 * entreprise (décision de l'admin, 2026-11-20). Aucune nouvelle dépendance : un PrismaClient distinct, SQL brut seulement
 * (le schéma Prisma du CRM ne décrit pas Postiz). Variable absente → fonction désactivée (basePostiz() = null).
 */

export interface RequetesPostiz {
  lire<T>(sql: Prisma.Sql): Promise<T[]>;
  ecrire(sql: Prisma.Sql): Promise<number>;
}

export interface BasePostiz {
  /** Tout dans UNE transaction (tout ou rien). */
  transaction<T>(f: (q: RequetesPostiz) => Promise<T>): Promise<T>;
}

const globalPostiz = globalThis as unknown as { basePostiz?: { url: string; client: PrismaClient } };

/** Client vers une base Postiz donnée (tests : base jetable). */
export function basePostizDepuis(url: string): BasePostiz & { fermer(): Promise<void> } {
  const client = new PrismaClient({ datasources: { db: { url } }, log: ["error"] });
  return enveloppe(client);
}

function enveloppe(client: PrismaClient): BasePostiz & { fermer(): Promise<void> } {
  return {
    transaction: (f) =>
      client.$transaction(
        (tx) => f({ lire: <T,>(sql: Prisma.Sql) => tx.$queryRaw<T[]>(sql), ecrire: (sql: Prisma.Sql) => tx.$executeRaw(sql) }),
        { timeout: 20_000 },
      ),
    fermer: () => client.$disconnect(),
  };
}

/** Base de Postiz du serveur ; null = POSTIZ_DATABASE_URL absente (création d'espace désactivée). */
export function basePostiz(): BasePostiz | null {
  const url = process.env.POSTIZ_DATABASE_URL?.trim();
  if (!url) return null;
  if (globalPostiz.basePostiz?.url !== url) {
    globalPostiz.basePostiz?.client.$disconnect().catch(() => undefined);
    globalPostiz.basePostiz = { url, client: new PrismaClient({ datasources: { db: { url } }, log: ["error"] }) };
  }
  return enveloppe(globalPostiz.basePostiz.client);
}
