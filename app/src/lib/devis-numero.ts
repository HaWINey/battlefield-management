/**
 * Numérotation des devis SOU-AAAA-NNNN — SEUL endroit qui fabrique un numéro.
 *
 * Règle (décision de l'admin, 2026-10-16) : PLUS GRAND numéro existant de l'année + 1.
 * Une suppression laisse un trou (inoffensif) ; on ne renumérote jamais.
 * Avant : « nombre de devis de l'année + 1 » → après la suppression de SOU-2026-0036,
 * le calcul redonnait SOU-2026-0043 (déjà pris) et TOUTE création échouait.
 *
 * Concurrence : le numéro est calculé ET le devis inséré dans la MÊME transaction,
 * sous un verrou transactionnel PostgreSQL (pg_advisory_xact_lock) : deux créations
 * simultanées passent l'une après l'autre. Le verrou est libéré à la fin de la
 * transaction (validée ou annulée). Filet : une seule nouvelle tentative si le numéro
 * est pris quand même (ex. ancien conteneur encore actif pendant un déploiement).
 *
 * Multi-entreprise (étape 7, lot 5) : séquence PAR ORGANISATION (unique (organizationId, numero)) ;
 * une nouvelle organisation commence à SOU-AAAA-0001, celle de Exemple continue. Verrou à deux clés
 * (constante, hashtext(organisation)) : deux organisations ne s'attendent pas.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";

/** Clé du verrou (constante arbitraire, propre aux numéros de devis). */
const VERROU_NUMERO_DEVIS = 724_310_016;

export const prefixeDevis = (annee: number) => `SOU-${annee}-`;

/** Numéro suivant à partir des numéros existants de l'année (purement calculé). */
export function numeroSuivant(numeros: string[], annee: number): string {
  const prefixe = prefixeDevis(annee);
  const motif = new RegExp(`^${prefixe}(\\d+)$`);
  let max = 0;
  for (const n of numeros) {
    const m = motif.exec(n);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefixe}${String(max + 1).padStart(4, "0")}`;
}

export class NumeroDevisPrisError extends Error {}

const estCollisionNumero = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError &&
  e.code === "P2002" &&
  JSON.stringify(e.meta?.target ?? "").includes("numero");

/**
 * Exécute `creer(tx, numero, organizationId)` dans une transaction qui attribue le numéro sous verrou.
 * `tx` est enveloppé dans l'organisation (défaut : organisation active). Tout ce que fait `creer`
 * avec `tx` est annulé si quoi que ce soit échoue.
 */
export async function avecNumeroDevis<T>(
  creer: (tx: Prisma.TransactionClient, numero: string, organizationId: string) => Promise<T>,
  annee: number = new Date().getFullYear(),
  organizationId?: string,
): Promise<T> {
  const orgId = organizationId ?? (await getOrgId());
  const essai = () =>
    prismaPourOrg(prisma, orgId).$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${VERROU_NUMERO_DEVIS}::int, hashtext(${orgId}))`;
      const existants = await tx.quote.findMany({
        where: { organizationId: orgId, numero: { startsWith: prefixeDevis(annee) } },
        select: { numero: true },
      });
      return creer(tx, numeroSuivant(existants.map((q) => q.numero), annee), orgId);
    }, { maxWait: 10_000, timeout: 20_000 });
  try {
    return await essai();
  } catch (e) {
    if (!estCollisionNumero(e)) throw e;
    try {
      return await essai(); // une seule nouvelle tentative
    } catch (e2) {
      if (estCollisionNumero(e2)) throw new NumeroDevisPrisError("numéro de devis déjà pris");
      throw e2;
    }
  }
}

/** Régénération d'une soumission existante qui échoue (le numéro ne change pas). */
export const MESSAGE_ECHEC_REGENERATION =
  "La soumission n'a pas pu être régénérée. Rien n'a été modifié ; vous pouvez réessayer. Si le problème revient, avisez l'admin.";

/** Message affiché à l'utilisateur quand la création d'un devis échoue (jamais le texte technique). */
export function messageEchecCreationDevis(e: unknown): string {
  if (e instanceof NumeroDevisPrisError) {
    return "La soumission n'a pas pu être créée : le numéro attribué venait d'être pris par une autre soumission. Rien n'a été enregistré. Réessayez — un nouveau numéro sera attribué.";
  }
  return "La soumission n'a pas pu être créée. Rien n'a été enregistré ; vous pouvez réessayer. Si le problème revient, avisez l'admin.";
}
