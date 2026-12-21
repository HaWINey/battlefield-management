/**
 * Progression du client gardée sur le serveur (A3), côté page /c/[token] : sauvegarde automatique (5 s après le dernier
 * changement, et quand la page passe en arrière-plan), relecture quand la page revient au premier plan, téléversement
 * des images de la galerie absentes du serveur. La fusion (le plus récent par élément) est dans
 * lib/configurateur-3d/brouillon-client.ts. Ce n'est pas un envoi : rien ne part à l'équipe.
 */

import { useCallback, useEffect, useRef } from "react";
import { brouillonVide, DELAI_SAUVEGARDE, fusionnerBrouillons, memeBrouillon, type BrouillonClient } from "@/lib/configurateur-3d/brouillon-client";

/** Pierres tombales locales (éléments retirés sur cet appareil), par table. */
export interface Retires { favoris: Record<string, number>; notes: Record<string, number>; images: Record<string, number> }
export const retiresVides = (): Retires => ({ favoris: {}, notes: {}, images: {} });

export function lireRetires(cle: string): Retires {
  try {
    const r = JSON.parse(localStorage.getItem(cle) ?? "null") as Partial<Retires> | null;
    const t = (x: unknown) => (x && typeof x === "object" ? (x as Record<string, number>) : {});
    return { favoris: t(r?.favoris), notes: t(r?.notes), images: t(r?.images) };
  } catch { return retiresVides(); }
}
export function ecrireRetires(cle: string, r: Retires): void {
  try { localStorage.setItem(cle, JSON.stringify(r)); } catch { /* stockage plein */ }
}

/** Pierres tombales d'un brouillon fusionné, ajoutées aux retirés locaux. */
export function retiresDe(b: BrouillonClient, r: Retires): Retires {
  const t = (src: Record<string, { le: number; supprime?: boolean }>, dst: Record<string, number>) => {
    const o = { ...dst };
    for (const [k, x] of Object.entries(src)) if (x.supprime) o[k] = Math.max(o[k] ?? 0, x.le);
    return o;
  };
  return { favoris: t(b.favoris, r.favoris), notes: t(b.notes, r.notes), images: t(b.images, r.images) };
}

/** Sans `enLigne` (connu du serveur seulement) : pour comparer ce que l'appareil a avec ce que le serveur a. */
function sansEnLigne(b: BrouillonClient): BrouillonClient {
  return { ...b, images: Object.fromEntries(Object.entries(b.images).map(([k, im]) => { const { enLigne: _e, ...x } = im; return [k, x]; })) };
}

interface Options {
  token: string;
  /** Brouillon du serveur lu par la page (null = rien encore). */
  initial: BrouillonClient | null;
  /** L'appareil a fini de lire ce qu'il garde (localStorage, IndexedDB) : on peut fusionner. */
  pret: boolean;
  /** Change à chaque modification locale (déclenche la sauvegarde). */
  signature: string;
  /** Brouillon de l'appareil, à l'instant. */
  construire: () => BrouillonClient;
  /** Applique un brouillon fusionné à la page (choix, combinaisons, notes, images). */
  appliquer: (b: BrouillonClient) => void;
  /** Image locale de la galerie (téléversement). */
  imageLocale: (id: string) => { blob: Blob; source: string; le: number } | null;
}

