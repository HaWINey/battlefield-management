"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * Pastilles « nouveau » du CRM (serveur : lib/pastilles.ts). Lues aux 30 s, au retour sur
 * l'onglet du navigateur et à chaque navigation. <MarquerVu cle> (monté par la page ou
 * l'onglet qui montre ces éléments) les fait disparaître.
 */
type Comptes = Record<string, number>;

interface Ctx {
  comptes: Comptes;
  total: number;
  marquerVu: (cle: string) => void;
}

const Contexte = createContext<Ctx>({ comptes: {}, total: 0, marquerVu: () => {} });
export const usePastilles = () => useContext(Contexte);

const INTERVALLE_MS = 30_000;

export function PastillesProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [comptes, setComptes] = useState<Comptes>({});
  // Clés marquées vues dans cet onglet : une lecture partie AVANT le marquage ne les ramène pas.
  const vuesRecentes = useRef(new Map<string, number>());

  const lire = useCallback(async () => {
    try {
      const debut = Date.now();
      const r = await fetch("/api/pastilles", { cache: "no-store" });
      if (!r.ok) return;
      const { comptes: c } = (await r.json()) as { comptes: Comptes };
      // Marquée vue pendant la lecture, ou il y a moins de 5 s (le POST peut arriver après ce GET).
      for (const [cle, quand] of vuesRecentes.current) if (quand > debut || debut - quand < 5_000) c[cle] = 0;
      setComptes(c ?? {});
    } catch {
      /* hors ligne : on garde les derniers comptes */
    }
  }, []);

  useEffect(() => {
    lire();
  }, [lire, pathname]);

  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") lire();
    }, INTERVALLE_MS);
    const surVisible = () => document.visibilityState === "visible" && lire();
    document.addEventListener("visibilitychange", surVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", surVisible);
    };
  }, [lire]);

  const marquerVu = useCallback((cle: string) => {
    vuesRecentes.current.set(cle, Date.now());
    setComptes((c) => (c[cle] ? { ...c, [cle]: 0 } : c));
    fetch("/api/pastilles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cle }),
    }).catch(() => {});
  }, []);

  const total = Object.values(comptes).reduce((s, n) => s + (n > 0 ? n : 0), 0);
  return <Contexte.Provider value={{ comptes, total, marquerVu }}>{children}</Contexte.Provider>;
}

/**
 * Pastille rouge (même style que celle du Chat). `cles` : une ou plusieurs clés additionnées.
 * `coin` : petit chiffre posé sur le coin d'une icône (barre réduite, barre du bas).
 */
export function Pastille({ cles, coin, className }: { cles: string | string[]; coin?: boolean; className?: string }) {
  const { comptes } = usePastilles();
  const n = (Array.isArray(cles) ? cles : [cles]).reduce((s, c) => s + (comptes[c] ?? 0), 0);
  if (n <= 0) return null;
  return (
    <span
      data-pastille
      // key = n : l'animation « pop » se rejoue quand le nombre change
      key={n}
      className={cn(
        "pastille-pop rounded-full bg-destructive text-center font-bold text-white",
        coin
          ? "absolute right-1 top-0.5 min-w-4 px-1 text-xs leading-4 ring-2 ring-card"
          : "ml-auto px-1.5 py-0.5 text-xs leading-none",
        className,
      )}
    >
      {n > 99 ? "99+" : n}
    </span>
  );
}

/** Marque la clé comme vue quand ce composant est affiché (page ou onglet ouvert). */
export function MarquerVu({ cle }: { cle: string }) {
  const { marquerVu } = usePastilles();
  useEffect(() => {
    marquerVu(cle);
  }, [cle, marquerVu]);
  return null;
}

/** Point rose « nouveau » sur un élément arrivé depuis la dernière visite. */
export function PointNouveau({ className }: { className?: string }) {
  return (
    <span className={cn("relative inline-flex h-2 w-2 shrink-0", className)} title="Nouveau depuis votre dernière visite">
      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60" />
      <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
    </span>
  );
}
