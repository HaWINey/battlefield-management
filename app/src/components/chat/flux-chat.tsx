"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { usePastilles } from "@/components/pastilles";

/**
 * UN flux temps réel par onglet (/api/chat/flux), partagé par toute l'application : la pastille
 * du menu « Chat » et le titre de l'onglet « (3) … » s'y abonnent, la page /chat aussi (messages).
 * Au repos : une seule connexion ouverte, aucune requête répétée.
 */
export type EvenementChat =
  | { t: "message"; canalId: string; messageId: string; parentId: string | null; auteurId: string | null }
  | { t: "maj"; canalId: string; messageId: string }
  | { t: "canal"; canalId: string }
  | { t: "lu"; canalId: string }
  | { t: "notif" }
  | { t: "reconnexion" };

interface Ctx {
  total: number;
  abonner: (fn: (e: EvenementChat) => void) => () => void;
  rafraichirPastille: () => void;
}
const ContexteChat = createContext<Ctx>({ total: 0, abonner: () => () => {}, rafraichirPastille: () => {} });
export const useFluxChat = () => useContext(ContexteChat);

const RE_TITRE = /^\(\d+\) /;

export function FluxChatProvider({ children }: { children: React.ReactNode }) {
  const [total, setTotal] = useState(0);
  const { total: totalPastilles } = usePastilles();
  const abonnes = useRef(new Set<(e: EvenementChat) => void>());
  const minuterie = useRef<ReturnType<typeof setTimeout>>();
  const pathname = usePathname();

  const rafraichirPastille = useCallback(() => {
    clearTimeout(minuterie.current);
    minuterie.current = setTimeout(async () => {
      try {
        const r = await fetch("/api/chat/pastille", { cache: "no-store" });
        if (r.ok) setTotal((await r.json()).total ?? 0);
      } catch {}
    }, 300);
  }, []);

  // Connexion tenue en vie À LA MAIN : après une coupure, Chrome peut fermer définitivement un
  // EventSource (CLOSED) ou le garder « ouvert » mais mort (téléphone en veille). Donc :
  // reconnexion avec délai croissant, immédiate au retour du réseau, et chien de garde
  // (le serveur bat toutes les 25 s ; sans nouvelles depuis 60 s → nouvelle connexion).
  useEffect(() => {
    let premiere = true;
    let es: EventSource | null = null;
    let fini = false;
    let delai = 1000;
    let dernierSigne = Date.now();
    let relance: ReturnType<typeof setTimeout> | undefined;

    const connecter = () => {
      clearTimeout(relance);
      es?.close();
      if (fini) return;
      dernierSigne = Date.now();
      const x = new EventSource("/api/chat/flux");
      es = x;
      x.addEventListener("pret", () => {
        dernierSigne = Date.now();
        delai = 1000;
        rafraichirPastille();
        // Après une coupure : la page /chat relit ce qu'elle a pu manquer.
        if (!premiere) abonnes.current.forEach((f) => f({ t: "reconnexion" }));
        premiere = false;
      });
      x.addEventListener("battement", () => { dernierSigne = Date.now(); });
      x.onmessage = (m) => {
        dernierSigne = Date.now();
        let e: EvenementChat;
        try {
          e = JSON.parse(m.data);
        } catch {
          return;
        }
        rafraichirPastille();
        abonnes.current.forEach((f) => f(e));
      };
      x.onerror = () => {
        if (x.readyState === EventSource.CLOSED && es === x) {
          relance = setTimeout(connecter, delai);
          delai = Math.min(delai * 2, 30_000);
        }
      };
    };
    const siMort = () => { if (Date.now() - dernierSigne > 60_000) connecter(); };
    const enLigne = () => connecter();
    const visible = () => { if (document.visibilityState === "visible") siMort(); };
    const garde = setInterval(siMort, 15_000);
    window.addEventListener("online", enLigne);
    document.addEventListener("visibilitychange", visible);
    connecter();
    return () => {
      fini = true;
      clearTimeout(relance);
      clearInterval(garde);
      window.removeEventListener("online", enLigne);
      document.removeEventListener("visibilitychange", visible);
      es?.close();
    };
  }, [rafraichirPastille]);

  // Titre de l'onglet : « (3) Chat — … ». Réappliqué quand Next change le titre en naviguant.
  useEffect(() => {
    const appliquer = () => {
      const base = document.title.replace(RE_TITRE, "");
      const tout = total + totalPastilles;
      const voulu = tout > 0 ? `(${tout}) ${base}` : base;
      if (document.title !== voulu) document.title = voulu;
    };
    appliquer();
    const t = document.querySelector("title");
    if (!t) return;
    const obs = new MutationObserver(appliquer);
    obs.observe(t, { childList: true });
    return () => obs.disconnect();
  }, [total, totalPastilles, pathname]);

  const abonner = useCallback((fn: (e: EvenementChat) => void) => {
    abonnes.current.add(fn);
    return () => abonnes.current.delete(fn);
  }, []);

  return <ContexteChat.Provider value={{ total, abonner, rafraichirPastille }}>{children}</ContexteChat.Provider>;
}

/** Pastille rouge du menu (rien à zéro). */
export function PastilleChat({ className }: { className?: string }) {
  const { total } = useFluxChat();
  if (total <= 0) return null;
  return (
    <span data-pastille-chat className={className ?? "ml-auto rounded-full bg-destructive px-1.5 py-0.5 text-2xs font-bold leading-none text-white"}>
      {total > 99 ? "99+" : total}
    </span>
  );
}
