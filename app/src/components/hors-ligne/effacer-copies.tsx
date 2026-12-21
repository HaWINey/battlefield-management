"use client";

import { useEffect } from "react";

/**
 * Lot 5 (L5-07) — page de connexion affichée = déconnexion (volontaire ou session finie) : la copie hors ligne de
 * « Ma journée » et les fichiers gardés par public/sw-m.js (caches « m-terrain- ») sont effacés. La déconnexion passe
 * par une action serveur (POST) que le service worker ne voit pas : c'est donc la page de connexion qui efface.
 * La file d'envoi (IndexedDB « terrain-hors-ligne ») n'est PAS touchée ici : jamais d'envoi perdu.
 */
export function EffacerCopiesTerrain() {
  useEffect(() => {
    if (typeof caches === "undefined") return;
    caches
      .keys()
      .then((noms) => Promise.all(noms.filter((n) => n.startsWith("m-terrain-")).map((n) => caches.delete(n))))
      .catch(() => {});
    try {
      localStorage.removeItem("m-terrain:urgence-gardee-le");
    } catch {
      /* stockage refusé */
    }
  }, []);
  return null;
}
