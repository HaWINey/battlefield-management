import type { Metadata } from "next";
import { RenduServeur } from "./rendu-serveur";

/**
 * Page de rendu du service crm-rendu3d (Chromium sans écran sur la carte graphique du serveur).
 * Aucune donnée ici : le service passe la scène à window.__rendu et reprend les images. Ouverte seulement par le
 * réseau Docker interne (hôte « crm-app », voir auth.config.ts).
 */
export const metadata: Metadata = { title: "Rendu", robots: { index: false, follow: false } };
export const dynamic = "force-static";

export default function Page() {
  return <RenduServeur />;
}
