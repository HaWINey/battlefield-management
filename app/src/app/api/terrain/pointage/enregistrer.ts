/**
 * Lot 5 (L5-04) — enregistrement côté serveur des gestes de pointage reçus de la file hors ligne du téléphone.
 * Règles pures : lib/timeclock/gestes.ts (heure retenue, « à confirmer », machine d'états).
 *
 *  - L'employé est CELUI DE LA SESSION (jamais un id venu du corps) ;
 *  - un geste par transaction, sous VERROU de l'employé (`pg_advisory_xact_lock(hashtext('pointage:<employé>'))`, LE MÊME
 *    verrou que clockIn / kioskPunch de lib/actions/timeclock.ts, L2B-32) : deux envois simultanés, ou un envoi et un
 *    poinçon du kiosque, ne peuvent jamais ouvrir deux quarts ;
 *  - pointage oublié (Q-2, comme clockIn / clockOut) : quart ouvert depuis plus de 16 h = geste refusé, rien fermé
 *    d'office (règle pure dans lib/timeclock/gestes.ts) ;
 *  - IDEMPOTENT par idClient (entrée : TimeClockEntry.idClient ; sortie : idClientSortie ; pause : TimeClockBreak.idClient ;
 *    reprise : la pause déjà fermée) : un renvoi rend le même pointage, jamais un 2e.
 */
import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { dejaRecu, estConflitIdClient, MESSAGE_AUTRE } from "@/lib/hors-ligne/serveur";
import { isWithinGeofence, workedHours } from "@/lib/timeclock";
import {
  deciderGeste,
  heureDuGeste,
  noteAConfirmer,
  validerGeste,
  type EtatEmploye,
  type GestePointage,
  type HeureGeste,
  type ResultatGeste,
  type TypeGeste,
} from "@/lib/timeclock/gestes";

type Tx = PrismaClient;

/** Origine du pointage : téléphone de l'employé (défaut) ou tablette appairée du kiosque (L5-08, lib/kiosque). */
export interface SourcePointage {
  methode: "MOBILE" | "KIOSK";
  appareilKiosqueId?: string | null;
}

/** Fiche EMPLOYÉ du compte (créée au 1er pointage, comme clockIn) ; null si le compte est lié à une autre ressource. */
export async function employeDuCompte(orgId: string, user: { id: string; name?: string | null; email?: string | null }): Promise<{ id: string } | null> {
  const db = prismaPourOrg(prisma, orgId);
  const trouve = await db.resource.findFirst({ where: { userId: user.id, type: "EMPLOYE" }, select: { id: true } });
  if (trouve) return trouve;
  try {
    return await db.resource.create({
      data: { organizationId: orgId, nom: user.name ?? user.email ?? "Employé", type: "EMPLOYE", userId: user.id },
      select: { id: true },
    });
  } catch {
    // Création simultanée (clé unique du compte) ou compte lié à une ressource d'un autre type.
    return db.resource.findFirst({ where: { userId: user.id, type: "EMPLOYE" }, select: { id: true } });
  }
}

const ok = (g: GestePointage, t: HeureGeste, x: { deja: boolean; entreeId: string | null; heure: Date | null; aConfirmer?: boolean }): ResultatGeste => ({
  idClient: g.idClient,
  ok: true,
  deja: x.deja,
  entreeId: x.entreeId,
  heure: x.heure ? x.heure.toISOString() : null,
  horsLigne: t.horsLigne,
  aConfirmer: x.aConfirmer ?? false,
});
const ko = (g: GestePointage, raison: string, attendre = false): ResultatGeste => ({ idClient: g.idClient, ok: false, raison, ...(attendre ? { attendre: true } : {}) });

/** Geste déjà reçu : le même pointage (entrée visée). */
async function dejaPourGeste(db: Tx, g: GestePointage, empId: string, t: HeureGeste): Promise<ResultatGeste | null> {
  const modele = g.type === "PAUSE" ? "timeClockBreak" : "timeClockEntry";
  const d = await dejaRecu(db, modele, g.idClient, empId);
  if (d.etat === "nouveau") return null;
  if (d.etat === "autre") return ko(g, MESSAGE_AUTRE);
  let entreeId: string | null = d.id;
  if (modele === "timeClockBreak") entreeId = (await db.timeClockBreak.findFirst({ where: { id: d.id }, select: { entryId: true } }))?.entryId ?? null;
  return ok(g, t, { deja: true, entreeId, heure: null });
}

