import { GardeFonction } from "@/components/acces/garde-fonction";
import { OngletsPap } from "@/components/pap/gestion/onglets";

/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T1.2) : section gardée par la fonction « porte_a_porte » (lib/acces/fonctions.ts).
 * Chantier F (phase 3) : onglets de la gestion (Carte, Territoires, Équipe, Statistiques, Vendeurs, Commissions,
 * Classements, TV) ; masqués en mode TV.
 */
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <GardeFonction cle="porte_a_porte">
      <OngletsPap />
      {children}
    </GardeFonction>
  );
}
