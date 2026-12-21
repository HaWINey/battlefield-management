/**
 * File d'attente des photos du croquis, GARDÉE SUR L'APPAREIL (IndexedDB) : une photo prise dans un
 * sous-sol sans réseau n'est jamais perdue ; elle part dès que le réseau revient (même après avoir
 * fermé la page). Navigateur seulement.
 */

export interface PhotoEnAttente {
  cle: string;
  ficheId: string;
  /** Mur visé ; "" = photo d'ensemble de la pièce. */
  murRef: string;
  blob: Blob;
  nom: string;
  ajouteeLe: number;
}

const BASE = "croquis-mesures";
const MAGASIN = "photos";

function ouvrir(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(BASE, 1);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains(MAGASIN)) r.result.createObjectStore(MAGASIN, { keyPath: "cle" });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function transaction<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await ouvrir();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MAGASIN, mode);
    const req = fn(tx.objectStore(MAGASIN));
    tx.oncomplete = () => { db.close(); resolve(req ? (req.result as T) : undefined); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export const mettreEnAttente = (p: PhotoEnAttente) => transaction("readwrite", (s) => { s.put(p); });
export const retirerDeLaFile = (cle: string) => transaction("readwrite", (s) => { s.delete(cle); });

export async function photosEnAttente(ficheId: string): Promise<PhotoEnAttente[]> {
  const toutes = (await transaction<PhotoEnAttente[]>("readonly", (s) => s.getAll())) ?? [];
  return toutes.filter((p) => p.ficheId === ficheId).sort((a, b) => a.ajouteeLe - b.ajouteeLe);
}

/** Le serveur a renommé un mur (rare : collision d'identifiant), ou le mur a disparu (→ "" : photo de la pièce) : les photos en attente suivent. */
export async function renommerMur(ficheId: string, ids: Record<string, string>): Promise<void> {
  for (const p of await photosEnAttente(ficheId)) {
    if (p.murRef in ids) await mettreEnAttente({ ...p, murRef: ids[p.murRef] });
  }
}

/**
 * Photo réduite sur l'appareil (au plus 2560 px, JPEG) : envoi plus rapide sur un réseau faible et
 * file d'attente plus légère. Format que le navigateur ne sait pas lire (HEIC sur Android…) :
 * envoyée telle quelle, le serveur la convertit.
 */
export async function reduirePhoto(f: File, cote = 2560): Promise<Blob> {
  try {
    const img = await createImageBitmap(f);
    const k = Math.min(1, cote / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    img.close();
    const b = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
    return b ?? f;
  } catch {
    return f;
  }
}
