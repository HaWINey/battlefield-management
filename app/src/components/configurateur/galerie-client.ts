/**
 * Galerie « Mes images » du client (A2) : images gardées SUR SON APPAREIL (IndexedDB, sinon en mémoire le temps de la
 * visite), 6 au plus, en JPEG réduit. Elles ne partent qu'avec « Envoyer mes choix ».
 */

export interface ImageGalerie {
  id: string;
  blob: Blob;
  /** « vue » = instantané de la 3D, « realiste » = image réaliste calculée sur l'appareil. */
  source: "vue" | "realiste";
  le: number;
  /** Déjà partie avec un envoi (pas renvoyée). */
  envoyee?: boolean;
}

const BASE = "configurateur-client";
const MAGASIN = "galerie";

function ouvrir(): Promise<IDBDatabase | null> {
  return new Promise((ok) => {
    try {
      if (typeof indexedDB === "undefined") return ok(null);
      const r = indexedDB.open(BASE, 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(MAGASIN)) r.result.createObjectStore(MAGASIN); };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok(null);
      r.onblocked = () => ok(null);
    } catch { ok(null); }
  });
}

/** Lit la galerie d'un lien (liste vide si l'appareil ne garde rien). */
export async function lireGalerie(cle: string): Promise<ImageGalerie[]> {
  const db = await ouvrir();
  if (!db) return [];
  return new Promise((ok) => {
    try {
      const r = db.transaction(MAGASIN, "readonly").objectStore(MAGASIN).get(cle);
      r.onsuccess = () => ok(Array.isArray(r.result) ? (r.result as ImageGalerie[]).filter((x) => x && x.blob instanceof Blob) : []);
      r.onerror = () => ok([]);
    } catch { ok([]); }
  });
}

/** Écrit la galerie d'un lien (au mieux : un appareil plein garde la galerie en mémoire seulement). */
export async function ecrireGalerie(cle: string, images: ImageGalerie[]): Promise<void> {
  const db = await ouvrir();
  if (!db) return;
  await new Promise<void>((ok) => {
    try {
      const t = db.transaction(MAGASIN, "readwrite");
      t.objectStore(MAGASIN).put(images, cle);
      t.oncomplete = () => ok();
      t.onerror = () => ok();
      t.onabort = () => ok();
    } catch { ok(); }
  });
}

/** Réduction en JPEG : déplacée dans lib/images/reduire-client.ts (lot 5, L5-03), même comportement. */
export { reduireEnJpeg } from "@/lib/images/reduire-client";
