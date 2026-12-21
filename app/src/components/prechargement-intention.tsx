"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { cibleDeNavigation, cibleDePrechargement, DELAI_BARRE_MS, DELAI_SURVOL_MS, FRAICHEUR_MS } from "@/lib/prechargement";

/**
 * Préchargement « à l'intention » (vitesse, 2026-11-20). Le préchargement par défaut de Next (liens visibles) ne
 * contient pas les données de la page : au clic, elle part au serveur. Ici, dès que le pointeur reste
 * 80 ms sur un lien interne (ou au toucher, à l'appui du bouton, au focus clavier), la page COMPLÈTE est demandée (router.prefetch) :
 * au clic, elle s'affiche sans aller-retour. Fraîcheur : 30 s au plus (next.config.mjs, staleTimes) ; toute action
 * serveur ou router.refresh() vide ce cache.
 * Barre de progression (passe 2) : sans squelette global, la page actuelle reste affichée pendant le chargement de la
 * suivante ; si celle-ci tarde plus de DELAI_BARRE_MS, une fine barre en haut de l'écran le signale.
 */
export function PrechargementIntention() {
  return (
    <>
      <Prechargement />
      <BarreNavigation />
    </>
  );
}

function Prechargement() {
  const router = useRouter();
  useEffect(() => {
    const faits = new Map<string, number>();
    let minuterie: ReturnType<typeof setTimeout> | null = null;
    let lienSurvole: Element | null = null;

    const precharger = (a: Element | null) => {
      const href = cibleDePrechargement(a, window.location);
      if (!href) return;
      const t = faits.get(href);
      if (t && Date.now() - t < FRAICHEUR_MS) return;
      faits.set(href, Date.now());
      router.prefetch(href);
    };
    const annuler = () => {
      if (minuterie) clearTimeout(minuterie);
      minuterie = null;
      lienSurvole = null;
    };
    const survol = (e: PointerEvent) => {
      if (e.pointerType && e.pointerType !== "mouse") return;
      const a = (e.target as Element | null)?.closest?.("a[href]") ?? null;
      if (a === lienSurvole) return;
      annuler();
      if (!a) return;
      lienSurvole = a;
      minuterie = setTimeout(() => precharger(a), DELAI_SURVOL_MS);
    };
    const immediat = (e: Event) => precharger((e.target as Element | null)?.closest?.("a[href]") ?? null);

    document.addEventListener("pointerover", survol, { passive: true });
    document.addEventListener("touchstart", immediat, { passive: true });
    // Bouton enfoncé : ~80 ms d'avance sur le « click » (la navigation réutilise alors ce préchargement en cours).
    document.addEventListener("pointerdown", immediat, { passive: true });
    document.addEventListener("focusin", immediat);
    return () => {
      annuler();
      document.removeEventListener("pointerover", survol);
      document.removeEventListener("touchstart", immediat);
      document.removeEventListener("pointerdown", immediat);
      document.removeEventListener("focusin", immediat);
    };
  }, [router]);
  return null;
}

/** Fine barre en haut de l'écran pendant une navigation par lien qui tarde (clic gauche simple sur un lien interne). */
function BarreNavigation() {
  const [visible, setVisible] = useState(false);
  const [monte, setMonte] = useState(false);
  useEffect(() => {
    setMonte(true);
    let delai: ReturnType<typeof setTimeout> | null = null;
    let suivi: ReturnType<typeof setInterval> | null = null;
    let debut = 0;
    const finir = () => {
      if (delai) clearTimeout(delai);
      if (suivi) clearInterval(suivi);
      delai = suivi = null;
      setVisible(false);
    };
    const clic = (e: MouseEvent) => {
      // Après le gestionnaire de <Link> (React écoute à la racine) : defaultPrevented = navigation douce prise en charge.
      if (!e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const cible = cibleDeNavigation((e.target as Element | null)?.closest?.("a[href]") ?? null, window.location);
      if (!cible) return;
      finir();
      debut = Date.now();
      delai = setTimeout(() => setVisible(true), DELAI_BARRE_MS);
      // Next met l'adresse à jour quand la nouvelle page est affichée.
      suivi = setInterval(() => {
        if (window.location.pathname + window.location.search === cible || Date.now() - debut > 15_000) finir();
      }, 50);
    };
    document.addEventListener("click", clic);
    window.addEventListener("popstate", finir);
    return () => {
      finir();
      document.removeEventListener("click", clic);
      window.removeEventListener("popstate", finir);
    };
  }, []);
  if (!monte || !visible) return null;
  return createPortal(
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5">
      <div className="barre-navigation h-full bg-primary" />
    </div>,
    document.body,
  );
}
