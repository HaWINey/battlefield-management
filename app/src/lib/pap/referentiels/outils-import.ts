/**
 * Plan 18 (porte-à-porte), chantier A, T1.3/T1.4/T5.1 : outillage commun des scripts d'import (app/scripts/pap/*).
 * Réservé aux scripts (jamais importé par l'application) :
 * - arguments `--nom=valeur` et drapeaux ;
 * - client Prisma sur `--db-url` (sinon DATABASE_URL), SQL brut seulement (les tables PAP ne sont pas forcément dans
 *   le client généré de l'image outils) ;
 * - téléchargement avec réessais et reprise (Range), cache local, et code de sortie 75 « réessayer plus tard » quand
 *   le serveur ne répond pas (coupure MRNF annoncée du 25 au 30 nov. 2026) ;
 * - journal ImportReferentiel (début, fin, compteurs) ; alerte à l'admin seulement avec --alerter.
 */
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { journal } from "@/lib/journal";

export const CODE_REESSAYER_PLUS_TARD = 75;

export const arg = (nom: string): string | undefined => {
  const a = process.argv.find((x) => x.startsWith(`--${nom}=`));
  return a ? a.slice(nom.length + 3) : undefined;
};
export const drapeau = (nom: string): boolean => process.argv.includes(`--${nom}`);

/** Client Prisma : --db-url=postgresql://… sinon DATABASE_URL. */
export function clientBase(): PrismaClient {
  const url = arg("db-url") ?? process.env.DATABASE_URL;
  if (!url) throw new Error("Base inconnue : passer --db-url=… ou DATABASE_URL");
  const base = url.replace(/^.*@/, "").replace(/\?.*$/, "");
  journal.info(`[pap-import] base : ${base}`);
  return new PrismaClient({ datasourceUrl: url });
}

export function dossierCache(): string {
  const d = arg("cache") ?? process.env.PAP_CACHE ?? "/tmp/pap-cache";
  mkdirSync(d, { recursive: true });
  return d;
}

export class ServeurIndisponible extends Error {}

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface MetaCache { url: string; etag: string | null; modifie: string | null; taille: number | null; le: string }

/**
 * Télécharge `url` dans `fichier` (cache) : rien n'est retéléchargé si l'ETag / Last-Modified n'a pas changé.
 * Réessais : `reessais` fois avec attente croissante (30 s, 1 min, 2 min…) ; reprise par Range si le serveur l'accepte.
 * Lance ServeurIndisponible si tout échoue (le script sort alors avec le code 75).
 */
export async function telecharger(url: string, fichier: string, opts: { reessais?: number; attenteMs?: number; forcer?: boolean } = {}): Promise<{ fichier: string; neuf: boolean }> {
  const reessais = opts.reessais ?? Number(arg("reessais") ?? 4);
  const attenteMs = opts.attenteMs ?? Number(arg("attente-ms") ?? 30_000);
  const metaF = `${fichier}.meta.json`;
  const ancien: MetaCache | null = existsSync(metaF) && existsSync(fichier) ? JSON.parse(readFileSync(metaF, "utf8")) : null;
  const part = `${fichier}.part`;
  let derniere: unknown = null;
  for (let essai = 0; essai <= reessais; essai++) {
    if (essai > 0) {
      const ms = attenteMs * 2 ** (essai - 1);
      journal.warn(`[pap-import] ${url} : essai ${essai + 1}/${reessais + 1} dans ${Math.round(ms / 1000)} s (${(derniere as Error)?.message ?? derniere})`);
      await attendre(ms);
    }
    try {
      const tete = await fetch(url, { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(60_000) });
      if (!tete.ok) throw new Error(`HEAD HTTP ${tete.status}`);
      const etag = tete.headers.get("etag");
      const modifie = tete.headers.get("last-modified");
      const taille = Number(tete.headers.get("content-length")) || null;
      if (!opts.forcer && ancien && ancien.url === url && (ancien.etag ?? "") === (etag ?? "") && (ancien.modifie ?? "") === (modifie ?? "") && (taille === null || statSync(fichier).size === taille)) {
        journal.info(`[pap-import] ${path.basename(fichier)} : déjà à jour dans le cache (${modifie ?? etag})`);
        return { fichier, neuf: false };
      }
      const deja = existsSync(part) ? statSync(part).size : 0;
      const entetes: Record<string, string> = deja > 0 && tete.headers.get("accept-ranges") === "bytes" ? { Range: `bytes=${deja}-` } : {};
      const rep = await fetch(url, { redirect: "follow", headers: entetes, signal: AbortSignal.timeout(60 * 60_000) });
      if (!rep.ok || !rep.body) throw new Error(`GET HTTP ${rep.status}`);
      const reprise = rep.status === 206;
      await pipeline(Readable.fromWeb(rep.body as import("node:stream/web").ReadableStream), createWriteStream(part, { flags: reprise ? "a" : "w" }));
      const recu = statSync(part).size;
      if (taille !== null && recu !== taille) throw new Error(`taille reçue ${recu} ≠ ${taille}`);
      renameSync(part, fichier);
      writeFileSync(metaF, JSON.stringify({ url, etag, modifie, taille, le: new Date().toISOString() } satisfies MetaCache));
      journal.info(`[pap-import] ${path.basename(fichier)} téléchargé (${Math.round(recu / 1e6)} Mo, ${modifie ?? "date inconnue"})`);
      return { fichier, neuf: true };
    } catch (e) {
      derniere = e;
    }
  }
  throw new ServeurIndisponible(`${url} injoignable après ${reessais + 1} essais : ${(derniere as Error)?.message ?? derniere}`);
}

