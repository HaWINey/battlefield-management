/**
 * Vérification hebdomadaire des camions (module Camions et santé-sécurité, étape b, 2026-12-11).
 * - Fonctions PURES (testées) : points de la semaine (le point `mensuel` seulement la 1re semaine du mois), camions sans
 *   vérification, moment du rappel.
 * - rappelerInspections (job FLOTTE, une fois par heure) : au jour et à l'heure réglés (heure de Québec), texto au
 *   conducteur habituel de chaque camion actif sans vérification cette semaine. Un seul rappel par camion et par semaine
 *   (réglage `flotte.rappelInspection.envoyes`). Jamais pendant les heures de silence (QUIET_HOURS) ni après 20 h.
 * Les accès à la base se font par import dynamique : les tests des fonctions pures ne chargent pas Prisma.
 */
import type { PointInspection } from "./reglages";
import { jourHeureQuebec, lundiDe } from "./dates";

/** Lundi « AAAA-MM-JJ » entre le 1er et le 7 du mois = 1re semaine du mois. */
export function estPremiereSemaineDuMois(semaine: string): boolean {
  const jour = Number(semaine.slice(8, 10));
  return jour >= 1 && jour <= 7;
}

/** Points à vérifier pour la semaine : un point `mensuel` (pneu de secours) n'apparaît que la 1re semaine du mois. */
export function pointsDeLaSemaine<P extends PointInspection>(gabarit: P[], semaine: string): P[] {
  const premiere = estPremiereSemaineDuMois(semaine);
  return gabarit.filter((p) => !p.mensuel || premiere);
}

/** Camions de la liste sans aucune vérification pour la semaine donnée (lundi AAAA-MM-JJ). */
export function camionsSansVerification<V extends { id: string }>(
  vehicules: V[],
  inspections: { vehicleId: string; semaine: string }[],
  semaine: string,
): V[] {
  const faits = new Set(inspections.filter((i) => i.semaine === semaine).map((i) => i.vehicleId));
  return vehicules.filter((v) => !faits.has(v.id));
}

/** Dernière heure (exclue) où un texto peut partir à un employé : rien après 20 h. */
export const HEURE_LIMITE_TEXTO = 20;

/** Heures de silence « 21-09 » → { debut, fin } (null si absent ou illisible). */
function plageSilence(spec: string | undefined): { debut: number; fin: number } | null {
  const m = (spec ?? "").match(/^(\d{1,2})-(\d{1,2})$/);
  return m ? { debut: Number(m[1]), fin: Number(m[2]) } : null;
}

function enSilence(heure: number, spec: string | undefined): boolean {
  const p = plageSilence(spec);
  if (!p) return false;
  return p.debut > p.fin ? heure >= p.debut || heure < p.fin : heure >= p.debut && heure < p.fin;
}

/**
 * Heure réelle du rappel : l'heure réglée, repoussée à la fin des heures de silence si elle y tombe (ex. 7 h avec
 * « 21-09 » → 9 h). null si aucune heure de la journée ne convient (après 20 h).
 */
export function heureEffectiveRappel(heure: number, silence: string | undefined): number | null {
  for (let h = heure; h < HEURE_LIMITE_TEXTO; h++) if (!enSilence(h, silence)) return h;
  return null;
}

/**
 * Vrai à l'heure du rappel : le bon jour de la semaine (heure de Québec) et l'heure effective. Les heures suivantes du
 * même jour (jusqu'à 20 h) rattrapent un passage du job manqué ; le garde-fou « un rappel par camion et par semaine »
 * empêche tout doublon.
 */
export function estMomentDuRappel(maintenant: Date, reglage: { jour: number; heure: number }, silence?: string): boolean {
  const { jour, heure } = jourHeureQuebec(maintenant);
  if (jour !== reglage.jour) return false;
  const effective = heureEffectiveRappel(reglage.heure, silence);
  if (effective === null) return false;
  return heure >= effective && heure < HEURE_LIMITE_TEXTO && !enSilence(heure, silence);
}

export function texteRappel(nomCamion: string, lien: string): string {
  return `Vérification du camion ${nomCamion} à faire : ${lien}`;
}

