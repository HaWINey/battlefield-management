import { GardeFonction } from "@/components/acces/garde-fonction";

/** I2 : conception 3D signée sur le chantier (téléphone), gardée par la fonction « projets » (lib/acces/fonctions.ts). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="projets">{children}</GardeFonction>;
}
