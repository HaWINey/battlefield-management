/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §8, T2.10, T4.1) — stockage local de l'appli vendeur, sans dépendance :
 * un petit magasin clé → valeur sur IndexedDB (base « pap-terrain », une table « kv »).
 * - « journee » : la journée téléchargée (GET /api/pap/ma-journee) ; « file » : la file d'envoi des cognages ;
 *   « prefs » : préférences (plein soleil, ciblage, couleur par) ; « compteurs » : compteurs du quart.
 * - `effacerDonneesLocales()` : à la déconnexion (Loi 25, plan §8) : base, caches du service worker (tuiles, page).
 * Sans IndexedDB (navigation privée, test) : repli en mémoire, rien n'est gardé.
 */
import type { ElementFile, MagasinFile } from "./file-envoi";

const BASE = "pap-terrain";
const TABLE = "kv";
/** Préfixe des caches du service worker du terrain (public/sw-terrain.js). */
export const PREFIXE_CACHES = "pap-terrain-";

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

export async function lireLocal<T>(cle: string): Promise<T | null> {
  const db = await ouvrir();
  if (!db) return (memoire.get(cle) as T) ?? null;
  return ((await requete<T>("readonly", (t) => t.get(cle))) ?? null) as T | null;
}

export async function ecrireLocal<T>(cle: string, valeur: T): Promise<void> {
  const db = await ouvrir();
  if (!db) { memoire.set(cle, valeur); return; }
  await requete("readwrite", (t) => t.put(valeur, cle));
}

/** Magasin de la file d'envoi (clé « file »). */
export const magasinIndexedDb: MagasinFile = {
  lire: async () => (await lireLocal<ElementFile[]>("file")) ?? [],
  ecrire: (e) => ecrireLocal("file", e),
};

/** Demande au navigateur de ne pas vider nos données (iOS : seulement si l'appli est installée). */
export async function demanderPersistance(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted?.()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/** Efface TOUT ce que le téléphone garde du terrain (déconnexion, changement de vendeur). */
export async function effacerDonneesLocales(): Promise<void> {
  memoire.clear();
  const db = await ouvrir();
  db?.close();
  ouverture = null;
  await new Promise<void>((resolve) => {
    try {
      const r = indexedDB.deleteDatabase(BASE);
      r.onsuccess = r.onerror = r.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
  try {
    const noms = await caches.keys();
    await Promise.all(noms.filter((n) => n.startsWith(PREFIXE_CACHES)).map((n) => caches.delete(n)));
  } catch {
    /* pas de Cache API */
  }
}
