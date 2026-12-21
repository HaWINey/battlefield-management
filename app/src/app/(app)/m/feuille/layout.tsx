import { GardeFonction } from "@/components/acces/garde-fonction";

/** Feuille de temps d'équipe (L9-07, vague 21) : page téléphone gardée par la fonction « pointage » (lib/acces/fonctions.ts). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="pointage">{children}</GardeFonction>;
}
