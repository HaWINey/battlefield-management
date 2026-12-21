/**
 * Lot 5 (L5-02) — côté SERVEUR de la file hors ligne : reconnaître un envoi déjà reçu par sa clé d'idempotence
 * (`idClient`, créée sur le téléphone, voir lib/hors-ligne/terrain.ts). Un renvoi (réseau coupé au milieu, réponse
 * perdue) rend le MÊME enregistrement au lieu d'en créer un 2e. Clé unique par organisation (@@unique).
 *
 * Même règle que le porte-à-porte (lib/pap/cognage.ts) : une clé déjà utilisée par un AUTRE employé = refus.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { ID_CLIENT_RE } from "./terrain";

export { ID_CLIENT_RE };

/** Modèles qui portent un idClient (migration 20261216200000_terrain_hors_ligne_idclient). */
export type ModeleIdempotent = "document" | "punchListItem" | "changeOrder" | "timeClockEntry" | "timeClockBreak";

export type DejaRecu = { etat: "nouveau" } | { etat: "deja"; id: string } | { etat: "autre" };

export const MESSAGE_AUTRE = "Cet envoi (idClient) est déjà utilisé par un autre employé.";

/** idClient FACULTATIF lu d'un formulaire ou d'un JSON : absent ou vide = null ; présent mais mal formé = erreur. */
export function lireIdClient(v: unknown): { ok: true; idClient: string | null } | { ok: false; erreur: string } {
  if (v === undefined || v === null || v === "") return { ok: true, idClient: null };
  if (typeof v !== "string" || !ID_CLIENT_RE.test(v)) return { ok: false, erreur: "idClient invalide (8 à 64 lettres, chiffres ou tirets)." };
  return { ok: true, idClient: v };
}

/** Décision PURE : rien trouvé = nouveau ; trouvé du même auteur = déjà reçu ; d'un autre (ou auteur inconnu) = refus. */
export function decisionDejaRecu(trouve: { id: string; auteurId: string | null } | null, auteurId: string): DejaRecu {
  if (!trouve) return { etat: "nouveau" };
  return trouve.auteurId === auteurId ? { etat: "deja", id: trouve.id } : { etat: "autre" };
}

/**
 * L'envoi `idClient` a-t-il déjà été reçu dans l'organisation de `db` (client `prismaPourOrg`) ?
 * `auteurId` : l'utilisateur (document, déficience, imprévu) ou la ressource EMPLOYÉ (pointage, pause).
 * Pointage : la clé de l'entrée OU celle de la sortie.
 */
export async function dejaRecu(db: PrismaClient, modele: ModeleIdempotent, idClient: string, auteurId: string): Promise<DejaRecu> {
  let trouve: { id: string; auteurId: string | null } | null = null;
  switch (modele) {
    case "document": {
      const d = await db.document.findFirst({ where: { idClient }, select: { id: true, uploadedById: true } });
      trouve = d && { id: d.id, auteurId: d.uploadedById };
      break;
    }
    case "punchListItem": {
      const d = await db.punchListItem.findFirst({ where: { idClient }, select: { id: true, creeParId: true } });
      trouve = d && { id: d.id, auteurId: d.creeParId };
      break;
    }
    case "changeOrder": {
      const d = await db.changeOrder.findFirst({ where: { idClient }, select: { id: true, creeParId: true } });
      trouve = d && { id: d.id, auteurId: d.creeParId };
      break;
    }
    case "timeClockEntry": {
      const d = await db.timeClockEntry.findFirst({ where: { OR: [{ idClient }, { idClientSortie: idClient }] }, select: { id: true, resourceId: true } });
      trouve = d && { id: d.id, auteurId: d.resourceId };
      break;
    }
    case "timeClockBreak": {
      const d = await db.timeClockBreak.findFirst({ where: { idClient }, select: { id: true, entry: { select: { resourceId: true } } } });
      trouve = d && { id: d.id, auteurId: d.entry.resourceId };
      break;
    }
  }
  return decisionDejaRecu(trouve, auteurId);
}

/** Création refusée parce qu'un envoi simultané avec la même clé vient d'être enregistré (index unique). */
export function estConflitIdClient(e: unknown): boolean {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== "P2002") return false;
  const cible = (e.meta as { target?: unknown } | undefined)?.target;
  return String(Array.isArray(cible) ? cible.join(",") : cible ?? "").includes("idClient");
}
