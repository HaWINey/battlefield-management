import { GardeFonction } from "@/components/acces/garde-fonction";

/** L4-07 : file du jour, gardée par la fonction « crm » comme les leads (lib/acces/fonctions.ts). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="crm">{children}</GardeFonction>;
}
