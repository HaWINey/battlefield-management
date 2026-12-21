/**
 * Copie LOCALE (téléphone) d'un rapport d'accident de véhicule en cours (étape c, 2026-12-11), modèle de l'appli
 * porte-à-porte (components/pap/terrain/stockage-local.ts) : IndexedDB « flotte-accident », table « kv », sans dépendance.
 * Sert quand le réseau tombe sur les lieux : le brouillon, les photos pas encore envoyées et une soumission en attente
 * restent dans le téléphone et repartent tout seuls au retour du signal (formulaire.tsx).
 * Client seulement. Sans IndexedDB (navigation privée) : repli en mémoire.
 */
import type { CategoriePhoto, DonneesAccident } from "./accident-regles";

const BASE = "flotte-accident";
const TABLE = "kv";
/** Clé d'un rapport pas encore créé au serveur (un seul à la fois). */
export const CLE_NOUVEAU = "nouveau";

export interface PhotoEnAttente { uid: string; categorie: CategoriePhoto; nom: string; type: string; blob: Blob }

export interface CopieLocale {
  /** Id serveur une fois créé (null tant que le premier enregistrement n'a pas passé). */
  id: string | null;
  donnees: DonneesAccident;
  etape: number;
  /** Changements pas encore enregistrés au serveur. */
  aEnvoyer: boolean;
  photos: PhotoEnAttente[];
  /** Soumission demandée hors ligne : partira dès le retour du signal. */
  soumission: { nom: string; image: string } | null;
  majLe: number;
}

const memoire = new Map<string, unknown>();
let ouverture: Promise<IDBDatabase | null> | null = null;

function ouvrir(): Promise<IDBDatabase | null> {
  if (ouverture) return ouverture;
  ouverture = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const r = indexedDB.open(BASE, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(TABLE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
      r.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return ouverture;
}

function requete<T>(mode: IDBTransactionMode, f: (t: IDBObjectStore) => IDBRequest): Promise<T | undefined> {
  return ouvrir().then((db) => new Promise<T | undefined>((resolve, reject) => {
    if (!db) return resolve(undefined);
    const tx = db.transaction(TABLE, mode);
    const r = f(tx.objectStore(TABLE));
    tx.oncomplete = () => resolve(r.result as T);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export async function lireCopie(cle: string): Promise<CopieLocale | null> {
  try {
    const db = await ouvrir();
    if (!db) return (memoire.get(cle) as CopieLocale) ?? null;
    return ((await requete<CopieLocale>("readonly", (t) => t.get(cle))) ?? null) as CopieLocale | null;
  } catch {
    return null;
  }
}

export async function ecrireCopie(cle: string, copie: CopieLocale): Promise<void> {
  try {
    const db = await ouvrir();
    if (!db) { memoire.set(cle, copie); return; }
    await requete("readwrite", (t) => t.put(copie, cle));
  } catch {
    memoire.set(cle, copie);
  }
}

export async function effacerCopie(cle: string): Promise<void> {
  memoire.delete(cle);
  try {
    const db = await ouvrir();
    if (db) await requete("readwrite", (t) => t.delete(cle));
  } catch {
    /* rien à effacer */
  }
}
