"use client";

import { useEffect, useRef, useState } from "react";
import { OutilReekon, type EtatConnexion, type InfosOutil, type MesureRecue } from "@/lib/reekon/connexion";

/**
 * UN outil par onglet : la connexion Bluetooth survit à la navigation entre l'écran d'essai (/fiches/ruban) et le
 * croquis (navigation côté client de Next). Un rechargement de page la coupe (limite du Bluetooth web).
 */
let partage: OutilReekon | null = null;
export function outilReekonPartage(): OutilReekon | null {
  if (typeof window === "undefined") return null;
  partage ??= new OutilReekon();
  return partage;
}

export interface OptionsOutilReekon {
  /** Vrai = lire la lame en direct tant que le composant est monté (interrogée 5 fois par seconde). */
  suivreLame?: boolean;
  /** Chaque mesure reçue (mémoire ET direct). */
  surMesure?: (r: MesureRecue) => void;
}

const ETAT_INITIAL: EtatConnexion = { etat: "debranche", message: null };

/** État de l'outil REEKON partagé, mis à jour en direct. */
export function useOutilReekon({ suivreLame = false, surMesure }: OptionsOutilReekon = {}) {
  const [outil, setOutil] = useState<OutilReekon | null>(null);
  const [etat, setEtat] = useState<EtatConnexion>(ETAT_INITIAL);
  const [infos, setInfos] = useState<InfosOutil | null>(null);
  const [pile, setPile] = useState<number | null>(null);
  const [lame, setLame] = useState<number | null>(null);
  const rappel = useRef(surMesure);
  rappel.current = surMesure;

  useEffect(() => {
    const o = outilReekonPartage();
    if (!o) return;
    setOutil(o);
    setEtat(o.etat);
    setInfos(o.infos);
    setPile(o.pile);
    setLame(o.lame);
    const arrets = [
      o.on("etat", setEtat),
      o.on("infos", setInfos),
      o.on("pile", setPile),
      o.on("lame", setLame),
      o.on("mesure", (r) => rappel.current?.(r)),
    ];
    return () => arrets.forEach((f) => f());
  }, []);

  useEffect(() => {
    if (!suivreLame) return;
    const o = outilReekonPartage();
    if (!o) return;
    o.suivreLame(true);
    return () => o.suivreLame(false);
  }, [suivreLame]);

  return {
    outil,
    etat,
    infos,
    pile,
    lame,
    /** Faux = ce navigateur n'a pas le Bluetooth web. */
    disponible: etat.etat !== "absent",
    branche: etat.etat === "synchro" || etat.etat === "pret",
  };
}

/** Lance une commande de l'outil ; renvoie le message d'erreur (français) ou null. */
export async function commande(f: () => Promise<void> | void): Promise<string | null> {
  try {
    await f();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "Commande refusée.";
  }
}
