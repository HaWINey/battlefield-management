/**
 * Scanner de factures — avis au bureau (2026-12-17) :
 *  - pastille du menu : NOMBRE de reçus de la file à valider (statuts LU et ERREUR), rôles des finances (lib/pastilles.ts) ;
 *  - cloche : quand un reçu du TERRAIN ou du COURRIEL (origine ≠ BUREAU) vient d'être lu, UNE notification regroupée aux
 *    rôles des finances (« 3 reçus à valider, dont 2 du terrain »), lien /scanner ; au plus une par heure et par
 *    organisation (réglage `scan:avis:dernier`, pris de façon atomique), jamais entre 20 h et 8 h (heure de Québec).
 *    Aucun texto ni courriel. Type de notification « scan » (réglable par personne dans la cloche).
 * Appelé « au mieux » à la fin de la lecture d'un reçu (lib/scan/file.ts) : une erreur ici ne fait jamais échouer la lecture.
 * Un reçu lu la nuit n'avise pas : la pastille du menu le montre, et le prochain reçu lu de jour avise pour tous.
 */
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { notifier } from "@/lib/notifications/cloche";
import { etatFonction } from "@/lib/acces/garde";
import { journal } from "@/lib/journal";
import { reglagesDe } from "@/lib/reglages";
import { DELAI_AVIS_MS, ROLES_FINANCE_RECUS, avisPermis, texteAvis, type CompteAValider } from "./avis-regles";

/** Rôles des finances (même liste que les actions `roles: "finance"` + SUPERADMIN : rolesPour("factures")). */
export const ROLES_FINANCE: Role[] = ROLES_FINANCE_RECUS;
/** Statuts d'un reçu qui attend le bureau : lu (à valider) ou en erreur (à relire ou rejeter). */
export const STATUTS_A_VALIDER = ["LU", "ERREUR"];
/** Instant (ISO) du dernier avis de l'organisation. */
export const CLE_DERNIER_AVIS = "scan:avis:dernier";

/** Nombre de reçus de la file à valider (pastille du menu). */
export async function compterAValider(organizationId: string): Promise<number> {
  return prismaPourOrg(prisma, organizationId).recuScan.count({ where: { statut: { in: STATUTS_A_VALIDER } } });
}

/**
 * Tableau de bord, bloc « À faire » : nombre de reçus LUS (prêts à valider) de l'organisation, 0 si le rôle n'atteint
 * pas /scanner (rôles des finances) ou si la fonction du scanner (« ia_ocr_documents ») n'est pas incluse. Jamais d'erreur.
 */
export async function compterRecusLusPourTableau(organizationId: string, role: Role): Promise<number> {
  if (!ROLES_FINANCE.includes(role)) return 0;
  try {
    if ((await etatFonction("ia_ocr_documents", organizationId)) === "refuse") return 0;
    return await prismaPourOrg(prisma, organizationId).recuScan.count({ where: { statut: "LU" } });
  } catch (e) {
    journal.warn("[scan] compte des reçus à valider (tableau de bord) en échec :", (e as Error)?.message);
    return 0;
  }
}

async function compterParOrigine(organizationId: string): Promise<CompteAValider> {
  const db = prismaPourOrg(prisma, organizationId);
  const ou = (origine?: string) => ({ statut: { in: STATUTS_A_VALIDER }, ...(origine ? { origine } : {}) });
  const [total, terrain, courriel] = await Promise.all([
    db.recuScan.count({ where: ou() }),
    db.recuScan.count({ where: ou("TERRAIN") }),
    db.recuScan.count({ where: ou("COURRIEL") }),
  ]);
  return { total, terrain, courriel };
}

/**
 * Prend le créneau d'avis de l'heure (atomique : deux lectures simultanées n'avisent qu'une fois). Vrai = pris.
 * Première fois : création de la clé ; ensuite : mise à jour seulement si le dernier avis a une heure ou plus
 * (les instants ISO se comparent comme des chaînes).
 */
async function prendreCreneau(organizationId: string, maintenant: Date): Promise<boolean> {
  const iso = maintenant.toISOString();
  if (await reglagesDe(organizationId).creerSiAbsent(CLE_DERNIER_AVIS, iso)) return true;
  const r = await prismaPourOrg(prisma, organizationId).appSetting.updateMany({
    where: { key: CLE_DERNIER_AVIS, value: { lte: new Date(maintenant.getTime() - DELAI_AVIS_MS).toISOString() } },
    data: { value: iso },
  });
  return r.count > 0;
}

async function destinatairesFinance(organizationId: string): Promise<string[]> {
  // Membership est une table de la plateforme (comme dans notifier(), qui revérifie l'organisation et le compte actif).
  const m = await prisma.membership.findMany({
    where: { organizationId, actif: true, role: { in: ROLES_FINANCE }, user: { active: true } },
    select: { userId: true },
  });
  return m.map((x) => x.userId);
}

/**
 * À appeler quand le reçu `recuScanId` vient de passer à LU. Rend vrai si une notification est partie.
 * Ne fait rien pour un reçu du bureau (la personne qui l'a déposé est déjà devant l'écran).
 */
export async function aviserRecuLu(organizationId: string, recuScanId: string, maintenant: Date = new Date()): Promise<boolean> {
  const db = prismaPourOrg(prisma, organizationId);
  const recu = await db.recuScan.findFirst({ where: { id: recuScanId }, select: { origine: true, statut: true } });
  if (!recu || recu.origine === "BUREAU" || recu.statut !== "LU") return false;

  const dernier = await reglagesDe(organizationId).lire(CLE_DERNIER_AVIS);
  if (!avisPermis(maintenant, dernier)) return false;
  const texte = texteAvis(await compterParOrigine(organizationId));
  if (!texte) return false;
  const pour = await destinatairesFinance(organizationId);
  if (!pour.length) return false;
  if (!(await prendreCreneau(organizationId, maintenant))) return false;

  const n = await avecOrganisation(organizationId, () => notifier({ type: "scan", titre: texte.titre, corps: texte.corps, href: "/scanner", pour }));
  return n > 0;
}
