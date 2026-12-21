import type { CanalEntrant } from "@prisma/client";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg } from "./contexte";
import { journaliserPlateformeAuMieux } from "@/lib/console/journal";
import { estTypeCanal, LIBELLE_CANAL, normaliserValeurCanal, type TypeCanal } from "./canaux-valeurs";

/**
 * Gestion des canaux entrants (lot 11) :
 *  - côté COMPAGNIE (Réglages → Intégrations, pont MCP) : lecture de SES canaux par prismaPourOrg ;
 *  - côté PLATEFORME (console, super-admin) : liste de toutes les compagnies et attribution d'un canal. L'unicité
 *    (un canal = UNE compagnie) est vérifiée en lecture de plateforme puis garantie par l'index unique (type, valeur) ;
 *    toute écriture repasse par prismaPourOrg de la compagnie visée. Chaque décision va au journal immuable.
 */

export const MSG_CANAL_PRIS = "Ce canal est déjà attribué à une compagnie : retirez-le d'abord de celle-ci.";
const RESSOURCE = "canal-entrant";

export interface AdminCanal {
  id: string;
  name?: string | null;
  email?: string | null;
}

export type CanalPlateforme = CanalEntrant & { organisationNom: string };

/** Canaux de la compagnie (les siens seulement). */
export async function canauxDe(orgId: string): Promise<CanalEntrant[]> {
  return prismaPourOrg(prisma, orgId).canalEntrant.findMany({ where: { organizationId: orgId }, orderBy: [{ type: "asc" }, { createdAt: "asc" }] });
}

/** Console : tous les canaux, toutes compagnies (lecture de plateforme). */
export async function listerCanauxPlateforme(limite = 500): Promise<CanalPlateforme[]> {
  return prismaPlateforme.$queryRaw<CanalPlateforme[]>`
    SELECT c.*, o."nom" AS "organisationNom" FROM "CanalEntrant" c JOIN "Organization" o ON o."id" = c."organizationId"
    ORDER BY o."nom" ASC, c."type" ASC, c."createdAt" ASC LIMIT ${Math.min(limite, 1000)}`;
}

async function canalPlateforme(id: string): Promise<CanalPlateforme | null> {
  const r = await prismaPlateforme.$queryRaw<CanalPlateforme[]>`
    SELECT c.*, o."nom" AS "organisationNom" FROM "CanalEntrant" c JOIN "Organization" o ON o."id" = c."organizationId"
    WHERE c."id" = ${id} LIMIT 1`;
  return r[0] ?? null;
}

type Resultat = { ok: true; message: string } | { ok: false; error: string };

/** Console : attribue un canal à une compagnie. Refus : type ou valeur invalide, compagnie introuvable, canal déjà pris. */
export async function attribuerCanal(orgId: string, type: string, saisie: string, admin: AdminCanal): Promise<Resultat> {
  if (!estTypeCanal(type)) return { ok: false, error: "Type de canal inconnu." };
  const valeur = normaliserValeurCanal(type, saisie);
  if (!valeur) return { ok: false, error: `Valeur invalide pour « ${LIBELLE_CANAL[type]} ».` };
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, nom: true } });
  if (!org) return { ok: false, error: "Compagnie introuvable." };
  const pris = await prismaPlateforme.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "CanalEntrant" WHERE "type" = ${type}::"TypeCanalEntrant" AND "valeur" = ${valeur} LIMIT 1`;
  if (pris.length) return { ok: false, error: MSG_CANAL_PRIS };
  try {
    const c = await prismaPourOrg(prisma, orgId).canalEntrant.create({ data: { organizationId: orgId, type: type as TypeCanal, valeur } });
    await journaliserPlateformeAuMieux({ admin, orgCibleId: orgId, ressource: RESSOURCE, ressourceId: c.id, action: "MODIFICATION", details: `${LIBELLE_CANAL[type]} ${valeur} attribué à ${org.nom}` });
    return { ok: true, message: `${LIBELLE_CANAL[type]} attribué à ${org.nom}.` };
  } catch (e) {
    // Course perdue contre une autre attribution : l'index unique (type, valeur) a refusé.
    if ((e as { code?: string }).code === "P2002") return { ok: false, error: MSG_CANAL_PRIS };
    throw e;
  }
}

/** Console : active / désactive un canal (inactif = ses messages sont rejetés, il reste réservé à la compagnie). */
export async function basculerCanal(id: string, actif: boolean, admin: AdminCanal): Promise<Resultat> {
  const c = await canalPlateforme(id);
  if (!c) return { ok: false, error: "Canal introuvable." };
  await prismaPourOrg(prisma, c.organizationId).canalEntrant.updateMany({ where: { organizationId: c.organizationId, id }, data: { actif } });
  await journaliserPlateformeAuMieux({ admin, orgCibleId: c.organizationId, ressource: RESSOURCE, ressourceId: id, action: "MODIFICATION", details: `${LIBELLE_CANAL[c.type]} ${c.valeur} (${c.organisationNom}) ${actif ? "activé" : "désactivé"}` });
  return { ok: true, message: actif ? "Canal activé." : "Canal désactivé." };
}

/** Console : retire un canal (il redevient libre ; ses messages sont rejetés tant qu'il n'est pas réattribué). */
export async function retirerCanal(id: string, admin: AdminCanal): Promise<Resultat> {
  const c = await canalPlateforme(id);
  if (!c) return { ok: false, error: "Canal introuvable." };
  await prismaPourOrg(prisma, c.organizationId).canalEntrant.deleteMany({ where: { organizationId: c.organizationId, id } });
  await journaliserPlateformeAuMieux({ admin, orgCibleId: c.organizationId, ressource: RESSOURCE, ressourceId: id, action: "MODIFICATION", details: `${LIBELLE_CANAL[c.type]} ${c.valeur} retiré de ${c.organisationNom}` });
  return { ok: true, message: "Canal retiré." };
}
