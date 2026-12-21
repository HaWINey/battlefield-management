"use client";

import { useEffect, useState } from "react";
import { Bell, BellRing } from "lucide-react";
import { api } from "./types";

type Etat = "chargement" | "absent" | "non-supporte" | "iphone" | "refuse" | "inactif" | "actif";

function cleEnOctets(b64: string) {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/**
 * Notifications de CET appareil (téléphone ou ordinateur) : messages privés et mentions, même le
 * CRM fermé. Invisible tant que les clés VAPID ne sont pas configurées sur le serveur.
 * iPhone : seulement une fois le site « ajouté à l'écran d'accueil » (exigence d'Apple, iOS 16.4+).
 */
export function BoutonNotifications() {
  const [etat, setEtat] = useState<Etat>("chargement");
  const [cle, setCle] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { cle } = await api<{ cle: string | null }>("push").catch(() => ({ cle: null }));
      if (!cle) return setEtat("absent");
      setCle(cle);
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const installe = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setEtat(ios && !installe ? "iphone" : "non-supporte");
      if (Notification.permission === "denied") return setEtat("refuse");
      const reg = await navigator.serviceWorker.getRegistration("/sw-chat.js");
      const abo = await reg?.pushManager.getSubscription();
      setEtat(abo ? "actif" : "inactif");
    })().catch(() => setEtat("non-supporte"));
  }, []);

  const activer = async () => {
    setErreur(null);
    try {
      if ((await Notification.requestPermission()) !== "granted") return setEtat("refuse");
      const reg = await navigator.serviceWorker.register("/sw-chat.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const abo = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cleEnOctets(cle!) }));
      await api("push", { method: "POST", json: abo.toJSON() });
      setEtat("actif");
    } catch (e) {
      setErreur((e as Error).message);
    }
  };

  const desactiver = async () => {
    setErreur(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw-chat.js");
      const abo = await reg?.pushManager.getSubscription();
      if (abo) {
        await api("push", { method: "DELETE", json: { endpoint: abo.endpoint } });
        await abo.unsubscribe();
      }
      setEtat("inactif");
    } catch (e) {
      setErreur((e as Error).message);
    }
  };

  if (etat === "chargement" || etat === "absent") return null;
  return (
    <div className="border-t p-3 text-xs" data-notifications={etat}>
      {etat === "actif" ? (
        <button type="button" onClick={desactiver} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-muted-foreground hover:bg-muted">
          <BellRing className="h-4 w-4 text-primary" /> Notifications actives sur cet appareil · désactiver
        </button>
      ) : etat === "inactif" ? (
        <button type="button" onClick={activer} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-medium text-primary hover:bg-muted">
          <Bell className="h-4 w-4" /> Recevoir les notifications sur cet appareil
        </button>
      ) : (
        <p className="flex items-start gap-2 px-2 text-muted-foreground">
          <Bell className="mt-0.5 h-4 w-4 shrink-0" />
          {etat === "iphone"
            ? "iPhone : touchez Partager › « Sur l'écran d'accueil », ouvrez le CRM depuis l'icône, puis revenez ici pour activer les notifications."
            : etat === "refuse"
              ? "Notifications bloquées pour ce site : autorisez-les dans les réglages du navigateur."
              : "Ce navigateur ne permet pas les notifications."}
        </p>
      )}
      {erreur && <p role="alert" className="mt-1 px-2 text-destructive">{erreur}</p>}
    </div>
  );
}
