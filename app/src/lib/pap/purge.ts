/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §6, T2.15) — purges Loi 25 du porte-à-porte (job quotidien PAP_PURGE).
 * Durées : réglages pap:purge:* (lib/pap/reglages.ts), documentées dans l'EFVP.
 *
 * | Donnée                         | Durée défaut | Effet                                                            |
 * | Cognages « Pas là » / accroche | 6 mois       | supprimés                                                        |
 * | « Pas intéressé »              | 12 mois      | cognages supprimés, la porte redevient neutre                    |
 * | Positions GPS                  | 30 jours     | supprimées                                                       |
 * | Prospect sans suite            | 6 mois       | nom, téléphone, courriel, notes du lead PAP effacés (anonymisé)  |
 * | Notes de cognage               | 12 mois      | note effacée (le cognage reste)                                  |
 * | Ne pas cogner                  | permanent    | rien (jusqu'à une demande de retrait)                            |
 * Après une purge, seuls des COMPTEURS ANONYMES restent (réglage pap:stats:purges : par mois et par statut).
 */
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { reglagesDe } from "@/lib/reglages";
import { journal } from "@/lib/journal";
import { CLE_COMPTEURS_PURGE, lireReglagesPap, type CleDureePurge } from "./reglages";

const JOUR_MS = 86_400_000;

/** Seuils de purge (pur) : instant avant lequel chaque donnée est purgée. */
export function seuilsPurge(durees: Record<CleDureePurge, number>, maintenant: Date): Record<CleDureePurge, Date> {
  const s = {} as Record<CleDureePurge, Date>;
  for (const k of Object.keys(durees) as CleDureePurge[]) s[k] = new Date(maintenant.getTime() - durees[k] * JOUR_MS);
  return s;
}

/** Étapes où un lead PAP est « sans suite » (aucune soumission, aucun projet). */
export const ETAPES_SANS_SUITE = ["NOUVEAU", "CONTACTE", "APPEL_SANS_REPONSE", "PERDU", "A_RELANCER", "PLUS_TARD", "PAS_SUR"] as const;

/** Ajoute des compteurs anonymes (pur) : { "AAAA-MM": { code: n } }. */
export function ajouterCompteurs(avant: Record<string, Record<string, number>>, ajouts: { mois: string; code: string }[]): Record<string, Record<string, number>> {
  const r: Record<string, Record<string, number>> = JSON.parse(JSON.stringify(avant ?? {}));
  for (const a of ajouts) {
    r[a.mois] ??= {};
    r[a.mois][a.code] = (r[a.mois][a.code] ?? 0) + 1;
  }
  return r;
}

export interface BilanPurge {
  cognagesPasLa: number;
  cognagesRefus: number;
  portesNeutres: number;
  positions: number;
  prospects: number;
  notes: number;
}

/** Purge d'une organisation. Idempotente (une 2e passe ne trouve plus rien). */
export async function purgerPap(orgId: string, maintenant = new Date()): Promise<BilanPurge> {
  const db = prismaPourOrg(prisma, orgId);
  const { purge } = await lireReglagesPap(orgId);
  const s = seuilsPurge(purge, maintenant);

  // Compteurs anonymes AVANT la suppression des cognages.
  const aSupprimer = await db.cognage.findMany({
    where: {
      OR: [
        { faitLe: { lt: s.pasLa }, statut: { type: { in: ["TENTATIVE", "ACCROCHE"] } } },
        { faitLe: { lt: s.refus }, statut: { type: "REFUS" } },
      ],
    },
    select: { id: true, faitLe: true, statut: { select: { code: true, type: true } } },
  });
  if (aSupprimer.length) {
    const r = reglagesDe(orgId);
    let avant: Record<string, Record<string, number>> = {};
    try { avant = JSON.parse((await r.lire(CLE_COMPTEURS_PURGE)) ?? "{}"); } catch { avant = {}; }
    const apres = ajouterCompteurs(avant, aSupprimer.map((c) => ({ mois: c.faitLe.toISOString().slice(0, 7), code: c.statut.code })));
    await r.ecrire(CLE_COMPTEURS_PURGE, JSON.stringify(apres));
  }
  const idsPasLa = aSupprimer.filter((c) => c.statut.type !== "REFUS").map((c) => c.id);
  const idsRefus = aSupprimer.filter((c) => c.statut.type === "REFUS").map((c) => c.id);
  const cognagesPasLa = idsPasLa.length ? (await db.cognage.deleteMany({ where: { id: { in: idsPasLa } } })).count : 0;
  const cognagesRefus = idsRefus.length ? (await db.cognage.deleteMany({ where: { id: { in: idsRefus } } })).count : 0;

  // « Pas intéressé » échu : la porte redevient neutre (le blocage de 12 mois est fini).
  const portesNeutres = (await db.porte.updateMany({
    where: { statut: { type: "REFUS" }, derniereVisite: { lt: s.refus }, bloqueeSansFin: false },
    data: { statutId: null, bloqueeJusqua: null, tentatives: 0 },
  })).count;

  const positions = (await db.positionVendeur.deleteMany({ where: { at: { lt: s.positions } } })).count;
  const notes = (await db.cognage.updateMany({ where: { faitLe: { lt: s.notes }, note: { not: null } }, data: { note: null } })).count;

  // Prospect sans suite : lead PAP sans RDV, sans soumission, sans client, rien depuis 6 mois → anonymisé.
  const prospects = await db.lead.findMany({
    where: {
      source: "PORTE_A_PORTE", clientId: null, updatedAt: { lt: s.prospect }, stage: { in: [...ETAPES_SANS_SUITE] },
      appointments: { none: {} }, quotes: { none: {} }, NOT: { title: "Prospect porte-à-porte (effacé)" },
    },
    select: { id: true },
    take: 500,
  });
  for (const p of prospects) {
    await db.contact.deleteMany({ where: { leadId: p.id } });
    await db.lead.updateMany({
      where: { id: p.id },
      data: { title: "Prospect porte-à-porte (effacé)", phone: null, chatGuid: null, description: null, details: {}, qualificationData: {}, civilite: null, archivedAt: maintenant },
    });
  }

  const bilan = { cognagesPasLa, cognagesRefus, portesNeutres, positions, prospects: prospects.length, notes };
  if (Object.values(bilan).some((n) => n > 0)) journal.info(`[pap] purge Loi 25 (organisation ${orgId}) : ${JSON.stringify(bilan)}`);
  return bilan;
}
