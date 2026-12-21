"use client";

import { useEffect, useRef } from "react";

/**
 * Dans la fenêtre Réglages (dialogue Radix), Échap ferme la fenêtre : Radix l'écoute sur `document` en capture.
 * Dans le terminal, Échap doit partir vers Claude (interrompre, fermer un menu). On marque donc l'événement
 * (`preventDefault`) plus tôt, sur `window` en capture : Radix ignore un Échap déjà marqué, et l'événement continue
 * normalement jusqu'au terminal (xterm) et à la zone de saisie, qui ne regardent pas `defaultPrevented`.
 */
export function GardeEchap({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const garde = (e: KeyboardEvent) => {
      if (e.key === "Escape" && e.target instanceof Node && ref.current?.contains(e.target)) e.preventDefault();
    };
    window.addEventListener("keydown", garde, { capture: true });
    return () => window.removeEventListener("keydown", garde, { capture: true });
  }, []);
  return <div ref={ref} className={className}>{children}</div>;
}
