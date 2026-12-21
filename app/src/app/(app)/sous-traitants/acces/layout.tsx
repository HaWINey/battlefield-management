import { GardeFonction } from "@/components/acces/garde-fonction";

/** Module 13 R6 : section gardée par la fonction « portail_sous_traitants » (lib/acces/fonctions.ts). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="portail_sous_traitants">{children}</GardeFonction>;
}
