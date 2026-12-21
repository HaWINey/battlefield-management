"use client";

import { useEffect, useRef, useState } from "react";

/** Format du chiffre (les fonctions ne traversent pas la frontière serveur → client). */
export type FormatChiffre = "nombre" | "cad" | "pct";

const FORMATS: Record<FormatChiffre, Intl.NumberFormat> = {
  nombre: new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 }),
  cad: new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 }),
  pct: new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 }),
};

function formater(v: number, format: FormatChiffre): string {
  const t = FORMATS[format].format(v);
  return format === "pct" ? `${t} %` : t;
}

/** Chiffre qui monte de 0 à sa valeur à l'affichage (≈ 0,6 s, ralenti à la fin). */
export function ChiffreAnime({ valeur, format = "nombre", duree = 600 }: { valeur: number; format?: FormatChiffre; duree?: number }) {
  const [affiche, setAffiche] = useState(valeur);
  const depart = useRef<number | null>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || valeur === 0) {
      setAffiche(valeur);
      return;
    }
    let raf = 0;
    depart.current = null;
    const pas = (t: number) => {
      if (depart.current == null) depart.current = t;
      const p = Math.min(1, (t - depart.current) / duree);
      const doux = 1 - Math.pow(1 - p, 3);
      setAffiche(valeur * doux);
      if (p < 1) raf = requestAnimationFrame(pas);
    };
    setAffiche(0);
    raf = requestAnimationFrame(pas);
    return () => cancelAnimationFrame(raf);
  }, [valeur, duree]);

  return <>{formater(Math.round(affiche), format)}</>;
}
