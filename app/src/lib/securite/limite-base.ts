/**
 * Limite de débit EN BASE (table LimiteCompteur) : survit aux redémarrages et compte atomiquement
 * (INSERT … ON CONFLICT DO UPDATE … RETURNING), contrairement à lib/rate-limit.ts (mémoire).
 *
 * Fenêtre FIXE : la clé reçoit le numéro de la fenêtre (ex. « connexion:ip:1.2.3.4|29371234 ») ou
 * un jour (« …|2026-11-15 »). Chaque appel COMPTE la tentative, permise ou non (un robot qui insiste
 * reste bloqué). Garde-fou en panne = blocage : une erreur de base renvoie `ok: false`.
 */
import { prisma } from "@/lib/prisma";
import { journal } from "@/lib/journal";

export interface Tentative {
  ok: boolean;
  /** Tentatives comptées dans la fenêtre, celle-ci comprise (0 si la base a échoué). */
  compte: number;
}

/** Fenêtre fixe de `fenetreMs` : suffixe de clé et fin de la fenêtre. */
export function fenetreFixe(fenetreMs: number, maintenant = Date.now()): { suffixe: string; expireAt: Date } {
  const n = Math.floor(maintenant / fenetreMs);
  return { suffixe: String(n), expireAt: new Date((n + 1) * fenetreMs) };
}

/** Compte une tentative pour `cle` (déjà suffixée par sa fenêtre) ; permise tant que compte ≤ max. */
export async function compterTentative(cle: string, max: number, expireAt: Date): Promise<Tentative> {
  try {
    const lignes = await prisma.$queryRaw<{ compte: number }[]>`
      INSERT INTO "LimiteCompteur" (cle, compte, "expireAt") VALUES (${cle}, 1, ${expireAt})
      ON CONFLICT (cle) DO UPDATE SET compte = "LimiteCompteur".compte + 1
      RETURNING compte`;
    const compte = Number(lignes[0]?.compte ?? Number.POSITIVE_INFINITY);
    return { ok: compte <= max, compte };
  } catch (e) {
    journal.error("[limite] compteur en base indisponible : tentative refusée", (e as Error).message);
    return { ok: false, compte: 0 };
  }
}

/** Raccourci : fenêtre fixe de `fenetreMs` (ex. 60 000 = par minute). */
export async function limiteParFenetre(cle: string, max: number, fenetreMs: number, maintenant = Date.now()): Promise<Tentative> {
  const f = fenetreFixe(fenetreMs, maintenant);
  return compterTentative(`${cle}|${f.suffixe}`, max, f.expireAt);
}

/**
 * Lit le compte de la fenêtre en cours SANS compter de tentative (0 si rien encore). Sert à refuser AVANT de vérifier
 * (ex. une IP qui a déjà trop échoué). Panne de la base = +Infini : le garde-fou reste fermé.
 */
export async function compteFenetre(cle: string, fenetreMs: number, maintenant = Date.now()): Promise<number> {
  const f = fenetreFixe(fenetreMs, maintenant);
  try {
    const r = await prisma.limiteCompteur.findUnique({ where: { cle: `${cle}|${f.suffixe}` }, select: { compte: true } });
    return r?.compte ?? 0;
  } catch (e) {
    journal.error("[limite] compteur en base illisible : considéré comme dépassé", (e as Error).message);
    return Number.POSITIVE_INFINITY;
  }
}

/** Supprime les compteurs expirés (appelé par la purge quotidienne). */
export async function purgerCompteurs(maintenant = new Date()): Promise<number> {
  const r = await prisma.limiteCompteur.deleteMany({ where: { expireAt: { lt: maintenant } } });
  return r.count;
}

/**
 * IP du visiteur pour les limites : CF-Connecting-IP seulement (posé par Cloudflare, non falsifiable
 * derrière le tunnel). Absent = accès direct sans Cloudflare : toutes ces requêtes partagent UN seau.
 */
export function ipPourLimite(request: Request): string {
  return request.headers.get("cf-connecting-ip")?.trim() || "sans-cf";
}
