import { GardeFonction } from "@/components/acces/garde-fonction";

/** Module 13 R6 : section gardée par la fonction « ia_receptionniste » (lib/acces/fonctions.ts). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="ia_receptionniste">{children}</GardeFonction>;
}