/** Dernier import OK d'une source (pour le contrôle de volume). */
export async function dernierImportOk(db: PrismaClient, source: string): Promise<{ lues: number; debut: Date } | null> {
  const r = await db.$queryRaw<{ lues: number; debut: Date }[]>`
    SELECT lues, debut FROM "ImportReferentiel" WHERE source = ${source} AND etat = 'OK' ORDER BY debut DESC LIMIT 1`;
  return r[0] ?? null;
}

export async function debutImport(db: PrismaClient, source: string): Promise<string> {
  const id = `imp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  await db.$executeRaw`INSERT INTO "ImportReferentiel" (id, source, debut, etat) VALUES (${id}, ${source}, now(), 'EN_COURS')`;
  return id;
}

export interface Compteurs { lues: number; ajoutees: number; modifiees: number; retirees: number }

export async function finImport(db: PrismaClient, id: string, etat: "OK" | "REFUSE" | "ECHEC", c: Compteurs, message: string): Promise<void> {
  await db.$executeRaw`
    UPDATE "ImportReferentiel" SET fin = now(), etat = ${etat}, lues = ${c.lues}, ajoutees = ${c.ajoutees},
      modifiees = ${c.modifiees}, retirees = ${c.retirees}, message = ${message.slice(0, 4000)} WHERE id = ${id}`;
}

/** Alerte à l'admin (texto, au plus une fois par 6 h par clé) — seulement si --alerter (cron) ; jamais pendant un essai. */
export async function alerter(cle: string, texte: string): Promise<void> {
  if (!drapeau("alerter")) return void journal.warn(`[pap-import] (alerte non envoyée, sans --alerter) ${texte}`);
  const { alerterBug } = await import("@/lib/notify-admin");
  await alerterBug(`pap-import:${cle}`, texte);
}

/** Exécute main() avec les codes de sortie des scripts : 0 OK, 1 échec/refus, 75 serveur indisponible. */
export function lancer(nom: string, main: () => Promise<number | void>): void {
  const t0 = Date.now();
  main()
    .then((code) => {
      journal.info(`[${nom}] terminé en ${Math.round((Date.now() - t0) / 1000)} s`);
      process.exit(code ?? 0);
    })
    .catch(async (e) => {
      if (e instanceof ServeurIndisponible) {
        journal.warn(`[${nom}] serveur indisponible, réessayer plus tard : ${e.message}`);
        process.exit(CODE_REESSAYER_PLUS_TARD);
      }
      journal.error(`[${nom}] échec`, e);
      process.exit(1);
    });
}

export const memoireMo = () => Math.round(process.memoryUsage().rss / 1e6);
