import { GardeFonction } from "@/components/acces/garde-fonction";

/** Module 13 R6 : rendu IA depuis la fiche, gardé par la même fonction que /rendus (« ia_visualiseur »). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="ia_visualiseur">{children}</GardeFonction>;
}
