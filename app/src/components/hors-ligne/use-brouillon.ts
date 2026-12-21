"use client";
/**
 * Lot 5 (L5-05) — brouillon LOCAL d'un formulaire du terrain (rapport, imprévu, déficience) : fermer l'onglet ou
 * perdre le signal au milieu d'un rapport dicté ne perd plus le texte (ni les photos choisies).
 *
 * - Gardé dans le téléphone, base « terrain-hors-ligne » (celle de la file : effacée avec elle à la déconnexion,
 *   Loi 25), magasin « files » (version 1, sans migration de la base), clé « brouillon:<formulaire>:<…> ».
 * - Écriture différée de 400 ms après la dernière frappe (comme le formulaire d'accident) ; formulaire vide = effacé.
 * - Relu au montage : `restaurer` reçoit le brouillon trouvé ; rien n'est écrit avant cette lecture (le brouillon
 *   n'est jamais écrasé par le formulaire vide du chargement).
 * - `effacer()` après la mise en file réussie ; brouillons de plus de 7 jours effacés au montage.
 * - IndexedDB refusée (navigation privée) : aucun brouillon, le formulaire marche comme avant.
 * Photos : jamais d'objet File dans IndexedDB (voir `PhotoLocale`, components/terrain/envois-terrain.ts).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { BASE_TERRAIN } from "@/lib/hors-ligne/terrain";

/** Magasin de la base du terrain (lib/hors-ligne/idb.ts, version 1) : les brouillons y ont leur propre préfixe. */
const MAGASIN = "files";
export const PREFIXE_BROUILLON = "brouillon:";
export const DELAI_ECRITURE_MS = 400;
export const DUREE_BROUILLON_MS = 7 * 24 * 3_600_000;

export interface Brouillon<T> {
  valeur: T;
  /** Dernière écriture (ms). */
  majLe: number;
}

/** « brouillon:rapport:<projectId>:<jour> » (parties vides ignorées). */
export function cleBrouillon(formulaire: string, ...parties: (string | null | undefined)[]): string {
  return `${PREFIXE_BROUILLON}${[formulaire, ...parties].filter((p): p is string => !!p).join(":")}`;
}

/** Un brouillon trop vieux (ou illisible) est effacé au lieu d'être repris. */
export function brouillonPerime(b: unknown, maintenant: number): boolean {
  const majLe = (b as Brouillon<unknown> | null)?.majLe;
  return typeof majLe !== "number" || !Number.isFinite(majLe) || maintenant - majLe > DUREE_BROUILLON_MS;
}

// ── IndexedDB : une connexion par opération, fermée aussitôt (ne bloque jamais l'effacement de la base) ──────────

function ouvrir(): Promise<IDBDatabase | null> {
  return new Promise((ok) => {
    try {
      if (typeof indexedDB === "undefined") return ok(null);
      const r = indexedDB.open(BASE_TERRAIN, 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(MAGASIN)) r.result.createObjectStore(MAGASIN); };
      r.onsuccess = () => { const db = r.result; db.onversionchange = () => db.close(); ok(db); };
      r.onerror = () => ok(null);
      r.onblocked = () => ok(null);
    } catch { ok(null); }
  });
}

async function operation<R>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void, lire?: (r: unknown) => R): Promise<R | null> {
  const db = await ouvrir();
  if (!db) return null;
  return new Promise<R | null>((ok) => {
    try {
      const tx = db.transaction(MAGASIN, mode);
      const req = fn(tx.objectStore(MAGASIN));
      let resultat: R | null = null;
      if (req && lire) req.onsuccess = () => { resultat = lire(req.result); };
      tx.oncomplete = () => { db.close(); ok(resultat); };
      tx.onerror = tx.onabort = () => { db.close(); ok(null); };
    } catch { db.close(); ok(null); }
  });
}

export const lireBrouillon = <T>(cle: string) => operation<Brouillon<T> | null>("readonly", (s) => s.get(cle), (r) => (r as Brouillon<T> | undefined) ?? null);
export const ecrireBrouillon = <T>(cle: string, valeur: T, maintenant = Date.now()) => operation("readwrite", (s) => { s.put({ valeur, majLe: maintenant } satisfies Brouillon<T>, cle); });
export const effacerBrouillon = (cle: string) => operation("readwrite", (s) => { s.delete(cle); });

/** Efface les brouillons de plus de 7 jours (au mieux). La base n'est pas créée si elle n'existe pas encore. */
export async function purgerBrouillons(maintenant = Date.now()): Promise<void> {
  try {
    if (typeof indexedDB === "undefined") return;
    if (typeof indexedDB.databases === "function" && !(await indexedDB.databases()).some((d) => d.name === BASE_TERRAIN)) return;
  } catch { return; }
  await operation("readwrite", (s) => {
    const r = s.openCursor(IDBKeyRange.bound(PREFIXE_BROUILLON, `${PREFIXE_BROUILLON}\uffff`));
    r.onsuccess = () => {
      const c = r.result;
      if (!c) return;
      if (brouillonPerime(c.value, maintenant)) c.delete();
      c.continue();
    };
  });
}

let purgeFaite = false;

export interface EtatBrouillon {
  /** Un brouillon a été repris à l'ouverture (afficher « Brouillon repris, pas encore envoyé »). */
  repris: boolean;
  /** À appeler après la mise en file réussie (ou pour abandonner le brouillon). */
  effacer: () => Promise<void>;
}

/**
 * Brouillon du formulaire `cle` (null = désactivé). `valeur` : l'état du formulaire à garder ; `vide(valeur)` vrai =
 * rien à garder (le brouillon est effacé). `restaurer` est appelé une fois, au montage, si un brouillon existe.
 */
export function useBrouillon<T>(cle: string | null, valeur: T, restaurer: (v: T) => void, vide: (v: T) => boolean): EtatBrouillon {
  const [lu, setLu] = useState(false);
  const [repris, setRepris] = useState(false);
  const restaurerRef = useRef(restaurer);
  restaurerRef.current = restaurer;
  const videRef = useRef(vide);
  videRef.current = vide;

  useEffect(() => {
    let actif = true;
    setLu(false);
    setRepris(false);
    if (!purgeFaite) { purgeFaite = true; void purgerBrouillons(); }
    if (!cle) { setLu(true); return; }
    void lireBrouillon<T>(cle).then((b) => {
      if (!actif) return;
      if (b && !brouillonPerime(b, Date.now())) {
        restaurerRef.current(b.valeur);
        setRepris(true);
      }
      setLu(true);
    });
    return () => { actif = false; };
  }, [cle]);

  useEffect(() => {
    if (!cle || !lu) return;
    // Le formulaire remis à zéro (ou revenu à ce qui est déjà envoyé) est « vide » : sa dernière valeur efface le
    // brouillon, même si une écriture plus ancienne passe après `effacer()`.
    const t = setTimeout(() => {
      void (videRef.current(valeur) ? effacerBrouillon(cle) : ecrireBrouillon(cle, valeur));
    }, DELAI_ECRITURE_MS);
    return () => clearTimeout(t);
  }, [cle, lu, valeur]);

  const effacer = useCallback(async () => {
    setRepris(false);
    if (cle) await effacerBrouillon(cle);
  }, [cle]);

  return { repris, effacer };
}
