import { GardeFonction } from "@/components/acces/garde-fonction";

/** Module 16 : vue magasin de la liste d'achat, gardée par la fonction « demarrage_projet » (lib/acces/fonctions.ts). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="demarrage_projet">{children}</GardeFonction>;
}
