"use client";

import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Monitor, Sun, Moon } from "lucide-react";
import { Button } from "@/components/ui/button";

type Choix = "light" | "dark" | "system";
const NOMS: Record<Choix, string> = { light: "Clair", dark: "Sombre", system: "Système" };

/**
 * Bascule du thème à trois états (L11-11) : Clair → Sombre → Système → Clair. « Système » suit le réglage de
 * l'appareil (avant, une fois Clair ou Sombre choisi, on ne pouvait plus y revenir). Le bouton montre, comme avant,
 * ce que donnera le clic ; l'infobulle et le nom lu disent aussi le thème en cours.
 */
export function ThemeToggle({ className, iconeSeule }: { className?: string; iconeSeule?: boolean }) {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const actuel: Choix = mounted && (theme === "light" || theme === "dark") ? theme : "system";
  const suivant: Choix = actuel === "light" ? "dark" : actuel === "dark" ? "system" : "light";
  const Icone = suivant === "light" ? Sun : suivant === "dark" ? Moon : Monitor;
  const nom = `Thème : ${NOMS[actuel]}. Passer à ${NOMS[suivant]}`;

  return (
    <Button
      variant="outline"
      size="sm"
      className={className}
      onClick={() => setTheme(suivant)}
      aria-label={nom}
      title={nom}
    >
      <Icone className="h-4 w-4" />
      {!iconeSeule && <span>{NOMS[suivant]}</span>}
    </Button>
  );
}
