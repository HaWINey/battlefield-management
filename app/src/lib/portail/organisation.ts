/**
 * Organisation du COMPTE du portail (audit 2e organisation, constat M3). Un compte SOUS_TRAITANT n'a pas de session
 * CRM : sans ce module, getOrgId() retombait sur l'opératrice et le portail d'un sous-traitant d'une autre compagnie
 * affichait le nom de Exemple (et écrivait son journal chez Exemple). Ici, c'est la FICHE du sous-traitant représenté par le
 * compte (User.sousTraitantId → SousTraitant.organizationId) qui donne l'organisation, jamais l'organisation active.
 *
 * Hors du chemin de LECTURE (lib/portail/sources.test.ts) : garde.ts ne l'importe pas ; seuls les pages, actions et
 * écrivains du portail l'utilisent.
 */
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { orgDeLigne } from "@/lib/organisation/ligne";
import { avecOrganisation } from "@/lib/organisation/contexte";
import type { ComptePortail } from "./db";
import { etatPortail, exigerPortail, type EtatPortail } from "./garde";

/** Organisation de la fiche du sous-traitant ; null = aucune fiche (ou fiche inconnue). */
export async function organisationDuSousTraitant(sousTraitantId: string | null | undefined): Promise<string | null> {
  if (!sousTraitantId) return null;
  return orgDeLigne("SousTraitant", "id", sousTraitantId);
}

/**
 * Organisation d'un compte du portail par son identifiant (User, table de plateforme), même s'il est désactivé ou que
 * le portail est fermé : sert au gabarit pour nommer l'entreprise à contacter. null = pas un compte SOUS_TRAITANT.
 */
export async function organisationDuCompte(uid: string): Promise<string | null> {
  const u = await prisma.user.findUnique({ where: { id: uid }, select: { role: true, sousTraitantId: true } });
  if (!u || u.role !== "SOUS_TRAITANT") return null;
  return organisationDuSousTraitant(u.sousTraitantId);
}

/**
 * ENTRÉE des pages et actions du portail : exigerPortail() (connexion, rôle, compte actif), puis fn DANS
 * l'organisation du compte (avecOrganisation) — nom de l'entreprise, écritures et journal y vont. Compte sans fiche
 * de sous-traitant connue → « introuvable » (comme un compte inactif).
 */
export async function dansPortail<T>(fn: (compte: ComptePortail, orgId: string) => Promise<T>): Promise<T> {
  const compte = await exigerPortail();
  const orgId = await organisationDuSousTraitant(compte.sous_traitant_id);
  if (!orgId) notFound();
  return avecOrganisation(orgId, () => fn(compte, orgId));
}

/** État du portail (gabarit) + organisation du compte connecté (null : anonyme, employé du CRM ou fiche inconnue). */
export async function etatPortailOrganisation(): Promise<{ e: EtatPortail; orgId: string | null }> {
  const e = await etatPortail();
  const orgId =
    e.etat === "ok" ? await organisationDuSousTraitant(e.compte.sous_traitant_id)
    : "uid" in e ? await organisationDuCompte(e.uid)
    : null;
  return { e, orgId };
}
