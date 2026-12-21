"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useDirect } from "./use-direct";
import { Presence } from "./presence";

/**
 * Le BUREAU voit le plan se bâtir (lecture seule) : à poser sur une page qui affiche la fiche côté serveur
 * (ex. /fiches/<id>). Il s'abonne au direct sans rien publier ; quand le terrain change quelque chose, la page est
 * relue (router.refresh) un peu après, le temps que l'appareil du terrain ait enregistré (sauvegarde à 0,7 s).
 */
const ATTENTE_MS = 1800;
const ESPACEMENT_MS = 4000;

export function SuiviBureau({ ficheId }: { ficheId: string }) {
  const router = useRouter();
  const [maj, setMaj] = useState<Date | null>(null);
  const derniere = useRef(0);
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);
  const relire = () => {
    if (minuterie.current) return;
    const attente = Math.max(ATTENTE_MS, derniere.current + ESPACEMENT_MS - Date.now());
    minuterie.current = setTimeout(() => {
      minuterie.current = null;
      derniere.current = Date.now();
      setMaj(new Date());
      router.refresh();
    }, attente);
  };
  useEffect(() => () => { if (minuterie.current) clearTimeout(minuterie.current); }, []);
  const d = useDirect({ ficheId, actif: true, lectureSeule: true, cible: null, surDistant: relire, surTrou: relire });
  const terrain = d.presents.filter((p) => p.role === "terrain" && !p.moi);
  return (
    <div data-suivi-bureau className="space-y-1">
      <Presence presents={d.presents} connecte={d.connecte} />
      {terrain.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Relevé en cours : le plan se met à jour tout seul{maj ? ` (dernière mise à jour ${maj.toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit", second: "2-digit" })})` : ""}.
        </p>
      )}
    </div>
  );
}