/** Marque l'entrée (hors ligne, note « à confirmer », approbation retirée) après un geste de pause. */
async function marquerEntree(tx: Tx, entreeId: string, type: TypeGeste, raisons: string[], t: HeureGeste): Promise<void> {
  if (!raisons.length && !t.horsLigne) return;
  const e = await tx.timeClockEntry.findFirst({ where: { id: entreeId }, select: { note: true } });
  if (!e) return;
  await tx.timeClockEntry.update({
    where: { id: entreeId },
    data: {
      horsLigne: true,
      ...(raisons.length ? { note: noteAConfirmer(e.note, type, raisons, t.appareil), approved: false, approvedById: null, approvedAt: null } : {}),
    },
  });
}

async function appliquer(db: Tx, orgId: string, empId: string, g: GestePointage, t: HeureGeste, source?: SourcePointage): Promise<ResultatGeste> {
  return db.$transaction(
    async (txBrut): Promise<ResultatGeste> => {
      const tx = txBrut as unknown as Tx;
      // Verrou par employé, partagé avec clockIn / kioskPunch (même clé) : lecture puis écriture atomiques.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pointage:${empId}`}))`;

      if (g.type !== "REPRISE") {
        const deja = await dejaPourGeste(tx, g, empId, t);
        if (deja) return deja;
      }

      const ouverte = await tx.timeClockEntry.findFirst({
        where: { resourceId: empId, clockOut: null },
        orderBy: { clockIn: "desc" },
        select: { id: true, clockIn: true, idClient: true, horsLigne: true, note: true, breaks: { where: { fin: null }, select: { id: true, debut: true }, take: 1 } },
      });
      const etat: EtatEmploye = {
        ouverte: ouverte ? { id: ouverte.id, clockIn: ouverte.clockIn, idClient: ouverte.idClient, pauseOuverte: ouverte.breaks[0] ?? null } : null,
        derniereSortie: null,
      };
      if (g.type === "ENTREE") {
        const der = await tx.timeClockEntry.findFirst({ where: { resourceId: empId, clockOut: { not: null } }, orderBy: { clockOut: "desc" }, select: { clockOut: true } });
        etat.derniereSortie = der?.clockOut ?? null;
      } else if (g.entreeIdClient && ouverte?.idClient !== g.entreeIdClient) {
        const n = await tx.timeClockEntry.count({ where: { resourceId: empId, idClient: g.entreeIdClient } });
        etat.entreeVisee = n > 0 ? "connue" : "inconnue";
      }
      if (g.type === "REPRISE" && g.pauseIdClient) {
        const p = await tx.timeClockBreak.findFirst({ where: { idClient: g.pauseIdClient, entry: { resourceId: empId } }, select: { id: true, entryId: true, debut: true, fin: true } });
        etat.pauseVisee = p ? { id: p.id, entreeId: p.entryId, debut: p.debut, ouverte: p.fin === null } : "inconnue";
      }

      const d = deciderGeste(etat, g, t);
      switch (d.faire) {
        case "attendre":
          return ko(g, d.raison, true);
        case "refus":
          return ko(g, d.raison);
        case "rien":
          return ok(g, t, { deja: true, entreeId: d.entreeId, heure: null });
        case "creerEntree": {
          let geo: { lat: number | null; lng: number | null; geofenceRayonM: number | null } | null = null;
          let taskId: string | null = null;
          if (g.projectId) {
            geo = await tx.project.findFirst({ where: { id: g.projectId }, select: { lat: true, lng: true, geofenceRayonM: true } });
            if (!geo) return ko(g, "Chantier introuvable.");
            if (g.taskId) taskId = (await tx.scheduleTask.findFirst({ where: { id: g.taskId, projectId: g.projectId }, select: { id: true } }))?.id ?? null;
          }
          const e = await tx.timeClockEntry.create({
            data: {
              organizationId: orgId,
              resourceId: empId,
              clockIn: d.heure,
              projectId: g.projectId ?? null,
              taskId,
              method: source?.methode ?? "MOBILE",
              ...(source?.appareilKiosqueId ? { appareilKiosqueId: source.appareilKiosqueId } : {}),
              clockInLat: g.lat ?? null,
              clockInLng: g.lng ?? null,
              clockInPhoto: g.photo ?? null,
              withinGeofence: geo ? isWithinGeofence(g.lat, g.lng, geo.lat, geo.lng, geo.geofenceRayonM) : null,
              idClient: g.idClient,
              horsLigne: t.horsLigne || d.raisons.length > 0,
              clockInAppareil: t.appareil,
              note: noteAConfirmer(null, g.type, d.raisons, t.appareil),
            },
            select: { id: true },
          });
          return ok(g, t, { deja: false, entreeId: e.id, heure: d.heure, aConfirmer: d.raisons.length > 0 });
        }
        case "fermerEntree": {
          const o = ouverte!;
          // La sortie ferme la pause en cours (jamais avant son début).
          const pauses = await tx.timeClockBreak.findMany({ where: { entryId: o.id }, select: { id: true, debut: true, fin: true, paye: true } });
          for (const p of pauses) {
            if (p.fin) continue;
            p.fin = p.debut > d.heure ? p.debut : d.heure;
            await tx.timeClockBreak.update({ where: { id: p.id }, data: { fin: p.fin } });
          }
          await tx.timeClockEntry.update({
            where: { id: o.id },
            data: {
              clockOut: d.heure,
              clockOutLat: g.lat ?? null,
              clockOutLng: g.lng ?? null,
              clockOutPhoto: g.photo ?? null,
              heuresTravaillees: workedHours(o.clockIn, d.heure, pauses),
              idClientSortie: g.idClient,
              clockOutAppareil: t.appareil,
              horsLigne: o.horsLigne || t.horsLigne || d.raisons.length > 0,
              ...(d.raisons.length ? { note: noteAConfirmer(o.note, g.type, d.raisons, t.appareil), approved: false, approvedById: null, approvedAt: null } : {}),
            },
          });
          return ok(g, t, { deja: false, entreeId: o.id, heure: d.heure, aConfirmer: d.raisons.length > 0 });
        }
        case "ouvrirPause": {
          await tx.timeClockBreak.create({ data: { organizationId: orgId, entryId: d.entreeId, debut: d.heure, idClient: g.idClient } });
          await marquerEntree(tx, d.entreeId, g.type, d.raisons, t);
          return ok(g, t, { deja: false, entreeId: d.entreeId, heure: d.heure, aConfirmer: d.raisons.length > 0 });
        }
        case "fermerPause": {
          await tx.timeClockBreak.update({ where: { id: d.pauseId }, data: { fin: d.heure } });
          await marquerEntree(tx, d.entreeId, g.type, d.raisons, t);
          return ok(g, t, { deja: false, entreeId: d.entreeId, heure: d.heure, aConfirmer: d.raisons.length > 0 });
        }
      }
    },
    { timeout: 15_000 },
  );
}