export function useProgressionServeur({ token, initial, pret, signature, construire, appliquer, imageLocale }: Options): void {
  const serveur = useRef<BrouillonClient>(initial ?? brouillonVide());
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enCours = useRef(false);
  const relancer = useRef(false);
  const pauseJusqua = useRef(0);
  const fusionne = useRef(false);
  const fns = useRef({ construire, appliquer, imageLocale });
  fns.current = { construire, appliquer, imageLocale };
  const base = `/api/public/configurateur/${encodeURIComponent(token)}/brouillon`;

  const televerser = useCallback(async (b: BrouillonClient) => {
    for (const [id, im] of Object.entries(b.images)) {
      if (im.supprime || im.enLigne) continue;
      const loc = fns.current.imageLocale(id);
      if (!loc) continue;
      const r = await fetch(`${base}/image/${encodeURIComponent(id)}?source=${encodeURIComponent(loc.source)}&le=${loc.le}`, { method: "POST", body: loc.blob, headers: { "content-type": loc.blob.type || "image/jpeg" } }).catch(() => null);
      if (r?.ok) serveur.current = { ...serveur.current, images: { ...serveur.current.images, [id]: { ...(serveur.current.images[id] ?? { le: loc.le }), enLigne: true } } };
      else break; // limite atteinte ou réseau : on réessaiera à la prochaine sauvegarde
    }
  }, [base]);

  const pousser = useCallback(async () => {
    if (enCours.current) { relancer.current = true; return; }
    if (Date.now() < pauseJusqua.current) return;
    const local = fns.current.construire();
    const fusionLocale = fusionnerBrouillons(serveur.current, local);
    if (memeBrouillon(sansEnLigne(fusionLocale), sansEnLigne(serveur.current))) { await televerser(serveur.current); return; }
    enCours.current = true;
    try {
      const r = await fetch(base, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(local), keepalive: JSON.stringify(local).length < 60_000 });
      if (r.status === 429) { pauseJusqua.current = Date.now() + 120_000; return; }
      const j = (await r.json().catch(() => null)) as { ok?: boolean; brouillon?: BrouillonClient; equipe?: boolean } | null;
      if (!r.ok || !j?.brouillon) { pauseJusqua.current = Date.now() + 30_000; return; }
      if (j.equipe) { fns.current.appliquer(fusionnerBrouillons(j.brouillon, fns.current.construire())); return; }
      serveur.current = j.brouillon;
      fns.current.appliquer(fusionnerBrouillons(j.brouillon, fns.current.construire()));
      await televerser(j.brouillon);
    } catch {
      pauseJusqua.current = Date.now() + 30_000;
    } finally {
      enCours.current = false;
      if (relancer.current) { relancer.current = false; planifier(DELAI_SAUVEGARDE); }
    }
  }, [base, televerser]); // eslint-disable-line react-hooks/exhaustive-deps

  const planifier = useCallback((ms: number) => {
    if (minuterie.current) clearTimeout(minuterie.current);
    minuterie.current = setTimeout(() => { minuterie.current = null; void pousser(); }, ms);
  }, [pousser]);

  // à l'ouverture : ce que l'appareil a + ce que le serveur a, puis sauvegarde de la fusion
  useEffect(() => {
    if (!pret || fusionne.current) return;
    fusionne.current = true;
    fns.current.appliquer(fusionnerBrouillons(serveur.current, fns.current.construire()));
    planifier(1_500);
  }, [pret, planifier]);

  // chaque changement : sauvegarde 5 s après le dernier
  useEffect(() => {
    if (!pret || !fusionne.current) return;
    planifier(DELAI_SAUVEGARDE);
  }, [signature, pret, planifier]);

  // arrière-plan : on sauvegarde tout de suite ; retour au premier plan : on relit (autre appareil)
  useEffect(() => {
    const vis = async () => {
      if (document.visibilityState === "hidden") { if (minuterie.current) { clearTimeout(minuterie.current); minuterie.current = null; } void pousser(); return; }
      const r = await fetch(base, { cache: "no-store" }).catch(() => null);
      const j = r?.ok ? ((await r.json().catch(() => null)) as { brouillon?: BrouillonClient } | null) : null;
      if (!j?.brouillon) return;
      serveur.current = j.brouillon;
      fns.current.appliquer(fusionnerBrouillons(j.brouillon, fns.current.construire()));
      planifier(DELAI_SAUVEGARDE);
    };
    document.addEventListener("visibilitychange", vis);
    return () => document.removeEventListener("visibilitychange", vis);
  }, [base, pousser, planifier]);

  useEffect(() => () => { if (minuterie.current) clearTimeout(minuterie.current); }, []);
}
