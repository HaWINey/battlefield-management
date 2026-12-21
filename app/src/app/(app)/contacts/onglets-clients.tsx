"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Tabs } from "@/components/ui/tabs";
import { ongletDepuis } from "./onglets";

/**
 * Onglets de la section Clients, liés à l'adresse :
 *   - l'onglet actif vient de ?tab= (absent ou inconnu → Clients acquis) ;
 *   - changer d'onglet écrit ?tab= par une navigation du routeur (L10-05 : le serveur ne lit que la liste de
 *     l'onglet affiché, il faut donc lui redemander la page) et crée une entrée d'historique : le bouton
 *     Précédent ramène à l'onglet d'avant. L'onglet choisi s'affiche tout de suite (« Chargement… ») le temps
 *     que sa liste arrive.
 */
export function OngletsClients({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const [, demarrer] = useTransition();
  // L'adresse décide (sans ?tab= → Clients acquis), y compris après « Précédent » ; `vise` = clic en cours.
  const onglet = ongletDepuis(params.get("tab"));
  const [vise, setVise] = useState<string | null>(null);
  useEffect(() => setVise(null), [onglet]);

  function changer(v: string) {
    const suivants = new URLSearchParams(params.toString());
    suivants.set("tab", v);
    setVise(v);
    demarrer(() => router.push(`${pathname}?${suivants.toString()}`, { scroll: false }));
  }

  return (
    <Tabs value={vise ?? onglet} onValueChange={changer}>
      {children}
    </Tabs>
  );
}