export const CLE_RAPPELS_ENVOYES = "flotte.rappelInspection.envoyes";

/** Mémoire des rappels envoyés : { semaine, vehicules: [ids] } (remise à zéro chaque semaine). */
export function lireEnvoyes(brut: string | null, semaine: string): Set<string> {
  if (!brut) return new Set();
  try {
    const o = JSON.parse(brut) as { semaine?: string; vehicules?: string[] };
    return o.semaine === semaine && Array.isArray(o.vehicules) ? new Set(o.vehicules) : new Set();
  } catch {
    return new Set();
  }
}

/** Libellé d'un camion : « Exemple 01 · F-150 blanc » si un numéro d'unité existe. */
export function nomCamion(v: { nom: string; numeroUnite?: string | null }): string {
  return v.numeroUnite ? `${v.numeroUnite} · ${v.nom}` : v.nom;
}

/** Job FLOTTE (horaire) : rappel de la vérification hebdomadaire. Rend le nombre de textos envoyés. */
export async function rappelerInspections(maintenant: Date = new Date()): Promise<number> {
  const { prismaOrg } = await import("@/lib/organisation/db");
  const { lireReglagesFlotte } = await import("./reglages");
  const { reglagesDe } = await import("@/lib/reglages");
  const { journal } = await import("@/lib/journal");
  const { db, orgId } = await prismaOrg();
  const reglages = await lireReglagesFlotte(orgId);
  if (!estMomentDuRappel(maintenant, reglages.rappelInspection, process.env.QUIET_HOURS)) return 0;

  const semaine = lundiDe(maintenant);
  const vehicules = await db.vehicle.findMany({
    where: { statut: "ACTIF", actif: true, conducteurHabituelId: { not: null } },
    select: { id: true, nom: true, numeroUnite: true, conducteurHabituelId: true },
  });
  if (!vehicules.length) return 0;
  const inspections = await db.vehicleInspection.findMany({
    where: { semaine, genre: "HEBDO", vehicleId: { in: vehicules.map((v) => v.id) } },
    select: { vehicleId: true, semaine: true },
  });
  const r = reglagesDe(orgId);
  const envoyes = lireEnvoyes(await r.lire(CLE_RAPPELS_ENVOYES), semaine);
  const aRappeler = camionsSansVerification(vehicules, inspections, semaine).filter((v) => !envoyes.has(v.id));
  if (!aRappeler.length) return 0;

  const conducteurs = await db.resource.findMany({
    where: { id: { in: [...new Set(aRappeler.map((v) => v.conducteurHabituelId as string))] }, actif: true },
    select: { id: true, nom: true, telephone: true },
  });
  const parId = new Map(conducteurs.map((c) => [c.id, c]));
  const { startChat } = await import("@/lib/sms");
  const { lienCrm } = await import("@/lib/notify-admin");
  const lien = lienCrm("/m/camion");
  let n = 0;
  for (const v of aRappeler) {
    const c = parId.get(v.conducteurHabituelId as string);
    // Un seul essai par camion et par semaine, envoyé ou non (sans cellulaire, conducteur inactif, échec Twilio) :
    // jamais de boucle de textos.
    envoyes.add(v.id);
    if (!c?.telephone) {
      journal.info(`[flotte] rappel de vérification : ${nomCamion(v)} sans conducteur joignable (aucun cellulaire)`);
      continue;
    }
    try {
      await startChat(c.telephone, texteRappel(nomCamion(v), lien), { categorie: "INTERNE", automatique: true, source: "rappel d'inspection du camion" });
      n++;
    } catch (e) {
      journal.warn(`[flotte] rappel de vérification à ${c.nom} en échec`, (e as Error).message);
    }
  }
  await r.ecrire(CLE_RAPPELS_ENVOYES, JSON.stringify({ semaine, vehicules: [...envoyes] }));
  if (n) journal.info(`[flotte] ${n} rappel(s) de vérification hebdomadaire envoyé(s) (semaine du ${semaine})`);
  return n;
}

