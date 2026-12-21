/**
 * Connexion de LECTURE du portail : rôle Postgres crm_portail (DATABASE_URL_PORTAIL), qui ne voit
 * QUE les vues du schéma « portail » (app/prisma/portail/portail-base.sql). Aucune table du CRM ne lui est
 * accordée : même une requête fautive ne peut pas lire une marge, un prix interne ou un budget.
 *
 * Chaque lecture se fait dans UNE transaction en lecture seule où l'on pose d'abord le compte
 * (portail.uid), puis le sous-traitant qu'il représente (portail.st) : les vues filtrent
 * elles-mêmes sur ces deux valeurs. Sans elles, les vues ne renvoient rien.
 */
import { Prisma, PrismaClient } from "@prisma/client";

export class PortailFerme extends Error {
  constructor() {
    super("Le portail des sous-traitants n'est pas encore ouvert.");
  }
}

let client: PrismaClient | null = null;

function connexion(): PrismaClient {
  const url = process.env.DATABASE_URL_PORTAIL;
  if (!url) throw new PortailFerme();
  if (!client) client = new PrismaClient({ datasourceUrl: url });
  return client;
}

export interface ComptePortail {
  id: string;
  nom: string;
  courriel: string;
  actif: boolean;
  sous_traitant_id: string | null;
}

/** Requête SQL paramétrée (Prisma.sql) sur les vues du portail. */
export type Requete = <T>(sql: Prisma.Sql) => Promise<T[]>;

export interface Lecteur {
  compte: ComptePortail;
  q: Requete;
}

/**
 * Exécute `fn` pour le compte `uid`. Retourne null si le compte n'existe pas, n'est pas un compte
 * sous-traitant, est désactivé ou ne représente aucun sous-traitant (relu en base À CHAQUE appel :
 * désactiver un compte coupe l'accès à la requête suivante, sans attendre la fin de la session).
 */
export async function lirePortail<T>(uid: string, fn: (l: Lecteur) => Promise<T>): Promise<T | null> {
  return connexion().$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      await tx.$queryRaw`SELECT set_config('portail.uid', ${uid}, true)`;
      const [compte] = await tx.$queryRaw<ComptePortail[]>`SELECT id, nom, courriel, actif, sous_traitant_id FROM portail.compte`;
      if (!compte || !compte.actif || !compte.sous_traitant_id) return null;
      await tx.$queryRaw`SELECT set_config('portail.st', ${compte.sous_traitant_id}, true)`;
      const q: Requete = <R,>(sql: Prisma.Sql) => tx.$queryRaw<R[]>(sql);
      return fn({ compte, q });
    },
    { timeout: 15_000, maxWait: 5_000 },
  );
}
