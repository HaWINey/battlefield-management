import { GardeFonction } from "@/components/acces/garde-fonction";
import { BandeauProspection } from "@/components/prospection/bandeau";

/** Module 13 R6 : section gardée par la fonction « referencement_partenaires » (lib/acces/fonctions.ts). Bandeau de la pause de la prospection (L2A-41). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <GardeFonction cle="referencement_partenaires">
      <BandeauProspection domaine="partenaires" />
      {children}
    </GardeFonction>
  );
}
