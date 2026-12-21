"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ElementSaisie } from "@/lib/fiches/types";
import { enregistrerElementsVariante } from "../variantes-actions";

/**
 * Sauvegarde automatique des éléments PROPRES aux variantes — mêmes règles que la Pièce
 * (fiche-editeur.tsx) : 1 s après la dernière modification, un envoi à la fois par variante,
 * nouvel essai 3 s / 10 s / 30 s si le réseau coupe, envoi immédiat si l'onglet est caché,
 * avertissement avant de quitter. Vit dans le conteneur des onglets (toujours monté) : changer
 * d'onglet ne perd jamais une modification en attente.
 */
export type EtatSauvegardeVariante =
  | { statut: "enregistre"; le: Date | null }
  | { statut: "en_attente" }
  | { statut: "enregistrement" }
  | { statut: "echec"; message: string }
  | { statut: "bloque"; message: string };

const DELAI_SAUVEGARDE_MS = 1000;
const DELAIS_NOUVEL_ESSAI_MS = [3000, 10_000, 30_000];

type ParVariante<T> = Record<string, T>;

export function useSauvegardeVariantes(initial: ParVariante<ElementSaisie[]>) {
  const [elements, setElements] = useState<ParVariante<ElementSaisie[]>>(initial);
  const [etats, setEtats] = useState<ParVariante<EtatSauvegardeVariante>>({});
  const elementsRef = useRef(elements);
  elementsRef.current = elements;
  const version = useRef<ParVariante<number>>({});
  const versionEnregistree = useRef<ParVariante<number>>({});
  const enCours = useRef<ParVariante<boolean>>({});
  const essais = useRef<ParVariante<number>>({});
  const minuteries = useRef<ParVariante<ReturnType<typeof setTimeout>>>({});

  const etat = (id: string, e: EtatSauvegardeVariante) => setEtats((x) => ({ ...x, [id]: e }));
  const nonEnregistre = (id: string) => !!enCours.current[id] || (version.current[id] ?? 0) !== (versionEnregistree.current[id] ?? 0);

  const sauver = useCallback(async (id: string): Promise<void> => {
    clearTimeout(minuteries.current[id]);
    if (enCours.current[id]) return; // relancée à la fin de l'envoi en cours
    const v = version.current[id] ?? 0;
    if (v === (versionEnregistree.current[id] ?? 0)) return;
    enCours.current[id] = true;
    etat(id, { statut: "enregistrement" });
    try {
      const res = await enregistrerElementsVariante(id, elementsRef.current[id] ?? []);
      enCours.current[id] = false;
      if (!res.ok) { etat(id, { statut: "bloque", message: res.error ?? "Enregistrement refusé." }); return; }
      versionEnregistree.current[id] = v;
      essais.current[id] = 0;
      const ids = res.idsAttribues ?? {};
      if (Object.keys(ids).length) {
        // Rare : le serveur a dû attribuer d'autres ids → on les reprend (lien relatif compris).
        const r = (x: string | null | undefined) => (x && ids[x] ? ids[x] : x ?? null);
        setElements((s) => ({ ...s, [id]: (s[id] ?? []).map((e) => ({ ...e, ref: r(e.ref)!, referenceRef: r(e.referenceRef) })) }));
      }
      if ((version.current[id] ?? 0) !== v) minuteries.current[id] = setTimeout(() => void sauver(id), 0);
      else etat(id, { statut: "enregistre", le: res.enregistreLe ? new Date(res.enregistreLe) : new Date() });
    } catch {
      enCours.current[id] = false;
      const n = essais.current[id] ?? 0;
      const attente = DELAIS_NOUVEL_ESSAI_MS[Math.min(n, DELAIS_NOUVEL_ESSAI_MS.length - 1)];
      essais.current[id] = n + 1;
      etat(id, { statut: "echec", message: `Non enregistré — pas de connexion. Nouvel essai dans ${attente / 1000} s.` });
      minuteries.current[id] = setTimeout(() => void sauver(id), attente);
    }
  }, []);

  /** Modifie les éléments d'une variante et programme leur enregistrement. */
  const modifier = useCallback((id: string, maj: (els: ElementSaisie[]) => ElementSaisie[]) => {
    setElements((s) => ({ ...s, [id]: maj(s[id] ?? []) }));
    version.current[id] = (version.current[id] ?? 0) + 1;
    if (!enCours.current[id]) etat(id, { statut: "en_attente" });
    clearTimeout(minuteries.current[id]);
    minuteries.current[id] = setTimeout(() => void sauver(id), DELAI_SAUVEGARDE_MS);
  }, [sauver]);

  /** Nouvelle variante (vide) ou variante supprimée. */
  const declarer = useCallback((id: string, els: ElementSaisie[] | null) => {
    setElements((s) => {
      if (els === null) { const { [id]: _, ...reste } = s; return reste; }
      return id in s ? s : { ...s, [id]: els };
    });
    if (els === null) { clearTimeout(minuteries.current[id]); version.current[id] = versionEnregistree.current[id] = 0; }
  }, []);

  const reessayer = useCallback((id: string) => { essais.current[id] = 0; void sauver(id); }, [sauver]);

  useEffect(() => {
    const tous = () => Object.keys(elementsRef.current).filter(nonEnregistre);
    const surVisibilite = () => { if (document.visibilityState === "hidden") tous().forEach((id) => void sauver(id)); };
    const avantDechargement = (e: BeforeUnloadEvent) => {
      const enAttente = tous();
      if (!enAttente.length) return;
      enAttente.forEach((id) => void sauver(id));
      e.preventDefault();
      e.returnValue = "";
    };
    document.addEventListener("visibilitychange", surVisibilite);
    window.addEventListener("beforeunload", avantDechargement);
    return () => {
      document.removeEventListener("visibilitychange", surVisibilite);
      window.removeEventListener("beforeunload", avantDechargement);
    };
  }, [sauver]);

  return { elements, etats, modifier, declarer, reessayer };
}
