import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { Salle, type OpNumerotee, type PresencePublique } from "./salle";
import type { Operation } from "./fusion";

/**
 * Bus du relevé en direct, EN MÉMOIRE du processus Next — même mécanisme que le chat et la cloche (lib/chat/bus.ts) :
 * le CRM tourne dans UN seul conteneur, tous les flux SSE (/api/fiches/direct/<id>/flux) y sont abonnés.
 * ⚠️ Plusieurs instances un jour : passer à Postgres LISTEN/NOTIFY (même interface), comme le chat.
 *
 * Clé = organisation + fiche : une fiche d'une autre entreprise n'a jamais la même salle, même avec le même id.
 * Les routes vérifient la session, le rôle et que la fiche appartient à l'organisation AVANT d'appeler ce module.
 */
export type EvenementDirect =
  | { t: "ops"; ops: OpNumerotee[] }
  | { t: "presence"; presents: PresencePublique[] };

interface Etat { salles: Map<string, Salle>; bus: EventEmitter; menage: number }
const g = globalThis as unknown as { __busReleve?: Etat };
const etat: Etat = g.__busReleve ?? (g.__busReleve = { salles: new Map(), bus: new EventEmitter().setMaxListeners(0), menage: 0 });

/** Salle oubliée après 12 h sans personne ni opération. */
const OUBLI_MS = 12 * 3600_000;
const cle = (orgId: string, ficheId: string) => `${orgId}:${ficheId}`;

function menage(maintenant: number) {
  if (maintenant - etat.menage < 10 * 60_000) return;
  etat.menage = maintenant;
  for (const [k, s] of etat.salles) if (s.inactive(maintenant, OUBLI_MS) && etat.bus.listenerCount(k) === 0) etat.salles.delete(k);
}

export function salle(orgId: string, ficheId: string): Salle {
  const maintenant = Date.now();
  menage(maintenant);
  const k = cle(orgId, ficheId);
  let s = etat.salles.get(k);
  if (!s) { s = new Salle(randomUUID().slice(0, 8), maintenant); etat.salles.set(k, s); }
  return s;
}

export function publierOps(orgId: string, ficheId: string, ops: readonly Operation[]): OpNumerotee[] {
  const nouvelles = salle(orgId, ficheId).ajouter(ops, Date.now());
  if (nouvelles.length) etat.bus.emit(cle(orgId, ficheId), { t: "ops", ops: nouvelles } satisfies EvenementDirect);
  return nouvelles;
}

export function diffuserPresence(orgId: string, ficheId: string) {
  etat.bus.emit(cle(orgId, ficheId), { t: "presence", presents: salle(orgId, ficheId).presents(Date.now()) } satisfies EvenementDirect);
}

export function abonnerFiche(orgId: string, ficheId: string, fn: (e: EvenementDirect) => void): () => void {
  const k = cle(orgId, ficheId);
  etat.bus.on(k, fn);
  return () => etat.bus.off(k, fn);
}

export function nombreAbonnes(orgId: string, ficheId: string): number {
  return etat.bus.listenerCount(cle(orgId, ficheId));
}

/** Présences d'une fiche (lecture seule ; aucune salle créée pour une fiche que personne n'a ouverte). */
export function presentsFiche(orgId: string, ficheId: string): PresencePublique[] {
  return etat.salles.get(cle(orgId, ficheId))?.presents(Date.now()) ?? [];
}

/** Toutes les fiches de l'organisation où quelqu'un est présent (MCP « qui est sur quel relevé »). */
export function fichesAvecPresents(orgId: string): { ficheId: string; presents: PresencePublique[] }[] {
  const out: { ficheId: string; presents: PresencePublique[] }[] = [];
  const maintenant = Date.now();
  for (const [k, s] of etat.salles) {
    if (!k.startsWith(`${orgId}:`)) continue;
    const presents = s.presents(maintenant);
    if (presents.length) out.push({ ficheId: k.slice(orgId.length + 1), presents });
  }
  return out;
}
