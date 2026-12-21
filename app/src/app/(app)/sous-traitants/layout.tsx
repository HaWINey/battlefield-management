import { GardeFonction } from "@/components/acces/garde-fonction";
import { BandeauProspection } from "@/components/prospection/bandeau";

/** Module 13 R6 : section gardée par la fonction « demandes_prix_sous_traitants » (lib/acces/fonctions.ts). Bandeau de la pause de la prospection (L2A-41). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <GardeFonction cle="demandes_prix_sous_traitants">
      <BandeauProspection domaine="sous_traitants" />
      {children}
    </GardeFonction>
  );
}
