import { Prisma } from "@prisma/client";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { stockage } from "@/lib/storage";
import { ORG_OPERATEUR_ID } from "./parametres";

/**
 * Suppression DÉFINITIVE d'une entreprise (module 13 R17, Loi 25). N'est appelée QUE par la console, après la
 * confirmation explicite du SUPER_ADMIN (lib/console/cycle.ts : supprimerEntreprise) — jamais par un job.
 *
 * Base : une seule transaction (propriétaire de la base, rôle de la plateforme) en `session_replication_role = replica`
 * (déclencheurs et clés étrangères suspendus LE TEMPS DE LA TRANSACTION : le journal comptable immuable et les
 * RESTRICT entre tables de l'entreprise ne bloquent pas), qui efface, dans CHAQUE table ayant une colonne
 * « organizationId », les lignes `WHERE "organizationId" = <entreprise>` — rien d'autre —, puis ses annonces et la
 * ligne Organization. Aucune requête ne vise une autre organisation (test : suppression.int.test.ts, RLS compris).
 * Le journal de la plateforme (PlatformAccessLog, immuable) garde la trace de l'entreprise.
 *
 * Comptes : ceux qui n'avaient accès qu'à cette entreprise (et ses comptes du portail) sont ANONYMISÉS (courriel,
 * nom, mot de passe, 2FA, journal de connexion) plutôt que supprimés : aucun effet possible sur une autre organisation.
 * Fichiers : tout « <org>/… » du stockage, après la base.
 */

export class SuppressionRefusee extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SuppressionRefusee";
  }
}

export interface BilanSuppression {
  lignes: Record<string, number>;
  comptesAnonymises: number;
  fichiersEffaces: boolean;
}

/** Tables (base) ayant une colonne « organizationId ». */
export async function tablesAvecOrganisation(): Promise<string[]> {
  const t = await prismaPlateforme.$queryRaw<{ t: string }[]>`
    SELECT c.table_name AS t FROM information_schema.columns c
      JOIN information_schema.tables x ON x.table_schema = c.table_schema AND x.table_name = c.table_name
     WHERE c.table_schema = 'public' AND c.column_name = 'organizationId' AND x.table_type = 'BASE TABLE'
     ORDER BY 1`;
  return t.map((r) => r.t);
}

export async function purgerOrganisation(orgId: string): Promise<BilanSuppression> {
  if (!orgId || orgId === ORG_OPERATEUR_ID) throw new SuppressionRefusee("L'organisation opératrice ne peut jamais être supprimée.");
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { estOperateur: true, statut: true } });
  if (!org) throw new SuppressionRefusee("Entreprise introuvable.");
  if (org.estOperateur) throw new SuppressionRefusee("L'organisation opératrice ne peut jamais être supprimée.");
  if (org.statut !== "FERMEE") throw new SuppressionRefusee("Seule une entreprise fermée peut être supprimée.");

  // Comptes à anonymiser : membres dont TOUS les Membership sont dans cette entreprise, et comptes du portail de ses
  // sous-traitants. Jamais un compte de la plateforme.
  const membres = await prisma.membership.findMany({ where: { organizationId: orgId }, select: { userId: true } });
  const ids = membres.map((m) => m.userId);
  const ailleurs = ids.length
    ? await prisma.membership.findMany({ where: { userId: { in: ids }, organizationId: { not: orgId } }, select: { userId: true } })
    : [];
  const garder = new Set(ailleurs.map((m) => m.userId));
  const sousTraitants = await prismaPlateforme.$queryRaw<{ id: string }[]>`SELECT id FROM "SousTraitant" WHERE "organizationId" = ${orgId}`;
  const portail = sousTraitants.length
    ? await prisma.user.findMany({ where: { sousTraitantId: { in: sousTraitants.map((s) => s.id) } }, select: { id: true } })
    : [];
  const aAnonymiser = [...new Set([...ids.filter((i) => !garder.has(i)), ...portail.map((u) => u.id)])];
  const comptes = aAnonymiser.length
    ? (await prisma.user.findMany({ where: { id: { in: aAnonymiser }, platformRole: null }, select: { id: true } })).map((u) => u.id)
    : [];

  const tables = await tablesAvecOrganisation();
  const lignes: Record<string, number> = {};
  await prismaPlateforme.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`);
      for (const t of tables) {
        lignes[t] = await tx.$executeRaw(Prisma.sql`DELETE FROM ${Prisma.raw(`"${t.replace(/"/g, "")}"`)} WHERE "organizationId" = ${orgId}`);
      }
      lignes.Annonce = await tx.$executeRaw`DELETE FROM "Annonce" WHERE "orgCibleId" = ${orgId}`;
      await tx.$executeRaw`UPDATE "WaitlistEntry" SET "orgCreeeId" = NULL WHERE "orgCreeeId" = ${orgId}`;
      const n = await tx.$executeRaw`DELETE FROM "Organization" WHERE id = ${orgId} AND "estOperateur" = false AND statut = 'FERMEE'`;
      if (n !== 1) throw new SuppressionRefusee("Entreprise introuvable ou plus fermée : rien n'a été supprimé.");
      lignes.Organization = n;
    },
    { timeout: 300_000, maxWait: 30_000 },
  );

  // Comptes : anonymisés (hors transaction, mode normal : clés étrangères actives).
  for (const id of comptes) {
    await prisma.$transaction([
      prisma.userTwoFactor.deleteMany({ where: { userId: id } }),
      prisma.loginEvent.deleteMany({ where: { userId: id } }),
      prisma.user.update({
        where: { id },
        data: { email: `supprime-${id}@supprime.invalid`, name: "Compte supprimé", passwordHash: "!", active: false, sousTraitantId: null },
      }),
    ]).catch((e) => journal.error(`[suppression] anonymisation du compte ${id} impossible`, e));
  }

  // Fichiers : tout l'espace « <org>/ » (hors quota : l'entreprise n'existe plus).
  let fichiersEffaces = true;
  await stockage(orgId, { sansQuota: true })
    .deletePrefix(`${orgId}/`)
    .catch((e) => {
      fichiersEffaces = false;
      journal.error(`[suppression] fichiers de ${orgId} non effacés`, e);
    });
  return { lignes, comptesAnonymises: comptes.length, fichiersEffaces };
}
