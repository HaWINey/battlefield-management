/**
 * L4-08 / L4-09 — Chronomètres des leads : tâche périodique du worker (/api/worker/jobs, sous le verrou `uneSeuleFois`,
 * une passe par organisation) et lecture pour le MCP (`leads.chronometres`).
 *  - premier appel : un lead « Nouveau » jamais appelé depuis 5 minutes OUVRABLES → cloche de l'assigné (ou du bureau) ;
 *  - visite → soumission : un lead « Soumission à faire » dont la visite est finie depuis le seuil (72 h par défaut,
 *    réglage SOUMISSION_A_FAIRE de tableau-bord:seuils) sans soumission envoyée → cloche de l'assigné (ou du bureau).
 * Question Q1 de l'admin non tranchée : CLOCHE seulement (aucun texto), jamais rien au client, rien la nuit (8 h – 20 h).
 * Une seule alerte par lead et par chronomètre : marque `alerte:<chrono>:<leadId>` posée par creerSiAbsent (atomique)
 * AVANT la notification ; la tâche est donc idempotente (deux passages = une seule cloche). Marques purgées après 30 j.
 * Exclus : leads archivés, bidon (bilan-regles.raisonBidon), désabonnés (premier appel), porte-à-porte (premier appel).
 */
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesDe } from "@/lib/reglages";
import { notifier } from "@/lib/notifications/cloche";
import { raisonBidon } from "@/lib/tableau-bord/bilan-regles";
import {
  CLE_REGLAGE_SEUILS, FENETRE_ALERTE_APPEL_H, chronoPremierAppel, dansHeuresOuvrables,
  doitAlerterPremierAppel, doitAlerterVisite, etatVisite, lireSeuils, type ChronoAppel,
} from "@/lib/tableau-bord/regles";
import { SEUIL_PREMIER_APPEL_MIN } from "@/lib/rendement/heures-ouvrables";

export const PREFIXE_ALERTE_APPEL = "alerte:premier-appel:";
export const PREFIXE_ALERTE_VISITE = "alerte:visite-soumission:";
const JOUR = 86_400_000;
const PURGE_J = 30;

