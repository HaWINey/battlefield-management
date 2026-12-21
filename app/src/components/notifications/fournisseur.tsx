"use client";

/**
 * État UNIQUE de la cloche des notifications (L3-03), monté une fois dans AppShell : une seule lecture au chargement,
 * une minuterie de 2 minutes et un écouteur de retour sur l'onglet, quel que soit le nombre de boutons <Cloche> affichés
 * (en-tête du téléphone, barre réduite ou ouverte, tiroir). Lecture par GET /api/notifications (une action serveur
 * vidait le cache de préchargement) ; les écritures (marquer lu, régler) restent des actions serveur.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useTransition } from "react";
import { useFluxChat } from "@/components/chat/flux-chat";
import { marquerNotificationsLues, reglerNotifications } from "@/app/(app)/notifications/actions";

export interface Notif { id: string; type: string; titre: string; corps: string | null; href: string | null; lue: boolean; le: string }

interface Ctx {
  nonLues: number;
  liste: Notif[];
  coupes: string[];
  /** Relit les notifications (ouverture de la fenêtre). */
  charger: () => void;
  /** Marque lues ces notifications (toutes si absent). */
  lire: (ids?: string[]) => void;
  /** Coupe ou rétablit un type de notification. */
  basculer: (type: string) => void;
}

const ContexteCloche = createContext<Ctx>({ nonLues: 0, liste: [], coupes: [], charger: () => {}, lire: () => {}, basculer: () => {} });
export const useCloche = () => useContext(ContexteCloche);

export function FournisseurCloche({ children }: { children: React.ReactNode }) {
  const { abonner } = useFluxChat();
  const [nonLues, setNonLues] = useState(0);
  const [liste, setListe] = useState<Notif[]>([]);
  const [coupes, setCoupes] = useState<string[]>([]);
  const [, start] = useTransition();

  const charger = useCallback(() => {
    fetch("/api/notifications", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((r: { ok?: boolean; nonLues: number; liste: Notif[]; coupes: string[] } | null) => {
        if (r?.ok) { setNonLues(r.nonLues); setListe(r.liste); setCoupes(r.coupes); }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    charger();
    const fin = abonner((e) => { if (e.t === "notif" || e.t === "reconnexion") charger(); });
    // Filet : sans flux temps réel (chat non inclus, connexion coupée), relire aux 2 minutes et au retour sur l'onglet.
    const minuterie = setInterval(charger, 120_000);
    const visible = () => { if (document.visibilityState === "visible") charger(); };
    document.addEventListener("visibilitychange", visible);
    return () => { fin(); clearInterval(minuterie); document.removeEventListener("visibilitychange", visible); };
  }, [abonner, charger]);

  const lire = useCallback((ids?: string[]) => {
    const neuves = ids ? liste.filter((n) => ids.includes(n.id) && !n.lue).length : 0;
    setListe((l) => l.map((n) => (!ids || ids.includes(n.id) ? { ...n, lue: true } : n)));
    setNonLues((c) => (ids ? Math.max(0, c - neuves) : 0));
    start(async () => { await marquerNotificationsLues(ids).catch(() => {}); });
  }, [liste]);

  const basculer = useCallback((t: string) => {
    const neuf = coupes.includes(t) ? coupes.filter((x) => x !== t) : [...coupes, t];
    setCoupes(neuf);
    start(async () => { await reglerNotifications(neuf).catch(() => {}); });
  }, [coupes]);

  const valeur = useMemo(() => ({ nonLues, liste, coupes, charger, lire, basculer }), [nonLues, liste, coupes, charger, lire, basculer]);
  return <ContexteCloche.Provider value={valeur}>{children}</ContexteCloche.Provider>;
}
