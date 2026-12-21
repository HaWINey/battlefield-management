import { GardeFonction } from "@/components/acces/garde-fonction";

/** Module 13 R6 : section gardée par la fonction « estimateur_v2 » (lib/acces/fonctions.ts), comme l'estimateur. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="estimateur_v2">{children}</GardeFonction>;
}
