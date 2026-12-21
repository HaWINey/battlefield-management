import { invaliderCacheOrganisation } from "@/lib/cache/organisation";
import { Prisma, type EtatLiaisonPub, type LiaisonPub, type TypeLiaisonPub } from "@prisma/client";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import {
  DESCRIPTION_TYPE,
  ETATS_VIVANTS,
  estReserve,
  estVivante,
  normaliserNumero,
  numerosLisibles,
  typesDe,
  type NumerosPub,
  type PlateformeLiaison,
} from "./liaisons-pub";

/**
 * Stockage des liaisons pub (lots I4 / I3) : table LiaisonPub, scopée par organisation (RLS).
 *  - côté ENTREPRISE : toujours par prismaPourOrg(prisma, orgId) → elle ne voit que SES liaisons ;
 *  - côté PLATEFORME (console, webhook Lead Ads, synchro) : SQL brut sur prismaPlateforme, volontairement toutes les
 *    organisations (unicité, organisation d'une page, liste des demandes), en LECTURE ; toute écriture repasse par
 *    prismaPourOrg de l'organisation de la ligne.
 * Unicité : index (type, numeroActif) + contrainte numeroActif = numero tant que la liaison vit (migration
 * 20261120160000_liaisons_pub). Les numéros de Exemple (.env) et le MCC sont réservés (estReserve).
 */

export const MSG_NUMERO_PRIS = "Ce numéro est déjà lié à une autre entreprise. Si c'est bien le vôtre, contactez le soutien de Battlefield.";

export interface Auteur {
  id: string;
  nom?: string | null;
}

/** Liaisons de l'organisation (toutes, les plus récentes d'abord). */
export async function liaisonsDe(orgId: string): Promise<LiaisonPub[]> {
  return prismaPourOrg(prisma, orgId).liaisonPub.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "desc" } });
}

/** Numéros LISIBLES (liaisons ACTIVE) de l'organisation. Opératrice : aucun (ses comptes sont dans .env). */
export async function numerosPubDe(orgId: string): Promise<NumerosPub> {
  if (orgId === ORG_OPERATEUR_ID) return {};
  const l = await prismaPourOrg(prisma, orgId).liaisonPub.findMany({
    where: { organizationId: orgId, etat: "ACTIVE" },
    select: { type: true, numero: true, etat: true },
    orderBy: { createdAt: "asc" },
  });
  return numerosLisibles(l);
}

/** Organisation (et état) qui détient ce numéro, toutes organisations confondues ; null = libre. */
export async function detenteurDuNumero(type: TypeLiaisonPub, numero: string): Promise<{ organizationId: string; etat: EtatLiaisonPub; id: string } | null> {
  const r = await prismaPlateforme.$queryRaw<{ organizationId: string; etat: EtatLiaisonPub; id: string }[]>`
    SELECT "organizationId", "etat", "id" FROM "LiaisonPub"
    WHERE "type" = ${type}::"TypeLiaisonPub" AND "numeroActif" = ${numero} LIMIT 1`;
  return r[0] ?? null;
}

/**
 * L'entreprise DEMANDE la liaison d'un numéro. Rien n'est lu chez Google / Meta : la demande attend l'approbation
 * de l'opératrice. Refus : format, numéro réservé (Exemple / MCC), numéro déjà détenu par une autre entreprise,
 * demande vivante du même type déjà là.
 */
export async function demanderLiaison(
  orgId: string,
  type: TypeLiaisonPub,
  saisie: string,
  auteur: Auteur,
  env: Record<string, string | undefined> = process.env,
): Promise<{ ok: true; liaison: LiaisonPub } | { ok: false; error: string }> {
  if (orgId === ORG_OPERATEUR_ID) return { ok: false, error: "Comptes de l'opératrice : configuration du serveur." };
  const n = normaliserNumero(type, saisie);
  if (!n.ok) return n;
  if (estReserve(type, n.numero, env)) return { ok: false, error: MSG_NUMERO_PRIS };
  const db = prismaPourOrg(prisma, orgId);
  const enCours = await db.liaisonPub.findFirst({ where: { organizationId: orgId, type, etat: { in: [...ETATS_VIVANTS] } }, select: { numero: true } });
  if (enCours) {
    return enCours.numero === n.numero
      ? { ok: false, error: "Ce numéro est déjà demandé ou lié pour votre entreprise." }
      : { ok: false, error: `Une liaison « ${DESCRIPTION_TYPE[type].libelle} » existe déjà : retirez-la avant d'en demander une autre.` };
  }
  const detenteur = await detenteurDuNumero(type, n.numero);
  if (detenteur) return { ok: false, error: MSG_NUMERO_PRIS };
  try {
    const liaison = await db.liaisonPub.create({
      data: {
        organizationId: orgId,
        type,
        numero: n.numero,
        numeroActif: n.numero,
        etat: "DEMANDEE",
        demandeParId: auteur.id,
        demandeParNom: auteur.nom?.slice(0, 200) ?? null,
      },
    });
    return { ok: true, liaison };
  } catch (e) {
    // Course entre deux demandes simultanées : l'index unique tranche.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false, error: MSG_NUMERO_PRIS };
    throw e;
  }
}

/** Liaison d'une organisation par id (null si elle n'est pas à elle). */
export async function liaisonDe(orgId: string, id: string): Promise<LiaisonPub | null> {
  return prismaPourOrg(prisma, orgId).liaisonPub.findFirst({ where: { organizationId: orgId, id } });
}

