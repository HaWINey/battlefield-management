"use client";

import { useEffect } from "react";

/** Nom du cookie du dernier camion choisi (lu par la page serveur). */
const COOKIE = "flotte_camion";

/** Mémorise le camion affiché : il revient par défaut à la prochaine visite (un an). */
export function MemoriserCamion({ vehicleId }: { vehicleId: string }) {
  useEffect(() => {
    document.cookie = `${COOKIE}=${encodeURIComponent(vehicleId)}; path=/m/camion; max-age=31536000; samesite=lax`;
  }, [vehicleId]);
  return null;
}
