"use client";
import { createContext, useContext } from "react";

/** Plan 20 : l'onglet Banque n'est montré qu'à qui y a accès (chez Exemple : Alex Admin). Posé par comptabilite/layout.tsx. */
const Ctx = createContext(false);

export function BanqueVisible({ visible, children }: { visible: boolean; children: React.ReactNode }) {
  return <Ctx.Provider value={visible}>{children}</Ctx.Provider>;
}

export const useBanqueVisible = () => useContext(Ctx);
