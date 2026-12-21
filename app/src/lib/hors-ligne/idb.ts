/**
 * Petit adaptateur IndexedDB pour la file hors ligne (file.ts). NAVIGATEUR seulement (aucun import serveur).
 *
 * Base « releve-hors-ligne » par défaut (relevé REEKON, inchangé), ou celle passée en 2e argument (terrain :
 * « terrain-hors-ligne », lot 5). Même structure dans chaque base, version 1 : rien à migrer dans les téléphones.
 * Magasin « files » : UNE entrée par file (clé = nom de la file, ex. « releve:<ficheId> »),
 * qui contient toute la FileAttente (les photos y sont des Blob : IndexedDB les garde tels quels).
 * Chaque `maj` lit, transforme et écrit DANS UNE SEULE transaction : deux onglets ouverts ne s'écrasent pas.
 * Base séparée de « croquis-mesures » (file-photos.ts) : aucun changement de version à coordonner avec elle.
 * IndexedDB refusé (navigation privée de certains navigateurs) : file en mémoire, `persistant` = faux.
 */
import { fileVide, type Depot, type FileAttente } from "./file";

/** Base du relevé (historique) : valeur par défaut, à ne jamais changer (files en attente dans les téléphones). */
export const BASE_RELEVE = "releve-hors-ligne";
const MAGASIN = "files";

const ouvertures = new Map<string, Promise<IDBDatabase>>();
function ouvrir(base: string): Promise<IDBDatabase> {
  let ouverture = ouvertures.get(base);
  if (ouverture) return ouverture;
  ouverture = new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(base, 1);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains(MAGASIN)) r.result.createObjectStore(MAGASIN);
    };
    r.onsuccess = () => {
      const db = r.result;
      // Une autre version de l'app veut changer la base : on lâche la nôtre, la prochaine opération la rouvrira.
      db.onversionchange = () => { db.close(); ouvertures.delete(base); };
      resolve(db);
    };
    r.onerror = () => { ouvertures.delete(base); reject(r.error); };
    r.onblocked = () => { ouvertures.delete(base); reject(new Error("IndexedDB bloquée")); };
  });
  ouvertures.set(base, ouverture);
  return ouverture;
}

/** La base existe-t-elle déjà ? (null = le navigateur ne sait pas le dire : `indexedDB.databases` absent). */
export async function baseExiste(base: string): Promise<boolean | null> {
  try {
    if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") return null;
    return (await indexedDB.databases()).some((d) => d.name === base);
  } catch {
    return null;
  }
}

/** Efface une base ENTIÈRE (déconnexion, Loi 25). L'appelant vérifie AVANT qu'aucun envoi n'y attend. */
export async function supprimerBase(base: string): Promise<void> {
  const ouverte = ouvertures.get(base);
  ouvertures.delete(base);
  if (ouverte) await ouverte.then((db) => db.close()).catch(() => undefined);
  if (typeof indexedDB === "undefined") return;
  await new Promise<void>((resolve) => {
    try {
      const r = indexedDB.deleteDatabase(base);
      r.onsuccess = r.onerror = r.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

export interface DepotNavigateur<T> extends Depot<T> {
  /** Faux = IndexedDB indisponible : la file vit en mémoire et se perd à la fermeture de la page. */
  persistant(): boolean;
  lire(): Promise<FileAttente<T>>;
}

export function depotIndexedDb<T>(nom: string, base: string = BASE_RELEVE): DepotNavigateur<T> {
  let memoire: FileAttente<T> | null = null; // repli
  let chaine: Promise<unknown> = Promise.resolve();

  const majIdb = async (fn: (f: FileAttente<T>) => FileAttente<T>): Promise<FileAttente<T>> => {
    const db = await ouvrir(base);
    return new Promise<FileAttente<T>>((resolve, reject) => {
      const tx = db.transaction(MAGASIN, "readwrite");
      const s = tx.objectStore(MAGASIN);
      let resultat: FileAttente<T> = fileVide<T>();
      const g = s.get(nom);
      g.onsuccess = () => {
        const avant = (g.result as FileAttente<T> | undefined) ?? fileVide<T>();
        resultat = fn(avant);
        if (resultat !== avant) s.put(resultat, nom);
      };
      tx.oncomplete = () => resolve(resultat);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("transaction annulée"));
    });
  };

  const maj = (fn: (f: FileAttente<T>) => FileAttente<T>): Promise<FileAttente<T>> => {
    const p = chaine.then(async () => {
      if (memoire === null && typeof indexedDB !== "undefined") {
        try {
          return await majIdb(fn);
        } catch {
          memoire = fileVide<T>(); // IndexedDB refusée : repli en mémoire pour la suite de la visite
        }
      }
      memoire = fn(memoire ?? fileVide<T>());
      return memoire;
    });
    chaine = p.catch(() => undefined);
    return p;
  };

  return {
    maj,
    lire: () => maj((f) => f),
    persistant: () => memoire === null && typeof indexedDB !== "undefined",
  };
}
