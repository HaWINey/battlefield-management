import { GardeFonction } from "@/components/acces/garde-fonction";

/** Plan 18 (docs/plan/18-porte-a-porte.md, T1.2) : section gardée par la fonction « porte_a_porte » (lib/acces/fonctions.ts). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="porte_a_porte">{children}</GardeFonction>;
}