/** État de la semaine (bureau, MCP) : camions actifs, vérification faite ou non, par qui, quand, problème signalé. */
export interface EtatCamionSemaine {
  vehicleId: string;
  camion: string;
  conducteur: string | null;
  faite: boolean;
  par: string | null;
  le: string | null;
  problemeSignale: boolean;
}

export async function lireEtatSemaine(semaine: string = lundiDe()): Promise<{ semaine: string; camions: EtatCamionSemaine[] }> {
  const { prismaOrg } = await import("@/lib/organisation/db");
  const { db } = await prismaOrg();
  const vehicules = await db.vehicle.findMany({
    where: { statut: "ACTIF", actif: true },
    orderBy: [{ numeroUnite: "asc" }, { nom: "asc" }],
    select: { id: true, nom: true, numeroUnite: true, conducteurHabituelId: true },
  });
  const [inspections, conducteurs] = await Promise.all([
    db.vehicleInspection.findMany({
      where: { semaine, genre: "HEBDO", vehicleId: { in: vehicules.map((v) => v.id) } },
      orderBy: { date: "desc" },
      select: { vehicleId: true, date: true, faitParId: true, problemeSignale: true },
    }),
    db.resource.findMany({
      where: { id: { in: vehicules.map((v) => v.conducteurHabituelId).filter((x): x is string => !!x) } },
      select: { id: true, nom: true },
    }),
  ]);
  const derniere = new Map<string, (typeof inspections)[number]>();
  for (const i of inspections) if (!derniere.has(i.vehicleId)) derniere.set(i.vehicleId, i);
  const ids = [...new Set(inspections.map((i) => i.faitParId).filter((x): x is string => !!x))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
  const nomUser = new Map(users.map((u) => [u.id, u.name || u.email || "?"]));
  const nomConducteur = new Map(conducteurs.map((c) => [c.id, c.nom]));
  return {
    semaine,
    camions: vehicules.map((v) => {
      const i = derniere.get(v.id);
      return {
        vehicleId: v.id,
        camion: nomCamion(v),
        conducteur: v.conducteurHabituelId ? nomConducteur.get(v.conducteurHabituelId) ?? null : null,
        faite: !!i,
        par: i?.faitParId ? nomUser.get(i.faitParId) ?? null : null,
        le: i ? i.date.toISOString() : null,
        problemeSignale: i?.problemeSignale ?? false,
      };
    }),
  };
}

/** Historique des vérifications d'un véhicule (fiche bureau, MCP), plus récentes d'abord. */
export interface LigneHistorique {
  id: string;
  semaine: string;
  le: string;
  par: string | null;
  odometre: number | null;
  problemeSignale: boolean;
  problemes: { cle: string; libelle: string; note?: string }[];
  photos: number;
  documentIds: string[];
}

export async function lireHistoriqueVerifications(vehicleId: string, limite: number = 12): Promise<LigneHistorique[]> {
  const { prismaOrg } = await import("@/lib/organisation/db");
  const { db } = await prismaOrg();
  const lignes = await db.vehicleInspection.findMany({
    where: { vehicleId, genre: "HEBDO" },
    orderBy: { date: "desc" },
    take: Math.min(Math.max(1, Math.round(limite) || 12), 100),
    select: { id: true, semaine: true, date: true, faitParId: true, odometre: true, problemeSignale: true, points: true, documentIds: true },
  });
  const ids = [...new Set(lignes.map((l) => l.faitParId).filter((x): x is string => !!x))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
  const nomUser = new Map(users.map((u) => [u.id, u.name || u.email || "?"]));
  return lignes.map((l) => {
    const points = (Array.isArray(l.points) ? l.points : []) as unknown as { cle: string; libelle: string; ok: boolean; note?: string }[];
    return {
      id: l.id,
      semaine: l.semaine,
      le: l.date.toISOString(),
      par: l.faitParId ? nomUser.get(l.faitParId) ?? null : null,
      odometre: l.odometre,
      problemeSignale: l.problemeSignale,
      problemes: points.filter((p) => p && p.ok === false).map((p) => ({ cle: p.cle, libelle: p.libelle, note: p.note })),
      photos: l.documentIds.length,
      documentIds: l.documentIds,
    };
  });
}
