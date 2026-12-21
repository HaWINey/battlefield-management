/**
 * Authentification de l'API publique /api/v1 par clé (« Authorization: Bearer bm_… »).
 *
 *  1. forme de la clé (sinon refus sans toucher la base) ;
 *  2. l'EMPREINTE donne l'organisation (orgDeLigne : la ligne décide, jamais l'appelant) ;
 *  3. la clé est relue DANS son organisation (prismaPourOrg, RLS) : révoquée ou expirée = refus ;
 *  4. le créateur est revérifié à CHAQUE appel comme pour l'OAuth du connecteur (utilisateurAutorise) : compte actif,
 *     appartenance active à CETTE organisation, rôle ADMIN ou SUPERADMIN. Rétrogradé ou désactivé = la clé ne marche plus.
 *     La révocation globale du connecteur (revoquerAccesMcp) coupe aussi toute clé créée avant elle.
 * La clé en clair n'est jamais journalisée ni gardée.
 */
import { prisma } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { orgDeLigne } from "@/lib/organisation/ligne";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { revocationGlobaleLe, utilisateurAutorise } from "@/lib/mcp/oauth";
import { empreinteCle, formeCleValide, refusCle } from "./cles";

export interface CleAuthentifiee {
  cle: { id: string; nom: string; prefixe: string };
  orgId: string;
  user: { id: string; name: string | null; email: string; role: string };
}

/** Écrire « dernière utilisation » au plus une fois par minute et par clé (pas une écriture par appel). */
const ECART_DERNIERE_UTILISATION_MS = 60_000;

export async function authentifierCle(cle: string, maintenant: Date = new Date()): Promise<CleAuthentifiee | null> {
  if (!formeCleValide(cle)) return null;
  const empreinte = empreinteCle(cle);
  const orgId = await orgDeLigne("CleApi", "empreinte", empreinte);
  if (!orgId) return null;
  const db = prismaPourOrg(prisma, orgId);
  const ligne = await db.cleApi.findFirst({
    where: { organizationId: orgId, empreinte },
    select: { id: true, nom: true, prefixe: true, creeParId: true, createdAt: true, revoqueeAt: true, expireAt: true, derniereUtilisation: true },
  });
  if (!ligne || refusCle(ligne, maintenant)) return null;
  // Révocation d'urgence globale du connecteur (revoquerAccesMcp, tout le serveur) : une clé créée AVANT est refusée (F1).
  const globale = await revocationGlobaleLe();
  if (globale !== null && ligne.createdAt.getTime() <= globale) {
    journal.warn(`[api] clé ${ligne.prefixe}… refusée : révocation globale du connecteur`);
    return null;
  }
  // Révocation ciblée du connecteur (membre ou compagnie) : une clé créée AVANT la révocation est refusée aussi.
  const u = await utilisateurAutorise(ligne.creeParId, orgId, ligne.createdAt.getTime());
  if (!u) {
    journal.warn(`[api] clé ${ligne.prefixe}… refusée : créateur inactif ou plus administrateur de l'organisation`);
    return null;
  }
  if (!ligne.derniereUtilisation || maintenant.getTime() - ligne.derniereUtilisation.getTime() > ECART_DERNIERE_UTILISATION_MS) {
    await db.cleApi
      .updateMany({ where: { organizationId: orgId, id: ligne.id }, data: { derniereUtilisation: maintenant } })
      .catch((e) => journal.warn("[api] dernière utilisation non notée", (e as Error).message));
  }
  return { cle: { id: ligne.id, nom: ligne.nom, prefixe: ligne.prefixe }, orgId, user: { id: u.id, name: u.name, email: u.email, role: u.role } };
}
