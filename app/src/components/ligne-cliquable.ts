"use client";

import type { MouseEvent } from "react";
import { useRouter } from "next/navigation";

/** Pulsation pendant l'ouverture de la fiche (globals.css .ligne-ouvre) ; retirée au bout de 8 s au cas où. */
export function marquerOuverture(el: HTMLElement) {
  el.classList.add("ligne-ouvre");
  window.setTimeout(() => el.classList.remove("ligne-ouvre"), 8000);
}

/** Éléments qui gardent leur propre clic dans une ligne cliquable. */
const INTERACTIFS = "a,button,input,select,textarea,label,[role=button],[role=checkbox],[role=menuitem],[data-pas-de-clic]";

/**
 * Toute la ligne (ou la carte) ouvre la fiche, pas seulement le nom (L'admin, 2026-11-17 : « faut absolument cliquer
 * sur le nom, on peut-tu cliquer partout sur le rectangle »). Les boutons, liens et cases gardent leur action ;
 * Ctrl/Cmd-clic ou clic du milieu = nouvel onglet ; une sélection de texte n'ouvre rien.
 */
export function useLigneCliquable() {
  const router = useRouter();
  return (href: string) => ({
    onClick: (e: MouseEvent<HTMLElement>) => {
      if ((e.target as HTMLElement).closest(INTERACTIFS)) return;
      if (window.getSelection()?.toString()) return;
      if (e.ctrlKey || e.metaKey) window.open(href, "_blank", "noopener");
      else {
        marquerOuverture(e.currentTarget);
        router.push(href);
      }
    },
    onAuxClick: (e: MouseEvent<HTMLElement>) => {
      if (e.button !== 1 || (e.target as HTMLElement).closest(INTERACTIFS)) return;
      window.open(href, "_blank", "noopener");
    },
    className: "ligne-cliquable cursor-pointer",
  });
}
