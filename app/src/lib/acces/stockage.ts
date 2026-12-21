/**
 * Quota de stockage par entreprise (module 13 R9, T13.4). Appelé par la garde de lib/storage (stockage()) à chaque
 * écriture et suppression : StorageUsage est maintenu au fil de l'eau et recalculé chaque nuit depuis le stockage
 * (source de vérité). Limite = `stockageGo` (jamais au-delà de MAX_STOCKAGE_GO), taille max = `tailleMaxFichierMo`.
 *
 * Organisation SANS limite (plan OPERATEUR = Exemple) : regleStockage() rend null → aucune requête, aucun stat,
 * aucun comptage : les écritures de Exemple sont exactement celles d'avant.
 */
import { prisma } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { droitsDe } from "./droits";
import { EspacePlein } from "./erreurs";

export const OCTETS_PAR_GO = 1024 ** 3;
export const OCTETS_PAR_MO = 1024 ** 2;

export interface RegleStockage {
  orgId: string;
  limiteOctets: number;
  tailleMaxOctets: number | null;
  /** Lève EspacePlein si l'écriture (taille connue, ou null : flux) dépasserait la limite. */
  verifier(taille: number | null, ancienne: number): Promise<void>;
  /** Ajoute delta octets à l'utilisation (négatif à la suppression) + alertes 80 / 95 %. */
  ajuster(delta: number): Promise<void>;
}

export async function usageOctets(orgId: string): Promise<number> {
  const r = await prismaPourOrg(prisma, orgId).storageUsage.findUnique({ where: { organizationId: orgId }, select: { octetsUtilises: true } });
  return Number(r?.octetsUtilises ?? 0);
}

/** Règle de l'organisation, ou null si aucune limite (aucun contrôle). */
export async function regleStockage(orgId: string): Promise<RegleStockage | null> {
  const d = await droitsDe(orgId);
  const go = d.limites.stockageGo;
  if (go === null) return null;
  const limiteOctets = go * OCTETS_PAR_GO;
  const mo = d.limites.tailleMaxFichierMo;
  const tailleMaxOctets = mo === null ? null : mo * OCTETS_PAR_MO;
  return {
    orgId,
    limiteOctets,
    tailleMaxOctets,
    async verifier(taille, ancienne) {
      if (taille !== null && tailleMaxOctets !== null && taille > tailleMaxOctets) {
        throw new EspacePlein(`Fichier trop volumineux : ${Math.ceil(taille / OCTETS_PAR_MO)} Mo, au plus ${mo} Mo par fichier pour votre entreprise.`);
      }
      const utilise = await usageOctets(orgId);
      if (utilise + Math.max(0, (taille ?? 0) - ancienne) > limiteOctets || (taille === null && utilise >= limiteOctets)) {
        throw new EspacePlein();
      }
    },
    async ajuster(delta) {
      if (!delta) return;
      await ajusterUsage(orgId, delta, limiteOctets);
    },
  };
}

/** Seuil franchi (0, 80, 95) pour un pourcentage. */
export function seuilDe(pct: number): number {
  return pct >= 95 ? 95 : pct >= 80 ? 80 : 0;
}

async function ajusterUsage(orgId: string, delta: number, limiteOctets: number): Promise<void> {
  const db = prismaPourOrg(prisma, orgId);
  const r = await db.storageUsage.upsert({
    where: { organizationId: orgId },
    create: { organizationId: orgId, octetsUtilises: BigInt(Math.max(0, Math.round(delta))) },
    update: { octetsUtilises: { increment: BigInt(Math.round(delta)) } },
    select: { octetsUtilises: true, seuilAlerte: true },
  });
  if (r.octetsUtilises < 0n) await db.storageUsage.update({ where: { organizationId: orgId }, data: { octetsUtilises: 0n } });
  await suivreSeuil(orgId, Number(r.octetsUtilises), limiteOctets, r.seuilAlerte);
}

/** Alertes R9 : propriétaire(s) de l'entreprise à 80 % et 95 %, super-admin à 95 % ; une fois par franchissement. */
async function suivreSeuil(orgId: string, octets: number, limiteOctets: number, ancien: number): Promise<void> {
  const nouveau = seuilDe((octets / limiteOctets) * 100);
  if (nouveau === ancien) return;
  await prismaPourOrg(prisma, orgId).storageUsage.update({ where: { organizationId: orgId }, data: { seuilAlerte: nouveau } });
  if (nouveau < ancien) return;
  void alerterStockage(orgId, nouveau, octets, limiteOctets).catch((e) => journal.warn("[stockage] alerte de quota impossible", e));
}

