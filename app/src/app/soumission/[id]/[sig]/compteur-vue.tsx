"use client";

import { useEffect } from "react";

/** Compte l'ouverture du lien (au mieux : un envoi raté ne gêne jamais la page). Rien d'affiché. */
export function CompteurVue({ url }: { url: string }) {
  useEffect(() => {
    fetch(url, { method: "POST", keepalive: true }).catch(() => null);
  }, [url]);
  return null;
}
