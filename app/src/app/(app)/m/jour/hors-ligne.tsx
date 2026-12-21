"use client";

import { useEffect, useState } from "react";

/**
 * Lot 5 (L5-07) — « Ma journée » ouvrable sans réseau.
 * - Inscrit le service worker du CRM (/sw-chat.js, portée « / ») s'il manque, puis lui demande de garder CETTE page et
 *   les fichiers /_next/static/ déjà chargés (public/sw-m.js, message « m:garder ») avec l'identifiant de la personne
 *   connectée : une copie d'une autre personne est effacée d'abord.
 * - Précharge « En cas d'urgence » (au plus une fois par 24 h, en ligne) : message « urgence:garder » à
 *   public/sw-urgence.js, avec les fichiers statiques que cette page demande.
 * - Mention « données de 6 h 42 » quand la page affichée est une copie (rendue il y a plus de 5 min, ou hors ligne).
 */
const CLE_URGENCE = "m-terrain:urgence-gardee-le";
const JOUR_MS = 24 * 3600 * 1000;
/** Au-delà, la page affichée est une copie (marge pour une horloge de téléphone un peu décalée). */
const COPIE_APRES_MS = 5 * 60 * 1000;

function statiquesDe(urls: string[]): string[] {
  return [
    ...new Set(
      urls.filter((u) => {
        try {
          const url = new URL(u, location.origin);
          return url.origin === location.origin && url.pathname.startsWith("/_next/static/");
        } catch {
          return false;
        }
      }),
    ),
  ];
}

async function prechargerUrgence(sw: ServiceWorker) {
  try {
    const avant = Number(localStorage.getItem(CLE_URGENCE) || 0);
    if (!navigator.onLine || Date.now() - avant < JOUR_MS) return;
    const r = await fetch("/m/urgence", { credentials: "same-origin", cache: "no-store" });
    if (!r.ok || r.redirected) return;
    const html = await r.text();
    const statiques = statiquesDe(html.match(/\/_next\/static\/[^"'\s<>\\)]+/g) ?? []);
    sw.postMessage({ type: "urgence:garder", page: "/m/urgence", statiques });
    localStorage.setItem(CLE_URGENCE, String(Date.now()));
  } catch {
    /* hors ligne ou stockage refusé : on réessaiera à la prochaine ouverture */
  }
}

function mention(genereLe: Date, enLigne: boolean): string {
  const heure = genereLe.toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" }).replace(":", " h ");
  const jour = (d: Date) => d.toLocaleDateString("fr-CA", { timeZone: "America/Toronto" });
  const quand = jour(genereLe) === jour(new Date())
    ? `de ${heure}`
    : `du ${genereLe.toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Toronto" })} à ${heure}`;
  return `${enLigne ? "Copie gardée sur le téléphone" : "Pas de réseau"} : données ${quand}.`;
}

export function JourneeHorsLigne({ genereLe, utilisateur }: { genereLe: string; utilisateur: string }) {
  const [texte, setTexte] = useState<string | null>(null);

  useEffect(() => {
    const rendue = new Date(genereLe);
    const maj = () => {
      const copie = !navigator.onLine || Date.now() - rendue.getTime() > COPIE_APRES_MS;
      setTexte(copie && !Number.isNaN(rendue.getTime()) ? mention(rendue, navigator.onLine) : null);
    };
    maj();
    window.addEventListener("online", maj);
    window.addEventListener("offline", maj);
    document.addEventListener("visibilitychange", maj);
    return () => {
      window.removeEventListener("online", maj);
      window.removeEventListener("offline", maj);
      document.removeEventListener("visibilitychange", maj);
    };
  }, [genereLe]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    // Page servie depuis la copie : rien à garder (elle l'est déjà) ni à précharger.
    if (Date.now() - new Date(genereLe).getTime() > COPIE_APRES_MS) return;
    let annule = false;
    (async () => {
      try {
        let reg = await navigator.serviceWorker.getRegistration("/");
        if (!reg) reg = await navigator.serviceWorker.register("/sw-chat.js", { scope: "/" });
        const pret = await navigator.serviceWorker.ready;
        const sw = pret.active ?? reg.active;
        if (annule || !sw) return;
        const statiques = statiquesDe(performance.getEntriesByType("resource").map((e) => e.name));
        sw.postMessage({ type: "m:garder", utilisateur, statiques });
        await prechargerUrgence(sw);
      } catch {
        /* sans service worker : la page marche en ligne comme avant */
      }
    })();
    return () => {
      annule = true;
    };
  }, [genereLe, utilisateur]);

  if (!texte) return null;
  return (
    <p className="rounded-md border border-warning-bord bg-warning-doux p-2 text-sm text-warning" data-copie-hors-ligne>
      {texte}
    </p>
  );
}
