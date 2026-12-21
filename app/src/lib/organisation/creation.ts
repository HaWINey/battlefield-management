import type { PrismaClient, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "./contexte";
import { TAX_CODES } from "@/lib/accounting/chart";
import { emettreJeton, hashInutilisable } from "./invitation";
import { copierCatalogueDepart, type BilanCatalogue } from "./catalogue-depart";

/**
 * Création d'une organisation (étape 7 T7.9, R6 ; module 13 R13), en UNE transaction :
 *  - Organization (estOperateur = false) + OrganizationSettings (nom ; le reste vide) ;
 *  - Membership du propriétaire (rôle ADMIN = PROPRIETAIRE, T0.4) ;
 *  - plan comptable copié du MODÈLE de la plateforme (AccountTemplate, sans soldes) ;
 *  - codes de taxes QC (TAX_CODES : TPS 5 %, TVQ 9,975 %, comptes reliés par numéro) ;
 *  - séquences de numérotation à zéro (EJ-/FAC-/PAY-/FF-/DEP- → 1er numéro = 000001) ;
 *  - plan BETA (module 13 R8 : fonctions et limites, lib/acces) ; plus aucun FeatureFlag (T13.3) ;
 *  - journal (AuditLog).
 *  - catalogue d'estimation VIDE : aucune donnée de Exemple, seulement une politique de prix générique
 *    (copierCatalogueDepart, catalogue-depart.ts).
 * Rien de l'organisation opératrice n'est lu ni modifié (seul le modèle de plan comptable commun est lu).
 */

/** Séquences de AcctSequence utilisées par l'app (nextSequence). */
export const SEQUENCES_DEPART = ["journal", "invoice", "payment", "bill", "expense"] as const;

export interface NouvelleOrganisation {
  nom: string;
  raisonSociale?: string | null;
  /** Propriétaire (Membership ADMIN) : utilisateur existant… */
  proprietaireId?: string;
  /**
   * …ou NOUVEAU compte (T13.5) : créé dans la même transaction (User.role ADMIN, mot de passe inutilisable) avec
   * un jeton d'invitation à usage unique (72 h) ; le jeton en clair est rendu pour le courriel, jamais stocké.
   */
  nouveauProprietaire?: { courriel: string; nom: string };
  /** Qui crée (journal). */
  par: { id: string; name?: string | null; email?: string | null };
}

export class CreationOrganisationRefusee extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CreationOrganisationRefusee";
  }
}

export interface OrganisationCreee {
  organizationId: string;
  comptes: number;
  taxes: number;
  /** Catalogue d'estimation de départ copié (structure sans prix). */
  catalogue: BilanCatalogue;
  /** Seulement avec nouveauProprietaire : le compte créé et le jeton EN CLAIR (pour le lien du courriel). */
  invitation?: { userId: string; jeton: string; expireLe: Date };
}