async function leadsNouveaux(maintenant: Date) {
  const { db } = await prismaOrg();
  return db.lead.findMany({
    where: { stage: "NOUVEAU", premierAppelLe: null, archivedAt: null, createdAt: { gte: new Date(maintenant.getTime() - FENETRE_ALERTE_APPEL_H * 3_600_000) } },
    select: {
      id: true, title: true, description: true, details: true, phone: true, stage: true, createdAt: true, premierAppelLe: true,
      source: true, optOut: true, assignedToId: true,
      _count: { select: { activities: { where: { type: "APPEL" } } } },
    },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
}

async function leadsSoumissionAFaire(maintenant: Date) {
  const { db } = await prismaOrg();
  return db.lead.findMany({
    where: { stage: "SOUMISSION_A_FAIRE", archivedAt: null },
    select: {
      id: true, title: true, description: true, details: true, phone: true, rdvAt: true, assignedToId: true,
      appointments: { where: { dateHeure: { lte: maintenant } }, select: { dateHeure: true, dureeMin: true, statut: true }, orderBy: { dateHeure: "desc" }, take: 10 },
      quotes: { where: { status: { in: ["ENVOYE", "ACCEPTE"] } }, select: { id: true }, take: 1 },
    },
    take: 500,
  });
}

const estBidon = (l: { title: string; description: string | null; details: unknown; phone: string | null }) =>
  !!raisonBidon({ titre: l.title, description: l.description, details: l.details, telephone: l.phone });

const pour = (assignedToId: string | null) => (assignedToId ? [assignedToId] : ("bureau" as const));

/** Une passe (organisation courante). Rend le nombre de leads alertés. */
export async function alerterChronometres(maintenant: Date = new Date()): Promise<number> {
  if (!dansHeuresOuvrables(maintenant)) return 0;
  const { orgId } = await prismaOrg();
  const r = reglagesDe(orgId);
  let alertes = 0;

  // ── Premier appel (L4-08) ──
  for (const l of await leadsNouveaux(maintenant)) {
    if (l.optOut || estBidon(l)) continue;
    if (!doitAlerterPremierAppel({ stage: l.stage, createdAt: l.createdAt, premierAppelLe: l.premierAppelLe, source: l.source, appels: l._count.activities }, maintenant)) continue;
    if (!(await r.creerSiAbsent(`${PREFIXE_ALERTE_APPEL}${l.id}`, maintenant.toISOString()))) continue;
    await notifier({
      type: "lead",
      titre: `Nouveau lead pas encore appelé (${SEUIL_PREMIER_APPEL_MIN} min) : ${l.title}`,
      corps: "Le premier appel est visé en moins de 5 minutes (heures ouvrables).",
      href: `/leads/${l.id}`,
      pour: pour(l.assignedToId),
    });
    alertes++;
  }

  // ── Visite → soumission envoyée (L4-09) ──
  const seuilJours = lireSeuils(await r.lire(CLE_REGLAGE_SEUILS)).SOUMISSION_A_FAIRE ?? 3;
  for (const l of await leadsSoumissionAFaire(maintenant)) {
    if (estBidon(l)) continue;
    const e = { rdvs: l.appointments, rdvAt: l.rdvAt, envoyee: l.quotes.length > 0 };
    if (!doitAlerterVisite(e, maintenant, seuilJours)) continue;
    if (!(await r.creerSiAbsent(`${PREFIXE_ALERTE_VISITE}${l.id}`, maintenant.toISOString()))) continue;
    const jours = etatVisite(e, maintenant, seuilJours).jours ?? seuilJours;
    await notifier({
      type: "alerte",
      titre: `Soumission pas encore envoyée, visite il y a ${jours} j : ${l.title}`,
      corps: `La soumission est visée dans les ${seuilJours * 24} h après la visite.`,
      href: `/leads/${l.id}`,
      pour: pour(l.assignedToId),
    });
    alertes++;
  }

  await purgerMarques(maintenant).catch(() => 0);
  return alertes;
}

/** Retire les marques « déjà alerté » de plus de 30 jours (le lead n'est plus dans aucune fenêtre d'alerte). */
async function purgerMarques(maintenant: Date): Promise<number> {
  const r = reglagesDe((await prismaOrg()).orgId);
  const limite = maintenant.getTime() - PURGE_J * JOUR;
  const vieilles: string[] = [];
  for (const p of [PREFIXE_ALERTE_APPEL, PREFIXE_ALERTE_VISITE]) {
    for (const m of await r.parPrefixe(p)) {
      const t = Date.parse(m.value);
      if (Number.isFinite(t) && t < limite) vieilles.push(m.key);
    }
  }
  if (vieilles.length) await r.supprimer(...vieilles);
  return vieilles.length;
}

// ── Lecture (MCP leads.chronometres) ─────────────────────────────────────────────────────────────────────────────

export interface LectureChronometres {
  cibles: { premierAppelMin: number; visiteSoumissionH: number };
  heuresOuvrables: boolean;
  nouveauxSansAppel: { id: string; titre: string; creeLe: string; chrono: ChronoAppel; alerteEnvoyee: boolean }[];
  visitesSansSoumission: { id: string; titre: string; finVisite: string; joursDepuisVisite: number | null; enRetard: boolean; alerteEnvoyee: boolean }[];
}

/** Leads « Nouveau » pas encore appelés (délai ouvrable) et leads « Soumission à faire » avec leur délai depuis la visite. */
export async function lireChronometres(maintenant: Date = new Date()): Promise<LectureChronometres> {
  const { orgId } = await prismaOrg();
  const r = reglagesDe(orgId);
  const seuilJours = lireSeuils(await r.lire(CLE_REGLAGE_SEUILS)).SOUMISSION_A_FAIRE ?? 3;
  const [nouveaux, aFaire] = await Promise.all([leadsNouveaux(maintenant), leadsSoumissionAFaire(maintenant)]);
  const marques = new Set(
    (await r.parCles([...nouveaux.map((l) => `${PREFIXE_ALERTE_APPEL}${l.id}`), ...aFaire.map((l) => `${PREFIXE_ALERTE_VISITE}${l.id}`)])).map((m) => m.key),
  );
  const nouveauxSansAppel: LectureChronometres["nouveauxSansAppel"] = [];
  for (const l of nouveaux) {
    if (l.optOut || estBidon(l)) continue;
    const chrono = chronoPremierAppel({ stage: l.stage, createdAt: l.createdAt, premierAppelLe: l.premierAppelLe, source: l.source, appels: l._count.activities }, maintenant);
    if (!chrono || chrono.fige) continue;
    nouveauxSansAppel.push({ id: l.id, titre: l.title, creeLe: l.createdAt.toISOString(), chrono, alerteEnvoyee: marques.has(`${PREFIXE_ALERTE_APPEL}${l.id}`) });
  }
  const visitesSansSoumission: LectureChronometres["visitesSansSoumission"] = [];
  for (const l of aFaire) {
    if (estBidon(l)) continue;
    const v = etatVisite({ rdvs: l.appointments, rdvAt: l.rdvAt, envoyee: l.quotes.length > 0 }, maintenant, seuilJours);
    if (!v.finVisite || l.quotes.length) continue;
    visitesSansSoumission.push({ id: l.id, titre: l.title, finVisite: v.finVisite.toISOString(), joursDepuisVisite: v.jours, enRetard: v.enRetard, alerteEnvoyee: marques.has(`${PREFIXE_ALERTE_VISITE}${l.id}`) });
  }
  visitesSansSoumission.sort((a, b) => a.finVisite.localeCompare(b.finVisite));
  return {
    cibles: { premierAppelMin: SEUIL_PREMIER_APPEL_MIN, visiteSoumissionH: seuilJours * 24 },
    heuresOuvrables: dansHeuresOuvrables(maintenant),
    nouveauxSansAppel,
    visitesSansSoumission,
  };
}