/** Mise à jour d'une liaison DANS son organisation. Passer à REFUSEE / RETIREE libère le numéro. */
export async function majLiaison(
  orgId: string,
  id: string,
  data: Omit<Prisma.LiaisonPubUpdateManyMutationInput, "numero" | "numeroActif" | "type">,
): Promise<LiaisonPub | null> {
  const db = prismaPourOrg(prisma, orgId);
  const etat = data.etat as EtatLiaisonPub | undefined;
  const actuelle = await db.liaisonPub.findFirst({ where: { organizationId: orgId, id }, select: { numero: true } });
  if (!actuelle) return null;
  const numeroActif = etat === undefined ? undefined : estVivante(etat) ? actuelle.numero : null;
  await db.liaisonPub.updateMany({ where: { organizationId: orgId, id }, data: { ...data, ...(numeroActif !== undefined ? { numeroActif } : {}) } });
  // Comptes pub de l'entreprise changés : état Meta et statistiques en cache relus (lib/cache/organisation.ts).
  invaliderCacheOrganisation(orgId, "*");
  return db.liaisonPub.findFirst({ where: { organizationId: orgId, id } });
}

// ── Plateforme (console, webhook, synchro) ─────────────────────────────────────

export interface LiaisonPlateforme extends LiaisonPub {
  organisationNom: string;
}

/** Toutes les liaisons (console) ; `vivantes` = demandées → actives seulement. */
export async function listerLiaisonsPlateforme(opts: { vivantes?: boolean; limite?: number } = {}): Promise<LiaisonPlateforme[]> {
  const limite = Math.min(opts.limite ?? 300, 1000);
  return opts.vivantes
    ? prismaPlateforme.$queryRaw<LiaisonPlateforme[]>`
        SELECT l.*, o."nom" AS "organisationNom" FROM "LiaisonPub" l JOIN "Organization" o ON o."id" = l."organizationId"
        WHERE l."numeroActif" IS NOT NULL ORDER BY (l."etat" = 'DEMANDEE') DESC, l."updatedAt" DESC LIMIT ${limite}`
    : prismaPlateforme.$queryRaw<LiaisonPlateforme[]>`
        SELECT l.*, o."nom" AS "organisationNom" FROM "LiaisonPub" l JOIN "Organization" o ON o."id" = l."organizationId"
        ORDER BY (l."etat" = 'DEMANDEE') DESC, l."updatedAt" DESC LIMIT ${limite}`;
}

/** Une liaison par id, quelle que soit son organisation (console). */
export async function liaisonPlateforme(id: string): Promise<LiaisonPlateforme | null> {
  const r = await prismaPlateforme.$queryRaw<LiaisonPlateforme[]>`
    SELECT l.*, o."nom" AS "organisationNom" FROM "LiaisonPub" l JOIN "Organization" o ON o."id" = l."organizationId"
    WHERE l."id" = ${id} LIMIT 1`;
  return r[0] ?? null;
}

/** Organisation d'une liaison ACTIVE de ce type et ce numéro (webhook Lead Ads : page → entreprise). */
export async function orgDuNumeroActif(type: TypeLiaisonPub, numero: string): Promise<{ organizationId: string; etat: EtatLiaisonPub } | null> {
  const d = await detenteurDuNumero(type, numero);
  return d ? { organizationId: d.organizationId, etat: d.etat } : null;
}

/**
 * Le numéro (page, compte) a-t-il DÉJÀ été lié à une autre compagnie que l'opératrice, quel que soit l'état de la liaison
 * (retirée, refusée, en attente) ? Sert aux canaux entrants : un numéro qui a appartenu à quelqu'un ne retombe JAMAIS
 * chez l'opératrice par défaut (vague 21, lib/organisation/canaux.ts).
 */
export async function numeroDejaLieAilleurs(type: TypeLiaisonPub, numero: string): Promise<boolean> {
  const r = await prismaPlateforme.$queryRaw<{ n: bigint }[]>`
    SELECT count(*) AS n FROM "LiaisonPub" l WHERE l."type"::text = ${type} AND l."numero" = ${numero} AND l."organizationId" <> ${ORG_OPERATEUR_ID}`;
  return Number(r[0]?.n ?? 0) > 0;
}

/**
 * Organisations (non suspendues ni fermées, hors opératrice) qui ont au moins une liaison ACTIVE de ces types
 * (plateforme entière par défaut). Synchro : Google = compte client ; Meta = compte publicitaire.
 */
export async function organisationsAvecLiaisonActive(plateforme: PlateformeLiaison, typesVoulus?: TypeLiaisonPub[]): Promise<string[]> {
  const types = typesVoulus?.length ? typesVoulus : typesDe(plateforme);
  const r = await prismaPlateforme.$queryRaw<{ organizationId: string }[]>`
    SELECT DISTINCT l."organizationId" FROM "LiaisonPub" l JOIN "Organization" o ON o."id" = l."organizationId"
    WHERE l."etat" = 'ACTIVE' AND l."type"::text IN (${Prisma.join(types)})
      AND o."statut" NOT IN ('SUSPENDUE', 'FERMEE') AND l."organizationId" <> ${ORG_OPERATEUR_ID}
    ORDER BY 1`;
  return r.map((x) => x.organizationId);
}

/** Liaisons approuvées dont l'accès n'est pas encore confirmé (suivi automatique par la synchro). */
export async function liaisonsEnAttenteDAcces(): Promise<LiaisonPlateforme[]> {
  return prismaPlateforme.$queryRaw<LiaisonPlateforme[]>`
    SELECT l.*, o."nom" AS "organisationNom" FROM "LiaisonPub" l JOIN "Organization" o ON o."id" = l."organizationId"
    WHERE l."etat" IN ('APPROUVEE', 'INVITATION_ENVOYEE') ORDER BY l."updatedAt" ASC LIMIT 50`;
}