export async function creerOrganisation(input: NouvelleOrganisation, db: PrismaClient = prisma): Promise<OrganisationCreee> {
  const nom = input.nom.trim();
  if (!nom) throw new CreationOrganisationRefusee("Nom requis.");
  const nouveau = input.nouveauProprietaire
    ? { courriel: input.nouveauProprietaire.courriel.trim().toLowerCase(), nom: input.nouveauProprietaire.nom.trim() }
    : null;
  if (nouveau && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nouveau.courriel)) throw new CreationOrganisationRefusee("Courriel du propriétaire invalide.");
  if (!nouveau && !input.proprietaireId) throw new CreationOrganisationRefusee("Propriétaire requis.");
  const hash = nouveau ? await hashInutilisable() : null; // bcrypt hors transaction
  return db.$transaction(async (tx) => {
    const doublon = await tx.organization.findFirst({ where: { nom: { equals: nom, mode: "insensitive" } }, select: { id: true } });
    if (doublon) throw new CreationOrganisationRefusee(`Une entreprise « ${nom} » existe déjà.`);
    let proprietaire: { id: string; active: boolean; role: Role } | null;
    if (nouveau) {
      if (await tx.user.findUnique({ where: { email: nouveau.courriel }, select: { id: true } })) {
        throw new CreationOrganisationRefusee("Ce courriel est déjà celui d'un compte : réessayez (il sera ajouté comme propriétaire).");
      }
      proprietaire = await tx.user.create({
        data: { email: nouveau.courriel, name: nouveau.nom || nouveau.courriel.split("@")[0], passwordHash: hash!, role: "ADMIN" },
        select: { id: true, active: true, role: true },
      });
    } else {
      proprietaire = await tx.user.findUnique({ where: { id: input.proprietaireId }, select: { id: true, active: true, role: true } });
    }
    if (!proprietaire?.active || proprietaire.role === "SOUS_TRAITANT") throw new CreationOrganisationRefusee("Propriétaire introuvable ou inactif.");
    const modele = await tx.accountTemplate.findMany({ orderBy: { numero: "asc" } });
    if (modele.length === 0) throw new CreationOrganisationRefusee("Modèle de plan comptable vide (AccountTemplate).");

    // Module 13 R8 / R13 : plan BETA (s'il n'existe pas en base, la résolution des droits applique BETA par défaut).
    const beta = await tx.plan.findUnique({ where: { code: "BETA" }, select: { id: true } });
    const org = await tx.organization.create({ data: { nom, estOperateur: false, planId: beta?.id ?? null } });
    const organizationId = org.id;
    const t = prismaPourOrg(tx as unknown as PrismaClient, organizationId);

    await t.organizationSettings.create({ data: { organizationId, nomCommercial: nom, raisonSociale: input.raisonSociale?.trim() || nom } });
    await tx.membership.create({ data: { userId: proprietaire.id, organizationId, role: "ADMIN" satisfies Role } });

    // Plan comptable : structure du modèle, aucun solde (les soldes viennent des écritures).
    await t.account.createMany({
      data: modele.map((a) => ({
        organizationId, numero: a.numero, nom: a.nom, type: a.type, sousType: a.sousType,
        soldeNormal: a.soldeNormal, actif: a.actif, description: a.description,
      })),
    });
    const comptes = await t.account.findMany({ select: { id: true, numero: true } });
    const parNumero = new Map(comptes.map((c) => [c.numero, c.id]));
    for (const a of modele) {
      const parentId = a.parentNumero ? parNumero.get(a.parentNumero) : undefined;
      if (parentId) await t.account.update({ where: { organizationId_numero: { organizationId, numero: a.numero } }, data: { parentId } });
    }

    const lien = (n?: string) => (n ? parNumero.get(n) ?? null : null);
    await t.taxCode.createMany({
      data: TAX_CODES.map((x) => ({
        organizationId, code: x.code, nom: x.nom, tauxTps: x.tauxTps, tauxTvq: x.tauxTvq,
        compteTpsAPercevoirId: lien(x.compteTpsAPercevoir), compteTpsCtiId: lien(x.compteTpsCti),
        compteTvqAPercevoirId: lien(x.compteTvqAPercevoir), compteTvqRtiId: lien(x.compteTvqRti),
      })),
    });
    await t.acctSequence.createMany({ data: SEQUENCES_DEPART.map((key) => ({ organizationId, key, value: 0 })) });
    const catalogue = await copierCatalogueDepart(tx as unknown as PrismaClient, organizationId);

    // Journal de la NOUVELLE organisation (l'entité créée lui appartient).
    await t.auditLog.create({
      data: {
        organizationId,
        entityType: "ORGANISATION", entityId: organizationId, action: "CREATE", userId: input.par.id,
        userName: input.par.name ?? input.par.email ?? "—",
        summary: `Entreprise créée : ${nom} (${modele.length} comptes, ${TAX_CODES.length} codes de taxe, catalogue d'estimation vide (aucune donnée de Exemple), ${catalogue.politiques} politiques de prix génériques ; propriétaire ${proprietaire.id}${nouveau ? `, nouveau compte ${nouveau.courriel} invité` : ""})`,
      },
    });
    const invitation = nouveau ? { userId: proprietaire.id, ...(await emettreJeton(t, organizationId, proprietaire.id)) } : undefined;
    return { organizationId, comptes: modele.length, taxes: TAX_CODES.length, catalogue, invitation };
  }, { timeout: 60_000, maxWait: 10_000 }); // copie du catalogue d'estimation : plus long que les 5 s par défaut
}
