import { GardeFonction } from "@/components/acces/garde-fonction";

/** Module 13 R6 : section gardée par la fonction « scraping_produits_quincailleries » (lib/acces/fonctions.ts). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="scraping_produits_quincailleries">{children}</GardeFonction>;
}
