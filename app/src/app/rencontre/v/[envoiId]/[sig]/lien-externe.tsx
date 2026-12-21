"use client";

import { useRef } from "react";

/**
 * Vidéo hébergée ailleurs (YouTube…) : on ne peut pas suivre la lecture, seulement compter l'ouverture (clic sur le
 * bouton = une vue). Toujours « au mieux » : un envoi raté n'empêche jamais d'ouvrir la vidéo.
 */
export function LienExterne({ url, titre, compteur }: { url: string; titre: string; compteur: string }) {
  const compte = useRef(false);
  const ouvrir = () => {
    if (compte.current) return;
    compte.current = true;
    fetch(compteur, { method: "POST", headers: { "content-type": "application/json" }, body: "{}", keepalive: true }).catch(() => null);
  };
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={ouvrir}
      className="inline-flex items-center justify-center rounded-md bg-primary px-6 py-3 text-base font-medium text-primary-foreground shadow"
    >
      ▶ Regarder « {titre} »
    </a>
  );
}
