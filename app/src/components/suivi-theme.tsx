"use client";

import { useEffect } from "react";
import { useTheme } from "next-themes";
import { Toaster } from "sonner";

/** Couleurs de la barre du navigateur / de l'appli installée (mêmes valeurs que `viewport.themeColor` du layout). */
const COULEUR_BARRE = { light: "#faf8f9", dark: "#0e0c0d" } as const;

/**
 * Ce qui ne lit pas la classe `dark` de <html> et doit suivre le thème CHOISI (pas celui du système) :
 * - les notifications (sonner) : `theme="system"` restait sombre quand on passait en clair sur un appareil en sombre ;
 * - la balise <meta name="theme-color"> (barre d'état du téléphone, appli installée) : le layout la pose par
 *   `prefers-color-scheme` ; on la réaligne sur le thème choisi à chaque bascule.
 */
export function SuiviTheme() {
  const { resolvedTheme } = useTheme();
  const theme = resolvedTheme === "dark" ? "dark" : "light";

  useEffect(() => {
    if (!resolvedTheme) return;
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
      m.setAttribute("content", COULEUR_BARRE[theme]);
    });
  }, [resolvedTheme, theme]);

  return <Toaster richColors position="top-right" theme={theme} />;
}