async function alerterStockage(orgId: string, seuil: number, octets: number, limiteOctets: number): Promise<void> {
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { nom: true } });
  const go = (o: number) => (o / OCTETS_PAR_GO).toFixed(1).replace(".", ",");
  const texte = `Stockage de ${org?.nom ?? orgId} : ${seuil} % utilisé (${go(octets)} Go sur ${go(limiteOctets)} Go).`;
  journal.warn(`[stockage] ${texte}`);
  const admins = await prisma.membership.findMany({
    where: { organizationId: orgId, actif: true, role: "ADMIN", user: { active: true } },
    select: { user: { select: { email: true } } },
  });
  const { sendEmailPlateforme } = await import("@/lib/gmail");
  const suite = "Au-delà de la limite, les nouveaux fichiers sont refusés (« Espace plein »). Supprimez des fichiers inutiles ou écrivez-nous pour obtenir plus d'espace.";
  for (const a of admins) {
    if (!a.user.email) continue;
    await sendEmailPlateforme({
      to: a.user.email,
      subject: `Votre espace de stockage est utilisé à ${seuil} %`,
      text: `${texte}\n\n${suite}\n\nBattlefield`,
      html: `<p>${texte}</p><p>${suite}</p><p>Battlefield</p>`,
      fromName: "Battlefield",
    }).catch((e) => journal.warn("[stockage] courriel d'alerte impossible", e));
  }
  if (seuil >= 95) {
    const { alerterBug } = await import("@/lib/notify-admin");
    await alerterBug(`stockage-${orgId}`, texte);
  }
}

/**
 * Recalcul complet depuis le stockage (source de vérité) : somme des fichiers de l'espace de l'organisation
 * (racine pour l'opératrice, « <id>/ » pour une autre), puis correction de StorageUsage. Renvoie [avant, après].
 */
export async function recalculerStockage(orgId: string): Promise<{ avant: number; apres: number }> {
  const { stockage } = await import("@/lib/storage");
  const prefixe = orgId === ORG_OPERATEUR_ID ? "" : `${orgId}/`;
  const fichiers = await stockage(orgId).list(prefixe);
  const apres = fichiers.reduce((s, f) => s + f.taille, 0);
  const avant = await usageOctets(orgId);
  await prismaPourOrg(prisma, orgId).storageUsage.upsert({
    where: { organizationId: orgId },
    create: { organizationId: orgId, octetsUtilises: BigInt(apres), recalculeLe: new Date() },
    update: { octetsUtilises: BigInt(apres), recalculeLe: new Date() },
  });
  if (avant !== apres) journal.info(`[stockage] recalcul ${orgId} : ${avant} → ${apres} octets`);
  return { avant, apres };
}

let recalculEnCours = false;
/** Jour déjà traité par ce processus (évite toute requête aux appels suivants du worker, chaque minute). */
let jourFait: string | null = null;

/**
 * Recalcul nocturne (appelé par /api/worker/jobs) : une fois par jour après 3 h (heure de Québec), pour chaque
 * organisation qui a une limite de stockage (l'opératrice, sans limite, n'est pas parcourue : aucun changement pour Exemple).
 */
export async function recalculStockageNocturne(maintenant = new Date()): Promise<number> {
  const { partiesQuebec } = await import("@/lib/fuseau-quebec");
  if (partiesQuebec(maintenant).heure < 3 || recalculEnCours) return 0;
  const { periode } = await import("./quotas");
  const jour = periode("jour", maintenant);
  if (jourFait === jour) return 0;
  jourFait = jour;
  const { organisationsActives } = await import("@/lib/organisation/taches");
  const visees: string[] = [];
  for (const orgId of await organisationsActives()) {
    if (await regleStockage(orgId).catch(() => null)) visees.push(orgId);
  }
  if (!visees.length) return 0; // aucune organisation avec limite (Exemple seule) : rien, aucune écriture
  const { reglagesPlateforme } = await import("@/lib/reglages");
  const r = reglagesPlateforme();
  if ((await r.lire("stockage:recalcul:jour")) === jour) return 0;
  recalculEnCours = true;
  try {
    await r.ecrire("stockage:recalcul:jour", jour);
    let n = 0;
    for (const orgId of visees) {
      try {
        await recalculerStockage(orgId);
        n++;
      } catch (e) {
        journal.error(`[stockage] recalcul nocturne de ${orgId} en échec`, e);
      }
    }
    return n;
  } finally {
    recalculEnCours = false;
  }
}
