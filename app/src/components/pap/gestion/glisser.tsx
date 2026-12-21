"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §9 iPad, T3.1, chantier F) — glisser-déposer au doigt, à l'Apple Pencil et à la
 * souris (événements pointeur, sans dépendance) : on glisse la carte d'un territoire sur l'avatar d'un vendeur.
 * Le glisser du HTML5 est capricieux sur iPad (appui long, pas de stylet) ; ici, on part d'une poignée (touch-action:
 * none), un fantôme suit le doigt, et la cible est l'élément sous le doigt qui porte `data-cible-depot`.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface EtatGlisser {
  valeur: string;
  libelle: string;
  couleur: string;
  x: number;
  y: number;
  cible: string | null;
}

interface ContexteGlisser {
  etat: EtatGlisser | null;
  commencer: (e: React.PointerEvent, valeur: string, libelle: string, couleur: string) => void;
}

const Ctx = createContext<ContexteGlisser>({ etat: null, commencer: () => undefined });

const SEUIL_PX = 6;

function cibleSous(x: number, y: number): string | null {
  const el = document.elementFromPoint(x, y);
  return (el?.closest("[data-cible-depot]") as HTMLElement | null)?.dataset.cibleDepot ?? null;
}

/** Fournit le glisser à ses enfants ; `onDepot(valeur, cible)` est appelé quand on lâche sur une cible. */
export function ZoneGlisser({ onDepot, children }: { onDepot: (valeur: string, cible: string) => void; children: React.ReactNode }) {
  const [etat, setEtat] = useState<EtatGlisser | null>(null);
  const depart = useRef<{ x: number; y: number; valeur: string; libelle: string; couleur: string; id: number } | null>(null);
  const actif = useRef(false);
  const rappel = useRef(onDepot);
  rappel.current = onDepot;

  const commencer = useCallback((e: React.PointerEvent, valeur: string, libelle: string, couleur: string) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    // Pas de sélection de texte ni de défilement pendant le glisser (la poignée a aussi touch-action: none).
    e.preventDefault();
    depart.current = { x: e.clientX, y: e.clientY, valeur, libelle, couleur, id: e.pointerId };
    actif.current = false;
  }, []);

  useEffect(() => {
    function bouger(e: PointerEvent) {
      const d = depart.current;
      if (!d || e.pointerId !== d.id) return;
      if (!actif.current && Math.hypot(e.clientX - d.x, e.clientY - d.y) < SEUIL_PX) return;
      actif.current = true;
      e.preventDefault();
      setEtat({ valeur: d.valeur, libelle: d.libelle, couleur: d.couleur, x: e.clientX, y: e.clientY, cible: cibleSous(e.clientX, e.clientY) });
    }
    function lacher(e: PointerEvent) {
      const d = depart.current;
      if (!d || e.pointerId !== d.id) return;
      depart.current = null;
      if (actif.current) {
        const c = cibleSous(e.clientX, e.clientY);
        if (c) rappel.current(d.valeur, c);
      }
      actif.current = false;
      setEtat(null);
    }
    function annuler() {
      depart.current = null;
      actif.current = false;
      setEtat(null);
    }
    window.addEventListener("pointermove", bouger, { passive: false });
    window.addEventListener("pointerup", lacher);
    window.addEventListener("pointercancel", annuler);
    return () => {
      window.removeEventListener("pointermove", bouger);
      window.removeEventListener("pointerup", lacher);
      window.removeEventListener("pointercancel", annuler);
    };
  }, []);

  return (
    <Ctx.Provider value={{ etat, commencer }}>
      {children}
      {etat &&
        createPortal(
          <div
            aria-hidden
            className="pointer-events-none fixed z-[100] -translate-x-1/2 -translate-y-[120%] rounded-lg border bg-popover px-3 py-2 text-sm font-medium shadow-xl"
            style={{ left: etat.x, top: etat.y, borderLeft: `6px solid ${etat.couleur}` }}
          >
            {etat.libelle}
          </div>,
          document.body,
        )}
    </Ctx.Provider>
  );
}

export function useGlisser() {
  return useContext(Ctx);
}
