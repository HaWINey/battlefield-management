import { GardeFonction } from "@/components/acces/garde-fonction";

/** L6-06 — signature d'un avenant sur place (téléphone de l'équipe), gardée par la fonction « projets » (lib/acces/fonctions.ts). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="projets">{children}</GardeFonction>;
}