/** Un geste : appliqué sous verrou ; un conflit d'index unique (envoi simultané du même idClient) = déjà reçu. */
export async function enregistrerGeste(orgId: string, empId: string, g: GestePointage, recuLe: Date = new Date(), source?: SourcePointage): Promise<ResultatGeste> {
  const db = prismaPourOrg(prisma, orgId);
  const t = heureDuGeste(new Date(g.faitLe), g.envoyeLe ? new Date(g.envoyeLe) : null, recuLe);
  try {
    return await appliquer(db, orgId, empId, g, t, source);
  } catch (e) {
    if (!estConflitIdClient(e)) throw e;
    const deja = await dejaPourGeste(db, g, empId, t);
    if (deja) return deja;
    throw e;
  }
}

/** Lot de gestes, dans l'ordre reçu (celui de la file du téléphone). Un geste invalide ne bloque pas les suivants. */
export async function enregistrerGestes(orgId: string, empId: string, gestes: unknown[], recuLe: Date = new Date()): Promise<ResultatGeste[]> {
  const resultats: ResultatGeste[] = [];
  for (const brut of gestes) {
    const v = validerGeste(brut);
    if (!v.ok) {
      resultats.push({ idClient: v.idClient ?? "", ok: false, raison: v.raison });
      continue;
    }
    resultats.push(await enregistrerGeste(orgId, empId, v.geste, recuLe));
  }
  return resultats;
}
