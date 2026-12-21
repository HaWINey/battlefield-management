"use client";

import { useState, type ReactNode } from "react";
import { Tabs } from "@/components/ui/tabs";

/**
 * Onglets de Planification avec une adresse (L2A-21) : `?onglet=taches` ouvre l'onglet Tâches, et changer d'onglet
 * met l'adresse à jour (favori, partage, retour arrière du navigateur) sans recharger la page.
 */
export function OngletsAvecAdresse({ initial, valides, children }: { initial: string; valides: string[]; children: ReactNode }) {
  const [onglet, setOnglet] = useState(valides.includes(initial) ? initial : "calendrier");
  function changer(v: string) {
    setOnglet(v);
    const url = new URL(window.location.href);
    if (v === "calendrier") url.searchParams.delete("onglet");
    else url.searchParams.set("onglet", v);
    window.history.replaceState(window.history.state, "", url.toString());
  }
  return (
    <Tabs value={onglet} onValueChange={changer}>
      {children}
    </Tabs>
  );
}
