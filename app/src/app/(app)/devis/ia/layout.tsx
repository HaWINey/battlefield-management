import { GardeFonction } from "@/components/acces/garde-fonction";

/** Module 13 R6 : section gardée par la fonction « ia_brouillon_soumission » (lib/acces/fonctions.ts). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="ia_brouillon_soumission">{children}</GardeFonction>;
}
