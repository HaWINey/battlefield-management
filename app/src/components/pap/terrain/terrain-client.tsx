"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.1) — enveloppe client de /terrain : la vraie API (routes /api/pap/** et
 * actions pap.terrain.*) branchée sur <AppliTerrain>, et la déconnexion (après effacement des données locales).
 */
import { useMemo } from "react";
import { signOutAction } from "@/lib/actions/auth";
import { apiReseau } from "./api-terrain";
import { AppliTerrain } from "./appli-terrain";

export function TerrainClient({ vendeur }: { vendeur: { id: string; nom: string | null; slug: string | null } }) {
  const api = useMemo(() => apiReseau(), []);
  return <AppliTerrain api={api} vendeur={vendeur} onDeconnexion={() => signOutAction()} />;
}
