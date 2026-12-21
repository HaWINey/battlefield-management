import { GardeFonction } from "@/components/acces/garde-fonction";

/** Lot 6 « sur le chantier » : page téléphone d'un projet, gardée par la fonction « projets » (lib/acces/fonctions.ts). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="projets">{children}</GardeFonction>;
}
