/**
 * L5-08 — règles PURES du kiosque sur appareil dédié (ni base ni réseau) : jeton et code d'appairage, témoin, prénoms
 * affichés, validation de la demande de pointage. Utilisé par lib/kiosque/appareil.ts et les routes /api/kiosque/*.
 */
import { createHash, randomBytes, randomInt } from "node:crypto";
import { ID_CLIENT_RE } from "@/lib/hors-ligne/terrain";

/** Témoin httpOnly de la tablette (chemin limité aux routes du kiosque). */
export const TEMOIN_KIOSQUE = "bm_kiosque";
export const CHEMIN_TEMOIN = "/api/kiosque";
export const DUREE_TEMOIN_S = 90 * 24 * 3600;
export const DUREE_CODE_MS = 10 * 60_000;
export const MAX_APPAREILS_ACTIFS = 20;
export const FENETRE_ESSAIS_MS = 15 * 60_000;
export const MAX_ECHECS_NIP_EMPLOYE = 5;
export const MAX_ECHECS_APPAREIL = 15;
/** Plafond QUOTIDIEN d'échecs par appareil (jour de Québec) : au-delà, bloqué jusqu'au lendemain ou au déblocage par un ADMIN. */
export const MAX_ECHECS_APPAREIL_JOUR = 50;
export const MAX_ESSAIS_CODE_IP = 10;
/** La dernière utilisation n'est réécrite qu'une fois par 10 min. */
export const USAGE_MS = 10 * 60_000;

/** Sans 0/O, 1/I/L : le code se tape sans ambiguïté sur une tablette. */
const ALPHABET_CODE = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const LONGUEUR_CODE = 8;
const FORMAT_JETON = /^[A-Za-z0-9_-]{43}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const NIP_RE = /^\d{4,8}$/;

export const MESSAGE_TROP_ESSAIS = "Trop d'essais : réessayez dans 15 minutes.";
export const MESSAGE_APPAREIL_BLOQUE = "Trop d'essais ratés sur cette tablette : réessayez dans 15 minutes.";
export const MESSAGE_APPAREIL_BLOQUE_JOUR = "Trop de NIP ratés aujourd'hui sur cette tablette : elle est bloquée jusqu'à demain (le bureau peut la débloquer).";
export const MESSAGE_NIP = "NIP incorrect";
export const MESSAGE_EMPLOYE = "Employé invalide";

// ── Jeton et code (purs) ────────────────────────────────────────────────────────────────────

export const genererJetonAppareil = (): string => randomBytes(32).toString("base64url");
export const empreinte = (secret: string): string => createHash("sha256").update(secret, "utf8").digest("hex");
export const jetonBienForme = (j: unknown): j is string => typeof j === "string" && FORMAT_JETON.test(j);

export function genererCode(): string {
  let c = "";
  for (let i = 0; i < LONGUEUR_CODE; i++) c += ALPHABET_CODE[randomInt(ALPHABET_CODE.length)];
  return c;
}

/** « abcd-efgh » → « ABCDEFGH » ; null si la forme n'est pas celle d'un code (aucune recherche en base). */
export function normaliserCode(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 30) return null;
  const c = v.toUpperCase().replace(/[\s-]/g, "");
  if (c.length !== LONGUEUR_CODE) return null;
  for (const ch of c) if (!ALPHABET_CODE.includes(ch)) return null;
  return c;
}

/** « ABCDEFGH » → « ABCD-EFGH » (affichage). */
export const codeAffiche = (c: string): string => `${c.slice(0, 4)}-${c.slice(4)}`;

/** Lit le jeton d'appareil dans l'en-tête Cookie (la route ne passe pas par next/headers). */
export function jetonDuTemoin(entete: string | null | undefined): string | null {
  if (!entete) return null;
  for (const morceau of entete.split(";")) {
    const i = morceau.indexOf("=");
    if (i < 0) continue;
    if (morceau.slice(0, i).trim() === TEMOIN_KIOSQUE) {
      const v = morceau.slice(i + 1).trim();
      return jetonBienForme(v) ? v : null;
    }
  }
  return null;
}

/**
 * Prénoms montrés sur la tablette (jamais le nom complet ni rien d'autre) : 1er mot du nom ; deux prénoms pareils →
 * initiale du nom de famille (« Marc B. »). Triés.
 */
export function prenomsAffiches(employes: { id: string; nom: string }[]): { id: string; prenom: string }[] {
  const mots = employes.map((e) => ({ id: e.id, mots: e.nom.trim().split(/\s+/).filter(Boolean) }));
  const compte = new Map<string, number>();
  for (const m of mots) {
    const p = (m.mots[0] ?? "").toLocaleLowerCase("fr");
    compte.set(p, (compte.get(p) ?? 0) + 1);
  }
  return mots
    .map((m) => {
      const prenom = m.mots[0] ?? "Employé";
      const double = (compte.get(prenom.toLocaleLowerCase("fr")) ?? 0) > 1 && m.mots[1];
      return { id: m.id, prenom: double ? `${prenom} ${m.mots[1][0].toLocaleUpperCase("fr")}.` : prenom };
    })
    .sort((a, b) => a.prenom.localeCompare(b.prenom, "fr"));
}

export type TypePointageKiosque = "ENTREE" | "SORTIE";

export interface DemandePointage {
  resourceId: string;
  nip: string;
  type: TypePointageKiosque;
  idClient: string;
}

export type ResultatPointageKiosque =
  | { ok: true; type: TypePointageKiosque; prenom: string; heure: string | null; deja: boolean }
  | { ok: false; error: string };

/** Corps reçu de la tablette → demande validée, ou message. */
export function validerDemande(v: unknown): { ok: true; demande: DemandePointage } | { ok: false; error: string } {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, error: "Demande illisible." };
  const o = v as Record<string, unknown>;
  if (typeof o.resourceId !== "string" || !ID_RE.test(o.resourceId)) return { ok: false, error: MESSAGE_EMPLOYE };
  if (typeof o.nip !== "string" || !NIP_RE.test(o.nip)) return { ok: false, error: MESSAGE_NIP };
  if (o.type !== "ENTREE" && o.type !== "SORTIE") return { ok: false, error: "Choisissez Entrée ou Sortie." };
  if (typeof o.idClient !== "string" || !ID_CLIENT_RE.test(o.idClient)) return { ok: false, error: "Demande illisible." };
  return { ok: true, demande: { resourceId: o.resourceId, nip: o.nip, type: o.type, idClient: o.idClient } };
}

