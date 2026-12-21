/**
 * Source « Permis délivrés à la Ville de Québec » — données ouvertes (Données Québec,
 * licence CC-BY 4.0, citation : VILLE DE QUÉBEC), CSV ~17 Mo, mis à jour chaque semaine.
 * https://www.donneesquebec.ca/recherche/dataset/permis-delivres-ville-de-quebec
 *
 * Un permis = un SIGNAL de travaux à une ADRESSE (piscine creusée → aménagement autour,
 * maison neuve → entrée de pavé, garage attaché → nouvelle entrée…). Le jeu de données ne
 * contient AUCUN nom ni téléphone : la prospection se fait par l'adresse (publipostage
 * « À l'occupant », visite), jamais par du démarchage nominatif.
 *
 * Fonctions pures (classement, adresse) testées ; le téléchargement est lu en flux.
 */
import { getIdentite } from "@/lib/organisation/parametres";
import { Readable } from "node:stream";
import { parse } from "csv-parse";

export const PERMIS_CSV_URL =
  "https://www.donneesquebec.ca/recherche/dataset/879abf6e-c6b2-430a-b44a-16335467c6f6/resource/9555031e-cfc5-4b78-bec9-4ab84b549f67/download/vdq-permis.csv";

import { SIGNAUX_PERMIS, signalDuPermis, signalParCle, type SignalPermis } from "./permis-signaux";
export { SIGNAUX_PERMIS, signalDuPermis, signalParCle, type SignalPermis };

const CP = /([A-Z]\d[A-Z])\s?(\d[A-Z]\d)\s*$/i;
/** « 3512 Chemin Sainte-Foy Québec Québec G1X1S8 » → adresse lisible + code postal. Sans numéro civique → null. */
export function lireAdresse(brute: string): { adresse: string; codePostal: string | null } | null {
  const t = brute.replace(/\s+/g, " ").trim();
  if (!/^\d/.test(t)) return null;
  const m = CP.exec(t);
  const codePostal = m ? `${m[1]} ${m[2]}`.toUpperCase() : null;
  const sansCp = m ? t.slice(0, m.index).trim() : t;
  const adresse = sansCp.replace(/(?:\s+Québec){1,2}$/i, "") + ", Québec";
  return { adresse, codePostal };
}

export interface PermisLu {
  numero: string;
  dateDelivrance: Date;
  adresse: string;
  codePostal: string | null;
  arrondissement: string | null;
  domaine: string;
  typePermis: string | null;
  raison: string;
  latitude: number | null;
  longitude: number | null;
  signal: string;
}

interface Rangee {
  NUMERO_PERMIS: string; DATE_DELIVRANCE: string; ADRESSE_TRAVAUX: string; DOMAINE: string;
  TYPE_PERMIS: string; ARRONDISSEMENT: string; RAISON: string; LONGITUDE: string; LATITUDE: string;
}

/** Une rangée du CSV → permis retenu, ou null (pas un signal, pas d'adresse, trop ancien). */
export function lireRangee(r: Rangee, depuis: Date): PermisLu | null {
  const numero = (r.NUMERO_PERMIS ?? "").trim();
  const date = new Date(`${(r.DATE_DELIVRANCE ?? "").trim()}T12:00:00Z`);
  if (!numero || isNaN(date.getTime()) || date < depuis) return null;
  const raison = (r.RAISON ?? "").replace(/\s+/g, " ").trim();
  const signal = signalDuPermis(raison);
  if (!signal) return null;
  const a = lireAdresse(r.ADRESSE_TRAVAUX ?? "");
  if (!a) return null;
  const nombre = (v: string) => { const n = Number(v); return v && isFinite(n) && n !== 0 ? n : null; };
  return {
    numero, dateDelivrance: date, adresse: a.adresse.slice(0, 200), codePostal: a.codePostal,
    arrondissement: (r.ARRONDISSEMENT ?? "").trim() || null, domaine: (r.DOMAINE ?? "").trim().slice(0, 100),
    typePermis: (r.TYPE_PERMIS ?? "").trim() || null, raison: raison.slice(0, 300),
    latitude: nombre(r.LATITUDE), longitude: nombre(r.LONGITUDE), signal: signal.cle,
  };
}

/** Télécharge le CSV (flux, 60 s max) et retourne les permis retenus depuis `jours` jours. */
export async function lirePermisQuebec(jours: number, url = PERMIS_CSV_URL): Promise<{ retenus: PermisLu[]; lues: number }> {
  const { reserverScraping } = await import("@/lib/acces/quotas"); // module 13 R11 : fonction + requêtes du jour
  await reserverScraping("scraping_permis");
  const res = await fetch(url, {
    headers: { "User-Agent": `BattlefieldCRM/1.0 (donnees ouvertes; contact: ${(await getIdentite()).courriel ?? "n/d"})` },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok || !res.body) throw new Error(`Téléchargement des permis : HTTP ${res.status}`);
  const depuis = new Date(Date.now() - jours * 86400000);
  const retenus: PermisLu[] = [];
  let lues = 0;
  const parseur = Readable.fromWeb(res.body as never).pipe(parse({ columns: true, bom: true, skip_empty_lines: true, relax_column_count: true }));
  for await (const r of parseur as AsyncIterable<Rangee>) {
    lues++;
    const p = lireRangee(r, depuis);
    if (p) retenus.push(p);
  }
  if (lues < 1000) throw new Error(`Fichier de permis inattendu (${lues} lignes) — import annulé.`);
  return { retenus, lues };
}
