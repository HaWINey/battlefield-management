/**
 * Scanner de factures — avis au bureau (cloche « reçus à valider ») : règles PURES, sans base de données.
 * Une notification regroupée (« 3 reçus à valider, dont 2 du terrain »), au plus une par heure et par organisation,
 * jamais entre 20 h et 8 h (heure de Québec). Aucun texto ni courriel.
 */
import type { Role } from "@prisma/client";
import { partiesQuebec } from "@/lib/fuseau-quebec";

/** Délai minimal entre deux avis d'une même organisation. */
export const DELAI_AVIS_MS = 60 * 60_000;
/** Plage permise, heure de Québec : de 8 h (inclus) à 20 h (exclu). */
export const HEURE_DEBUT_AVIS = 8;
export const HEURE_FIN_AVIS = 20;

/** Reçus qui attendent la validation du bureau (statuts LU et ERREUR), dont ceux venus du terrain et du courriel. */
export interface CompteAValider {
  total: number;
  terrain: number;
  courriel: number;
}

/** Vrai entre 8 h et 20 h, heure de Québec (été comme hiver). */
export function heureAvisPermise(maintenant: Date): boolean {
  const h = partiesQuebec(maintenant).heure;
  return h >= HEURE_DEBUT_AVIS && h < HEURE_FIN_AVIS;
}

/** Un avis peut-il partir maintenant ? Heures permises ET dernier avis (ISO) d'il y a une heure ou plus. */
export function avisPermis(maintenant: Date, dernierAvis: string | null): boolean {
  if (!heureAvisPermise(maintenant)) return false;
  if (!dernierAvis) return true;
  const t = Date.parse(dernierAvis);
  return !Number.isFinite(t) || maintenant.getTime() - t >= DELAI_AVIS_MS;
}

/** Titre et corps de l'avis regroupé ; null s'il n'y a rien à valider. Jamais de montant. */
export function texteAvis(c: CompteAValider): { titre: string; corps: string } | null {
  if (c.total <= 0) return null;
  const dont: string[] = [];
  if (c.terrain > 0) dont.push(`${c.terrain} du terrain`);
  if (c.courriel > 0) dont.push(`${c.courriel} par courriel`);
  const titre = `${c.total} ${c.total > 1 ? "reçus" : "reçu"} à valider${dont.length ? `, dont ${dont.join(" et ")}` : ""}`;
  return { titre, corps: "Lus par l'IA : à vérifier et valider dans le scanner." };
}

/** Rôles qui atteignent /scanner (menu : bureau + COMPTABLE ; actions `roles: "finance"` + SUPERADMIN). */
export const ROLES_FINANCE_RECUS: Role[] = ["SUPERADMIN", "ADMIN", "OFFICE", "COMPTABLE"];

/**
 * Ligne « N reçus à valider » du bloc « À faire » du tableau de bord (reçus au statut LU de l'organisation, lien
 * /scanner). `voit` = le rôle atteint /scanner (rôles des finances) et la fonction du scanner est incluse.
 * Zéro, ou rôle sans accès : null (pas de ligne). Jamais de montant.
 */
export function ligneRecusAValider(nombre: number, voit: boolean): { texte: string; href: string } | null {
  if (!voit || !(nombre > 0)) return null;
  return { texte: `${nombre} ${nombre > 1 ? "reçus" : "reçu"} à valider`, href: "/scanner" };
}
