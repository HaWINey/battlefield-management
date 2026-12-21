import { GardeFonction } from "@/components/acces/garde-fonction";

/** Après-vente : section gardée par la fonction « projets » (lib/acces/fonctions.ts). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="projets">{children}</GardeFonction>;
}
