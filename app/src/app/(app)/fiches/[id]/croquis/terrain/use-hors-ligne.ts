"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ajouter, oublierAbandon, phraseAttente, resume, vider, type ElementFile, type FileAttente, type ResultatAjout, type ResultatEnvoi } from "@/lib/fiches/hors-ligne/file";
import { depotIndexedDb } from "@/lib/fiches/hors-ligne/idb";

/**
 * État du réseau et file d'attente des envois du relevé (hors ligne complet, plan § 11).
 * - `mettreEnFile({ cle, genre, charge })` : gardé sur l'appareil (IndexedDB) AVANT tout envoi, puis envoyé.
 * - Vidage : à l'ouverture, au retour du réseau, au retour au premier plan, toutes les 20 s, après chaque ajout.
 * - `extras` : ce qui attend ailleurs (mécanismes existants du tableau blanc : brouillon de la fiche, file des photos,
 *   journal du ruban), pour que le bandeau compte TOUT ce qui n'est pas encore parti.
 */
export interface OptionsHorsLigne<T> {
  /** Nom de la file (une par fiche : `releve:<ficheId>`). */
  nom: string;
  /** Envoi d'UN élément (voir ResultatEnvoi). */
  executer: (e: ElementFile<T>) => Promise<ResultatEnvoi>;
  extras?: Record<string, number>;
  /** Appelé quand un élément est abandonné (refus définitif ou trop d'échecs). */
  surAbandon?: (cles: string[]) => void;
}

export interface HorsLigne<T> {
  enLigne: boolean;
  /** Total en attente (file + extras). */
  enAttente: number;
  parGenre: Record<string, number>;
  abandonnes: ElementFile<T>[];
  persistant: boolean;
  envoiEnCours: boolean;
  /** « 4 mesures et 2 photos » ; vide si rien n'attend. */
  phrase: string;
  mettreEnFile: (x: { cle: string; genre: string; charge: T }) => Promise<ResultatAjout>;
  viderMaintenant: () => Promise<void>;
  oublier: (cle: string) => Promise<void>;
}

const INTERVALLE_MS = 20_000;

export function useHorsLigne<T>({ nom, executer, extras, surAbandon }: OptionsHorsLigne<T>): HorsLigne<T> {
  const depot = useMemo(() => (typeof window === "undefined" ? null : depotIndexedDb<T>(nom)), [nom]);
  const [file, setFile] = useState<FileAttente<T> | null>(null);
  const [enLigne, setEnLigne] = useState(true);
  const [envoiEnCours, setEnvoiEnCours] = useState(false);
  const rappel = useRef(executer); rappel.current = executer;
  const abandon = useRef(surAbandon); abandon.current = surAbandon;
  const vidage = useRef(false);
  const encore = useRef(false);

  const relire = useCallback(async () => {
    if (!depot) return;
    try { setFile(await depot.lire()); } catch { /* lecture impossible : l'état reste */ }
  }, [depot]);

  const viderMaintenant = useCallback(async () => {
    if (!depot) return;
    if (vidage.current) { encore.current = true; return; }
    if (typeof navigator !== "undefined" && !navigator.onLine) { void relire(); return; }
    vidage.current = true;
    setEnvoiEnCours(true);
    try {
      do {
        encore.current = false;
        const r = await vider(depot, (e) => rappel.current(e), () => Date.now());
        if (r.abandons.length) abandon.current?.(r.abandons);
        if (r.horsLigne) break;
      } while (encore.current);
    } catch { /* stockage indisponible : au prochain essai */ } finally {
      vidage.current = false;
      setEnvoiEnCours(false);
      await relire();
    }
  }, [depot, relire]);

  const mettreEnFile = useCallback(async (x: { cle: string; genre: string; charge: T }): Promise<ResultatAjout> => {
    if (!depot) return "pleine";
    let resultat: ResultatAjout = "pleine";
    try {
      setFile(await depot.maj((f) => { const r = ajouter(f, x, Date.now()); resultat = r.resultat; return r.file; }));
    } catch {
      return "pleine";
    }
    void viderMaintenant();
    return resultat;
  }, [depot, viderMaintenant]);

  const oublier = useCallback(async (cle: string) => {
    if (!depot) return;
    setFile(await depot.maj((f) => oublierAbandon(f, cle)));
  }, [depot]);

  useEffect(() => {
    setEnLigne(navigator.onLine);
    const oui = () => { setEnLigne(true); void viderMaintenant(); };
    const non = () => setEnLigne(false);
    const visible = () => { if (document.visibilityState === "visible") void viderMaintenant(); };
    window.addEventListener("online", oui);
    window.addEventListener("offline", non);
    document.addEventListener("visibilitychange", visible);
    const t = setInterval(() => { if (navigator.onLine) void viderMaintenant(); }, INTERVALLE_MS);
    void relire().then(() => viderMaintenant());
    return () => {
      window.removeEventListener("online", oui);
      window.removeEventListener("offline", non);
      document.removeEventListener("visibilitychange", visible);
      clearInterval(t);
    };
  }, [relire, viderMaintenant]);

  const r = file ? resume(file) : { total: 0, parGenre: {}, abandonnes: 0, prochainEssai: null };
  const parGenre: Record<string, number> = { ...r.parGenre };
  for (const [g, n] of Object.entries(extras ?? {})) if (n > 0) parGenre[g] = (parGenre[g] ?? 0) + n;
  const enAttente = Object.values(parGenre).reduce((a, b) => a + b, 0);
  return {
    enLigne,
    enAttente,
    parGenre,
    abandonnes: file?.abandonnes ?? [],
    persistant: depot?.persistant() ?? false,
    envoiEnCours,
    phrase: phraseAttente(parGenre),
    mettreEnFile,
    viderMaintenant,
    oublier,
  };
}
