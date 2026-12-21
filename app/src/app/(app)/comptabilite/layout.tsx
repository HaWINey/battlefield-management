import { GardeFonction } from "@/components/acces/garde-fonction";
import { accesBanqueCourant } from "@/lib/finances-privees/verrou";
import { BanqueVisible } from "./banque-visible";

/** Module 13 R6 : section gardée par la fonction « comptabilite » (lib/acces/fonctions.ts). */
export default async function Layout({ children }: { children: React.ReactNode }) {
  const banque = await accesBanqueCourant(); // plan 20 : onglet Banque masqué hors du responsable (Exemple)
  return (
    <GardeFonction cle="comptabilite">
      <BanqueVisible visible={banque}>{children}</BanqueVisible>
    </GardeFonction>
  );
}
